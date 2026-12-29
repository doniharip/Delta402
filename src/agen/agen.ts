import { ExactEvmScheme } from "@x402/evm/exact/client";
import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem";
import type { Laporan } from "../penjual/celah.ts";

export interface Catatan {
  /** Label terakhir (ETag) dan laporan yang sudah dibeli. Selalu disimpan bersama. */
  label?: string;
  laporan?: Laporan;
  hari: string;
  /** Sudah pasti ditagih, dalam satuan terkecil USDC. */
  dibayar: string;
  /** Sudah ditandatangani, tetapi hasilnya tidak diketahui. Tetap dihitung ke batas belanja. */
  tertahan: string;
}

export type Hasil =
  | { jenis: "tetap"; laporan: Laporan }
  | { jenis: "dibeli"; laporan: Laporan; harga: bigint; transaksi: string }
  | { jenis: "belum-pasti"; pesan: string }
  | { jenis: "batas"; pesan: string }
  | { jenis: "gagal"; pesan: string };

export interface OpsiAgen {
  alamat: string;
  akun: PrivateKeyAccount;
  jaringan: `eip155:${number}`;
  /** Satu-satunya token yang boleh dipakai membayar. */
  token: string;
  /** Harga tertinggi untuk satu pembelian, dalam satuan terkecil USDC. */
  batasHarga: bigint;
  batasHarian: bigint;
  /** false meniru agen x402 biasa, yang tidak mengirim label sama sekali. */
  pakaiLabel?: boolean;
  catatan?: Catatan;
  /** Dipanggil setiap kali catatan berubah, termasuk SEBELUM pembayaran dikirim. */
  simpan?: (catatan: Catatan) => void;
  sekarang?: () => Date;
}

class BatasBelanja extends Error {}

const tanggal = (d: Date) => d.toISOString().slice(0, 10);

export class Agen {
  readonly catatan: Catatan;
  readonly #opsi: OpsiAgen;
  readonly #ambil: typeof fetch;
  #ditandatangani = 0n;
  #ditolak: BatasBelanja | undefined;

  constructor(opsi: OpsiAgen) {
    this.#opsi = opsi;
    this.catatan = opsi.catatan ?? { hari: this.#hariIni(), dibayar: "0", tertahan: "0" };

    const klien = new x402Client()
      .register(opsi.jaringan, new ExactEvmScheme(opsi.akun))
      .onBeforePaymentCreation(async ({ selectedRequirements: s }) => {
        const alasan = this.#periksa(s.asset, BigInt(s.amount));
        if (alasan) {
          this.#ditolak = new BatasBelanja(alasan);
          return { abort: true, reason: alasan };
        }
        // Dicatat sebelum tanda tangan dikirim. Kalau program mati, batasnya tetap terjaga.
        this.#ditandatangani = BigInt(s.amount);
        this.#ubah({ tertahan: String(BigInt(this.catatan.tertahan) + this.#ditandatangani) });
      });
    this.#ambil = wrapFetchWithPayment(fetch, klien) as typeof fetch;
  }

  async cek(): Promise<Hasil> {
    const { label, laporan } = this.catatan;
    const pakaiLabel = this.#opsi.pakaiLabel !== false;
    this.#ditandatangani = 0n;
    this.#ditolak = undefined;

    let res: Response;
    let isi: string;
    try {
      res = await this.#ambil(this.#opsi.alamat, {
        headers: pakaiLabel && label && laporan ? { "If-None-Match": label } : {},
        signal: AbortSignal.timeout(60_000),
      });
      isi = await res.text();
    } catch (e) {
      const ditolak = this.#ditolak as BatasBelanja | undefined;
      if (ditolak) return { jenis: "batas", pesan: ditolak.message };
      return { jenis: "gagal", pesan: e instanceof Error ? e.message : String(e) };
    }

    const bukti = this.#catatPembayaran(res);

    if (res.status === 304 && laporan && label && this.#ditandatangani === 0n) {
      return { jenis: "tetap", laporan };
    }
    if (res.status === 503) {
      return { jenis: "belum-pasti", pesan: "Penjual belum bisa memastikan data terbaru." };
    }
    if (res.status === 402) {
      return { jenis: "gagal", pesan: `Pembayaran ditolak: ${alasanDitolak(res, isi)}` };
    }
    if (res.status !== 200 || isi === "") {
      return { jenis: "gagal", pesan: `Jawaban tidak sesuai (status ${res.status}).` };
    }

    let baru: Laporan;
    try {
      baru = JSON.parse(isi) as Laporan;
      if (!Array.isArray(baru.celah)) throw new Error();
    } catch {
      return { jenis: "gagal", pesan: "Isi laporan tidak bisa dibaca." };
    }
    this.#ubah({ label: res.headers.get("etag") ?? undefined, laporan: baru });
    return { jenis: "dibeli", laporan: baru, harga: bukti?.harga ?? 0n, transaksi: bukti?.transaksi ?? "" };
  }

  #periksa(token: string, harga: bigint): string | undefined {
    if (token.toLowerCase() !== this.#opsi.token.toLowerCase()) return "Penjual meminta token yang tidak dikenal.";
    if (harga > this.#opsi.batasHarga) {
      return `Penjual meminta ${keUsdc(harga)} USDC, di atas batas ${keUsdc(this.#opsi.batasHarga)} USDC per pembelian. Tidak dibayar.`;
    }
    if (this.catatan.hari !== this.#hariIni()) {
      this.#ubah({ hari: this.#hariIni(), dibayar: "0", tertahan: "0" });
    }
    const terpakai = BigInt(this.catatan.dibayar) + BigInt(this.catatan.tertahan);
    if (terpakai + harga > this.#opsi.batasHarian) return "Batas belanja harian tercapai.";
    return undefined;
  }

  /** Memindahkan dari "tertahan" ke "dibayar" kalau server memberi bukti penagihan. */
  #catatPembayaran(res: Response): { harga: bigint; transaksi: string } | undefined {
    const header = res.headers.get("payment-response");
    if (this.#ditandatangani === 0n || !header) return undefined;
    let bukti;
    try {
      bukti = decodePaymentResponseHeader(header);
    } catch {
      return undefined;
    }
    if (!bukti.success) return undefined;
    const harga = this.#ditandatangani;
    this.#ubah({
      dibayar: String(BigInt(this.catatan.dibayar) + harga),
      tertahan: String(BigInt(this.catatan.tertahan) - harga),
    });
    return { harga, transaksi: bukti.transaction };
  }

  #ubah(perubahan: Partial<Catatan>): void {
    Object.assign(this.catatan, perubahan);
    this.#opsi.simpan?.(this.catatan);
  }

  #hariIni(): string {
    return tanggal((this.#opsi.sekarang ?? (() => new Date()))());
  }
}

function alasanDitolak(res: Response, isi: string): string {
  for (const teks of [res.headers.get("payment-required"), isi]) {
    if (!teks) continue;
    try {
      const json = JSON.parse(teks.startsWith("{") ? teks : Buffer.from(teks, "base64").toString());
      if (typeof json.error === "string") return json.error;
    } catch {}
  }
  return "alasan tidak diberikan";
}

/** Mendaftarkan library ke penjual (gratis), mengembalikan ID daftar. */
export async function daftarkan(penjual: string, library: Record<string, string | string[]>): Promise<string> {
  const res = await fetch(`${penjual}/daftar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(library),
    signal: AbortSignal.timeout(15_000),
  });
  const isi = (await res.json().catch(() => ({}))) as { id?: unknown; error?: unknown };
  if (!res.ok || typeof isi.id !== "string") {
    throw new Error(`Pendaftaran gagal: ${String(isi.error ?? `status ${res.status}`)}`);
  }
  return isi.id;
}

export const keUsdc = (n: bigint) => {
  const teks = n.toString().padStart(7, "0");
  return `${teks.slice(0, -6)}.${teks.slice(-6).replace(/0{1,4}$/, "")}`;
};

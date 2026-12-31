import type { PrivateKeyAccount } from "viem";
import { Delta402Client, formatUsdc, type ClientState, type Result } from "../../sdk/src/client.ts";
import type { Laporan } from "../penjual/celah.ts";

const MAKS_KEJADIAN = 30;

export interface Kejadian {
  jam: string;
  jenis: Result["status"];
  pesan: string;
  transaksi?: string;
}

/** Semua yang perlu diingat tentang satu agen. Berbentuk data biasa, jadi bisa dikirim ke browser. */
export interface DataPeserta {
  cek: number;
  bayar: number;
  gratis: number;
  kejadian: Kejadian[];
  state?: ClientState;
}

export interface OpsiPeserta {
  alamat: string;
  akun: PrivateKeyAccount;
  jaringan: `eip155:${number}`;
  batasHarga: string;
  batasHarian: string;
  /** false meniru agen x402 biasa, yang tidak mengirim label sama sekali. */
  pakaiLabel: boolean;
  fetch?: typeof fetch;
}

export const pesertaBaru = (): DataPeserta => ({ cek: 0, bayar: 0, gratis: 0, kejadian: [] });

/** Satu agen di papan pembanding, beserta hitungan dan riwayatnya. */
export class Peserta {
  readonly data: DataPeserta;
  readonly #alamat: string;
  readonly #agen: Delta402Client;

  constructor(opsi: OpsiPeserta, data = pesertaBaru()) {
    this.data = data;
    this.#alamat = opsi.alamat;
    this.#agen = new Delta402Client({
      account: opsi.akun, network: opsi.jaringan, maxPrice: opsi.batasHarga, dailyLimit: opsi.batasHarian,
      sendLabels: opsi.pakaiLabel, fetch: opsi.fetch, state: data.state,
    });
    data.state = this.#agen.state;
  }

  async cek(): Promise<void> {
    const d = this.data;
    const h = await this.#agen.get<Laporan>(this.#alamat);
    d.cek++;
    if (h.status === "new") d.bayar++;
    if (h.status === "unchanged") d.gratis++;
    d.kejadian.unshift({
      jam: new Date().toISOString(),
      jenis: h.status,
      pesan:
        h.status === "unchanged" ? "304, nothing new, free"
        : h.status === "new" ? `200, paid ${formatUsdc(h.price)} USDC`
        : h.message,
      ...(h.status === "new" ? { transaksi: h.transaction } : {}),
    });
    d.kejadian.length = Math.min(d.kejadian.length, MAKS_KEJADIAN);
  }

  /** Bentuk yang ditampilkan halaman. */
  ringkas() {
    const { cek, bayar, gratis, kejadian } = this.data;
    const s = this.#agen.state;
    const laporan = s.saved[new URL(this.#alamat).href]?.data as Laporan | undefined;
    return {
      cek, bayar, gratis, kejadian,
      biaya: formatUsdc(BigInt(s.spent)),
      tertahan: formatUsdc(BigInt(s.pending)),
      laporan: laporan ?? null,
    };
  }
}

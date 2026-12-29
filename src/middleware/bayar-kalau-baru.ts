import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { bacaJson, tulisJson } from "./simpanan.ts";

/** Milidetik, atau teks seperti "500ms", "10s", "10m", "1h". */
export type Durasi = number | string;

export interface OpsiBayarKalauBaru<T> {
  /** Rahasia untuk membuat tanda (ETag). Minimal 32 karakter. */
  rahasia: string;
  /** Mengambil data terbaru untuk satu kunci. Lempar error kalau sumbernya gagal. */
  ambilData: (kunci: string, sinyal: AbortSignal) => T | Promise<T>;
  /** Bagian data yang menentukan "baru". Jangan sertakan jam pengambilan atau ID request. */
  hitungDari: (data: T) => unknown;
  /** Memisahkan versi per sumber daya. Kosongkan kalau datanya sama untuk semua orang. */
  kunci?: (req: Request) => string;
  /** Jarak minimal antar pengambilan data untuk satu kunci. */
  tiap: Durasi;
  /** Data yang lebih tua dari ini tidak dijual dan tidak dijawab 304. */
  basiSetelah: Durasi;
  /** File untuk menyimpan nomor versi. Tanpa ini, semua tanda mati saat server dinyalakan ulang. */
  simpanan?: string;
  /** Batas waktu satu pengambilan data. Bawaan 10 detik. */
  batasWaktu?: Durasi;
  /** Jumlah kunci paling banyak yang diingat. Bawaan 10.000. */
  maksKunci?: number;
  /** Dipanggil saat pengambilan data gagal. Bawaannya menulis ke console. */
  saatGagal?: (error: unknown) => void;
  /** Sumber waktu, untuk pengujian. */
  sekarang?: () => number;
}

export interface BayarKalauBaru {
  /** Dipasang SEBELUM middleware x402. */
  gerbang: RequestHandler;
  /** Dipasang SESUDAH middleware x402. */
  kirim: RequestHandler;
  /** Menghapus catatan sebuah kunci. Semua tanda lamanya mati. */
  lupakan: (kunci: string) => void;
}

/** Yang disimpan ke file. `asal` acak, supaya nomor versi lama tidak pernah terpakai lagi. */
interface Versi {
  asal: string;
  nomor: number;
  sidik: string;
}

interface Potret {
  versi: Versi;
  /** Data sudah berbentuk teks, jadi tidak bisa ikut berubah kalau objek aslinya diubah. */
  badan: string;
  diambil: number;
}

interface Entri {
  potret?: Potret;
  cobaLagi: number;
  berjalan?: Promise<void>;
}

const JEDA_SETELAH_GAGAL = 5_000;
const POLA_TANDA = /^(?:W\/)?"([0-9a-f]{64})"$/;

export function bayarKalauBaru<T>(opsi: OpsiBayarKalauBaru<T>): BayarKalauBaru {
  if (typeof opsi.rahasia !== "string" || opsi.rahasia.length < 32) {
    throw new Error("`rahasia` wajib diisi, minimal 32 karakter acak.");
  }
  const tiap = keMilidetik(opsi.tiap, "tiap");
  const basiSetelah = keMilidetik(opsi.basiSetelah, "basiSetelah");
  const batasWaktu = keMilidetik(opsi.batasWaktu ?? "10s", "batasWaktu");
  if (basiSetelah < tiap) throw new Error("`basiSetelah` tidak boleh lebih kecil dari `tiap`.");
  const maksKunci = opsi.maksKunci ?? 10_000;
  const sekarang = opsi.sekarang ?? Date.now;
  const saatGagal =
    opsi.saatGagal ?? ((e: unknown) => console.error("Pengambilan data gagal:", e));

  const versiTersimpan = muatVersi(opsi.simpanan);
  const entri = new Map<string, Entri>();
  const lolos = new WeakMap<Request, { tanda: string; badan: string }>();

  const hmac = (...bagian: (string | number)[]) =>
    createHmac("sha256", opsi.rahasia).update(JSON.stringify(bagian)).digest("hex");
  const buatTanda = (kunci: string, v: Versi) => hmac("tanda", kunci, v.asal, v.nomor);

  function simpanVersi(kunci: string, versi: Versi | undefined): void {
    const baru = new Map(versiTersimpan);
    if (versi) baru.set(kunci, versi);
    else baru.delete(kunci);
    // File ditulis dulu. Kalau gagal, versi baru tidak dipakai dan tidak dijual.
    if (opsi.simpanan) tulisJson(opsi.simpanan, { format: 1, versi: [...baru] });
    if (versi) versiTersimpan.set(kunci, versi);
    else versiTersimpan.delete(kunci);
  }

  async function segarkan(kunci: string, e: Entri): Promise<void> {
    const mulai = sekarang();
    try {
      const data = await denganBatasWaktu((s) => opsi.ambilData(kunci, s), batasWaktu);
      const badan = JSON.stringify(data);
      if (badan === undefined) throw new Error("`ambilData` tidak mengembalikan data.");
      const sidik = hmac("sidik", rapikan(opsi.hitungDari(data)));

      let versi = versiTersimpan.get(kunci);
      if (versi?.sidik !== sidik) {
        versi = versi
          ? { asal: versi.asal, nomor: versi.nomor + 1, sidik }
          : { asal: randomBytes(16).toString("hex"), nomor: 1, sidik };
        simpanVersi(kunci, versi);
      }
      e.potret = { versi, badan, diambil: mulai };
      e.cobaLagi = mulai + tiap;
    } catch (error) {
      e.cobaLagi = sekarang() + Math.min(tiap, JEDA_SETELAH_GAGAL);
      saatGagal(error);
    }
  }

  /** Mengembalikan data yang masih segar, atau undefined kalau server tidak bisa memastikannya. */
  async function ambilPotret(kunci: string): Promise<Potret | undefined> {
    let e = entri.get(kunci);
    if (!e) {
      if (entri.size >= maksKunci) throw new Error(`Jumlah kunci melewati batas ${maksKunci}.`);
      e = { cobaLagi: 0 };
      entri.set(kunci, e);
    }
    if (e.berjalan || sekarang() >= e.cobaLagi) {
      const milik = e;
      // Permintaan yang datang bersamaan menunggu satu pengambilan yang sama.
      e.berjalan ??= segarkan(kunci, e).finally(() => (milik.berjalan = undefined));
      await e.berjalan;
    }
    const p = e.potret;
    return p && sekarang() - p.diambil <= basiSetelah ? p : undefined;
  }

  const gerbang: RequestHandler = async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    let kunci = "";
    let potret: Potret | undefined;
    try {
      kunci = opsi.kunci ? opsi.kunci(req) : "";
      potret = await ambilPotret(kunci);
    } catch (error) {
      saatGagal(error);
    }
    if (!potret) {
      res.status(503).set("Retry-After", "5");
      res.json({ error: "Data terbaru belum bisa dipastikan. Kamu tidak ditagih." });
      return;
    }

    const tanda = buatTanda(kunci, potret.versi);
    if (tandaCocok(req.headers["if-none-match"], tanda)) {
      res.set("ETag", `"${tanda}"`).status(304).end();
      return;
    }

    // Express punya pengecekan 304 sendiri saat mengirim jawaban. Kalau header ini dibiarkan,
    // nilai seperti `*` membuat pembeli membayar lalu menerima isi kosong.
    delete req.headers["if-none-match"];
    delete req.headers["if-modified-since"];
    lolos.set(req, { tanda, badan: potret.badan });
    next();
  };

  const kirim: RequestHandler = (req, res, next) => {
    // Memakai salinan yang diperiksa gerbang, bukan data yang mungkin sudah berubah sesudahnya.
    const isi = lolos.get(req);
    if (!isi) {
      next(new Error("`kirim` dipanggil tanpa `gerbang` di depannya."));
      return;
    }
    res.set("Cache-Control", "private, no-store");
    res.set("ETag", `"${isi.tanda}"`);
    res.type("json").send(isi.badan);
  };

  function lupakan(kunci: string): void {
    entri.delete(kunci);
    if (versiTersimpan.has(kunci)) simpanVersi(kunci, undefined);
  }

  return { gerbang, kirim, lupakan };
}

/** Hanya menerima satu tanda. `*`, daftar tanda, dan bentuk lain dianggap tidak punya tanda. */
function tandaCocok(header: string | undefined, tanda: string): boolean {
  const kiriman = header === undefined ? undefined : POLA_TANDA.exec(header.trim())?.[1];
  return kiriman !== undefined && timingSafeEqual(Buffer.from(kiriman), Buffer.from(tanda));
}

/** JSON dengan urutan kolom tetap, supaya {a,b} dan {b,a} menghasilkan sidik yang sama. */
function rapikan(nilai: unknown): string {
  const teks = JSON.stringify(nilai);
  if (teks === undefined) throw new Error("`hitungDari` tidak mengembalikan nilai.");
  return JSON.stringify(JSON.parse(teks), (_kolom, isi) =>
    isi !== null && typeof isi === "object" && !Array.isArray(isi)
      ? { kolom: Object.entries(isi).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) }
      : isi,
  );
}

function muatVersi(path: string | undefined): Map<string, Versi> {
  const isi = path ? (bacaJson(path) as { versi?: [string, Versi][] } | undefined) : undefined;
  return new Map(Array.isArray(isi?.versi) ? isi.versi : []);
}

function denganBatasWaktu<T>(kerja: (s: AbortSignal) => T | Promise<T>, ms: number): Promise<T> {
  const pengendali = new AbortController();
  return new Promise<T>((selesai, gagal) => {
    const timer = setTimeout(() => {
      const error = new Error(`Sumber data tidak menjawab dalam ${ms} ms.`);
      pengendali.abort(error);
      gagal(error);
    }, ms);
    Promise.resolve()
      .then(() => kerja(pengendali.signal))
      .then(selesai, gagal)
      .finally(() => clearTimeout(timer));
  });
}

const SATUAN: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

export function keMilidetik(durasi: Durasi, nama = "durasi"): number {
  const cocok = typeof durasi === "string" ? /^(\d+)(ms|s|m|h)$/.exec(durasi) : null;
  const ms = cocok ? Number(cocok[1]) * SATUAN[cocok[2]!]! : durasi;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) {
    throw new Error(`\`${nama}\` tidak valid. Contoh yang benar: "10s", "10m", atau 5000.`);
  }
  return ms;
}

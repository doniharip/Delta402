import { fileURLToPath } from "node:url";
import express, { type ErrorRequestHandler, type Express } from "express";
import type { PrivateKeyAccount } from "viem";
import { Agen, daftarkan, keUsdc, type Hasil } from "../agen/agen.ts";
import type { Mode } from "../pengaturan.ts";
import { LIBRARY_CONTOH } from "../penjual/celah.ts";

export interface OpsiDasbor {
  penjual: string;
  akun: PrivateKeyAccount;
  jaringan: `eip155:${number}`;
  token: string;
  batasHarga: bigint;
  batasHarian: bigint;
  mode: Mode;
  jeda?: number;
}

interface Kejadian {
  jam: string;
  jenis: Hasil["jenis"];
  pesan: string;
  transaksi?: string;
}

interface Peserta {
  agen: Agen;
  cek: number;
  bayar: number;
  gratis: number;
  kejadian: Kejadian[];
}

const FOLDER_PUBLIK = fileURLToPath(new URL("../../public", import.meta.url));

export function buatDasbor(opsi: OpsiDasbor): { app: Express; berhenti: () => void } {
  const jeda = opsi.jeda ?? 3_000;
  let peserta: { biasa: Peserta; delta: Peserta } | undefined;
  let menyiapkan: Promise<void> | undefined;
  let berjalan = false;
  let putaran = 0;
  let sumberRusak = false;

  async function siapkan(): Promise<void> {
    const id = await daftarkan(opsi.penjual, LIBRARY_CONTOH);
    const buat = (jalur: string, pakaiLabel: boolean): Peserta => ({
      agen: new Agen({
        alamat: `${opsi.penjual}/${jalur}/${id}`,
        akun: opsi.akun,
        jaringan: opsi.jaringan,
        token: opsi.token,
        batasHarga: opsi.batasHarga,
        batasHarian: opsi.batasHarian,
        pakaiLabel,
      }),
      cek: 0,
      bayar: 0,
      gratis: 0,
      kejadian: [],
    });
    peserta = { biasa: buat("biasa", false), delta: buat("pantau", true) };
  }

  async function satuCek(p: Peserta): Promise<void> {
    const h = await p.agen.cek();
    p.cek++;
    if (h.jenis === "dibeli") p.bayar++;
    if (h.jenis === "tetap") p.gratis++;
    const pesan =
      h.jenis === "tetap" ? "304, nothing new, free"
      : h.jenis === "dibeli" ? `200, paid ${keUsdc(h.harga)} USDC`
      : h.pesan;
    p.kejadian.unshift({
      jam: new Date().toLocaleTimeString("en-GB"),
      jenis: h.jenis,
      pesan,
      ...(h.jenis === "dibeli" ? { transaksi: h.transaksi } : {}),
    });
    p.kejadian.length = Math.min(p.kejadian.length, 30);
  }

  async function ulangi(nomor: number): Promise<void> {
    // `nomor` memastikan putaran lama berhenti walaupun tombol mulai ditekan lagi.
    while (berjalan && nomor === putaran && peserta) {
      await Promise.all([satuCek(peserta.biasa), satuCek(peserta.delta)]);
      await new Promise((ok) => setTimeout(ok, jeda));
    }
  }

  const berhenti = () => {
    berjalan = false;
    putaran++;
  };

  async function perintahPenjual(jalur: string, badan: unknown): Promise<unknown> {
    const res = await fetch(`${opsi.penjual}${jalur}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(badan),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`The seller answered with status ${res.status}.`);
    return res.json();
  }

  const ringkas = (p: Peserta) => ({
    cek: p.cek,
    bayar: p.bayar,
    gratis: p.gratis,
    biaya: keUsdc(BigInt(p.agen.catatan.dibayar)),
    tertahan: keUsdc(BigInt(p.agen.catatan.tertahan)),
    label: p.agen.catatan.label ?? null,
    laporan: p.agen.catatan.laporan ?? null,
    kejadian: p.kejadian,
  });

  const app = express();
  app.disable("x-powered-by");
  app.use(express.static(FOLDER_PUBLIK));
  app.use("/api", express.json(), (req, res, next) => {
    // Header khusus ini tidak bisa dikirim situs lain tanpa izin, jadi mereka tidak bisa
    // menyuruh agen berbelanja lewat browser pengguna.
    if (req.method === "POST" && req.get("X-Delta402") !== "1") {
      res.status(403).json({ error: "Request refused." });
      return;
    }
    next();
  });

  app.get("/api/status", (_req, res) => {
    res.json({
      mode: opsi.mode,
      berjalan,
      sumberRusak,
      jeda,
      batasHarga: keUsdc(opsi.batasHarga),
      batasHarian: keUsdc(opsi.batasHarian),
      dompet: opsi.akun.address,
      library: LIBRARY_CONTOH,
      biasa: peserta ? ringkas(peserta.biasa) : null,
      delta: peserta ? ringkas(peserta.delta) : null,
    });
  });

  app.post("/api/mulai", async (_req, res) => {
    if (!peserta) await (menyiapkan ??= siapkan().finally(() => (menyiapkan = undefined)));
    if (!berjalan) {
      berjalan = true;
      void ulangi(++putaran);
    }
    res.json({ berjalan });
  });

  app.post("/api/berhenti", (_req, res) => {
    berhenti();
    res.json({ berjalan });
  });

  app.post("/api/celah-baru", async (req, res) => {
    res.json(await perintahPenjual("/demo/celah-baru", req.body?.lain === true ? { library: "lain" } : {}));
  });

  app.post("/api/sumber", async (req, res) => {
    const rusak = req.body?.rusak === true;
    await perintahPenjual("/demo/sumber", { rusak });
    sumberRusak = rusak;
    res.json({ rusak });
  });

  const tanganiError: ErrorRequestHandler = (error, _req, res, _next) => {
    console.error(error);
    res.status(502).json({ error: error instanceof Error ? error.message : "Something went wrong." });
  };
  app.use(tanganiError);

  return { app, berhenti };
}

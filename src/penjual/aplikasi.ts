import { join } from "node:path";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import type { FacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import express, { type ErrorRequestHandler, type Express } from "express";
import { rateLimit } from "express-rate-limit";
import { bayarKalauBaru, type Durasi } from "../middleware/index.ts";
import { buatLaporan, SumberCelahTiruan, type Laporan } from "./celah.ts";
import { MasukanSalah, PenyimpanDaftar, periksaLibrary } from "./daftar.ts";

export interface OpsiPenjual {
  facilitator: FacilitatorClient;
  jaringan: `eip155:${number}`;
  dompet: string;
  harga?: string;
  rahasia: string;
  folderData: string;
  tiap: Durasi;
  basiSetelah: Durasi;
  /** Menyalakan /biasa (x402 tanpa gerbang) dan tombol /demo. Jangan dinyalakan di server publik. */
  demo?: boolean;
}

/** Urutan celah dan perubahan ringkasan tidak dianggap sebagai data baru. */
export const penentuBaru = (d: Laporan): string[] =>
  d.celah.map((c) => [c.id, c.library, c.versi_kamu, c.tingkat, c.perbaikan].join("|")).sort();

export function buatPenjual(opsi: OpsiPenjual): { app: Express; sumber: SumberCelahTiruan } {
  const sumber = new SumberCelahTiruan();
  const daftar = new PenyimpanDaftar(join(opsi.folderData, "daftar.json"), (id) => celah.lupakan(id));

  const laporanUntuk = (id: string): Laporan => {
    const library = daftar.ambil(id);
    if (!library) throw new Error("Daftar tidak ditemukan.");
    return buatLaporan(library, sumber.ambil());
  };

  const celah = bayarKalauBaru<Laporan>({
    rahasia: opsi.rahasia,
    kunci: (req) => String(req.params.id),
    ambilData: laporanUntuk,
    tiap: opsi.tiap,
    basiSetelah: opsi.basiSetelah,
    hitungDari: penentuBaru,
    simpanan: join(opsi.folderData, "versi.json"),
    saatGagal: (e) => console.warn("Pengambilan data gagal:", e instanceof Error ? e.message : e),
  });

  const app = express();
  app.disable("x-powered-by");

  const batas = (windowMs: number, limit: number) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Terlalu banyak permintaan. Coba lagi nanti." },
    });
  app.use(["/pantau", "/biasa"], batas(60_000, 300));

  app.post("/daftar", batas(3_600_000, opsi.demo ? 500 : 30), express.json({ limit: "256kb" }), (req, res) => {
    res.status(201).json({ id: daftar.tambah(periksaLibrary(req.body)) });
  });

  // Daftar yang tidak ada dijawab 404 lebih dulu, supaya tidak ada yang membayar untuk itu.
  app.get(["/pantau/:id", "/biasa/:id"], (req, res, next) => {
    if (daftar.ambil(String(req.params.id))) next();
    else res.status(404).json({ error: "Daftar tidak ditemukan. Daftarkan library lagi." });
  });

  const jual = (description: string) => ({
    accepts: {
      scheme: "exact",
      price: opsi.harga ?? "$0.01",
      network: opsi.jaringan,
      payTo: opsi.dompet,
    } as const,
    description,
    mimeType: "application/json",
  });

  app.get("/pantau/:id", celah.gerbang);
  app.use(
    paymentMiddleware(
      {
        "GET /pantau/:id": jual("Laporan celah keamanan, dibayar hanya kalau ada yang baru"),
        ...(opsi.demo ? { "GET /biasa/:id": jual("Laporan celah keamanan, x402 biasa") } : {}),
      },
      new x402ResourceServer(opsi.facilitator).register(opsi.jaringan, new ExactEvmScheme()),
    ),
  );
  app.get("/pantau/:id", celah.kirim);

  if (opsi.demo) {
    app.get("/biasa/:id", (req, res) => {
      let laporan: Laporan;
      try {
        laporan = laporanUntuk(String(req.params.id));
      } catch {
        res.status(503).json({ error: "Sumber data tidak bisa dihubungi." });
        return;
      }
      res.json(laporan);
    });
    app.post("/demo/celah-baru", express.json(), (req, res) => {
      const library: unknown = req.body?.library;
      res.json(sumber.munculkan(typeof library === "string" ? library : undefined));
    });
    app.post("/demo/sumber", express.json(), (req, res) => {
      sumber.rusak = req.body?.rusak === true;
      res.json({ rusak: sumber.rusak });
    });
  }

  const tanganiError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof MasukanSalah ? 400 : Number(error?.status) || 500;
    if (status >= 500) console.error(error);
    const pesan =
      error instanceof MasukanSalah ? error.message
      : status === 413 ? "Daftar library terlalu besar."
      : status < 500 ? "Permintaan tidak valid."
      : "Server sedang bermasalah.";
    res.status(status).json({ error: pesan });
  };
  app.use(tanganiError);

  return { app, sumber };
}

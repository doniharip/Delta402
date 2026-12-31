import { join } from "node:path";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import type { FacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import express, { type ErrorRequestHandler, type Express } from "express";
import { rateLimit } from "express-rate-limit";
import { payOnChange, type Duration } from "../../sdk/src/server.ts";
import { buatLaporan, SumberCelahTiruan, type Laporan, type Library } from "./celah.ts";
import { MasukanSalah, PenyimpanDaftar, periksaLibrary } from "./daftar.ts";

export interface OpsiPenjual {
  facilitator: FacilitatorClient;
  jaringan: `eip155:${number}`;
  dompet: string;
  harga?: string;
  rahasia: string;
  /** Tempat menyimpan daftar library dan nomor versi. Tidak dipakai kalau `daftarTetap` diisi. */
  folderData?: string;
  /** Daftar yang sudah ditentukan. Tidak ada yang ditulis ke disk, jadi cocok untuk Vercel. */
  daftarTetap?: ReadonlyMap<string, Library[]>;
  tiap: Duration;
  basiSetelah: Duration;
  /** Menyalakan /plain (x402 tanpa gerbang) dan tombol /demo. Jangan dinyalakan di server publik. */
  demo?: boolean;
}

/** Urutan celah dan perubahan ringkasan tidak dianggap sebagai data baru. */
export const penentuBaru = (d: Laporan): string[] =>
  d.vulnerabilities.map((c) => [c.id, c.library, c.your_version, c.severity, c.fix].join("|")).sort();

export function buatPenjual(opsi: OpsiPenjual): { app: Express; sumber: SumberCelahTiruan } {
  const sumber = new SumberCelahTiruan();
  const { daftarTetap, folderData = "data" } = opsi;
  const simpanan = daftarTetap
    ? undefined
    : new PenyimpanDaftar(join(folderData, "daftar.json"), (id) => celah.forget(id));
  const daftar = daftarTetap
    ? { ambil: (id: string) => daftarTetap.get(id) }
    : simpanan!;

  const laporanUntuk = (id: string): Laporan => {
    const library = daftar.ambil(id);
    if (!library) throw new Error("List not found.");
    return buatLaporan(library, sumber.ambil());
  };

  const celah = payOnChange<Laporan>({
    secret: opsi.rahasia,
    key: (req) => String(req.params.id),
    fetchData: laporanUntuk,
    refreshEvery: opsi.tiap,
    staleAfter: opsi.basiSetelah,
    changeOn: penentuBaru,
    ...(daftarTetap ? { stateless: true } : { storage: join(folderData, "versi.json") }),
    onError: (e) => console.warn("Fetching data failed:", e instanceof Error ? e.message : e),
  });

  const app = express();
  app.disable("x-powered-by");

  const batas = (windowMs: number, limit: number) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many requests. Try again later." },
    });
  if (simpanan) {
    app.use(["/watch", "/plain"], batas(60_000, 300));
    app.post("/register", batas(3_600_000, opsi.demo ? 500 : 30), express.json({ limit: "256kb" }), (req, res) => {
      res.status(201).json({ id: simpanan.tambah(periksaLibrary(req.body)) });
    });
  }

  // Daftar yang tidak ada dijawab 404 lebih dulu, supaya tidak ada yang membayar untuk itu.
  app.get(["/watch/:id", "/plain/:id"], (req, res, next) => {
    if (daftar.ambil(String(req.params.id))) next();
    else res.status(404).json({ error: "List not found. Register your libraries again." });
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

  app.get("/watch/:id", celah.gate);
  app.use(
    paymentMiddleware(
      {
        "GET /watch/:id": jual("Vulnerability report, paid only when something is new"),
        ...(opsi.demo ? { "GET /plain/:id": jual("Vulnerability report, plain x402") } : {}),
      },
      new x402ResourceServer(opsi.facilitator).register(opsi.jaringan, new ExactEvmScheme()),
    ),
  );
  app.get("/watch/:id", celah.send);

  if (opsi.demo) {
    app.get("/plain/:id", (req, res) => {
      let laporan: Laporan;
      try {
        laporan = laporanUntuk(String(req.params.id));
      } catch {
        res.status(503).json({ error: "The data source can't be reached." });
        return;
      }
      res.json(laporan);
    });
    app.post("/demo/new-vulnerability", express.json(), (req, res) => {
      const library: unknown = req.body?.library;
      res.json(sumber.munculkan(typeof library === "string" ? library : undefined));
    });
    app.post("/demo/source", express.json(), (req, res) => {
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
      : status === 413 ? "The library list is too large."
      : status < 500 ? "Invalid request."
      : "The server ran into a problem.";
    res.status(status).json({ error: pesan });
  };
  app.use(tanganiError);

  return { app, sumber };
}

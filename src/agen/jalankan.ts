import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as tunggu } from "node:timers/promises";
import { parseArgs } from "node:util";
import { privateKeyToAccount } from "viem/accounts";
import { keMilidetik } from "../middleware/bayar-kalau-baru.ts";
import { bacaJson, tulisJson } from "../middleware/simpanan.ts";
import {
  bacaMode, batasHarga, batasHarian, FOLDER_DATA, JARINGAN, kunciAgen, PORT_PENJUAL, USDC,
} from "../pengaturan.ts";
import { Agen, daftarkan, keUsdc, type Catatan, type Hasil } from "./agen.ts";
import { bacaPackageLock } from "./package-lock.ts";

const { values: arg } = parseArgs({
  options: {
    lock: { type: "string", default: "package-lock.json" },
    penjual: { type: "string", default: `http://127.0.0.1:${PORT_PENJUAL}` },
    tiap: { type: "string", default: "1h" },
    sekali: { type: "boolean", default: false },
  },
});

interface Tersimpan {
  sidik: string;
  id: string;
  catatan: Catatan;
}

const mode = bacaMode();
const jeda = keMilidetik(arg.tiap, "--tiap");
const library = bacaPackageLock(arg.lock);
const path = join(FOLDER_DATA, "agen.json");
const sidik = createHash("sha256").update(JSON.stringify([arg.penjual, mode, library])).digest("hex");

const lama = bacaJson(path) as Tersimpan | undefined;
let id: string;
let catatan: Catatan | undefined;
if (lama?.sidik === sidik) {
  ({ id, catatan } = lama);
} else {
  id = await daftarkan(arg.penjual, library);
  // Daftar baru berarti laporan baru, tetapi belanja hari ini tetap dihitung.
  if (lama) catatan = { ...lama.catatan, label: undefined, laporan: undefined };
}

const agen = new Agen({
  alamat: `${arg.penjual}/pantau/${id}`,
  akun: privateKeyToAccount(kunciAgen(mode)),
  jaringan: JARINGAN,
  token: USDC,
  batasHarga: batasHarga(),
  batasHarian: batasHarian(mode),
  catatan,
  simpan: (c) => tulisJson(path, { sidik, id, catatan: c } satisfies Tersimpan),
});

console.log(`Memantau ${Object.keys(library).length} library dari ${arg.lock} (mode ${mode}).`);
for (;;) {
  const hasil = await agen.cek();
  console.log(`[${new Date().toLocaleTimeString("id-ID")}] ${jelaskan(hasil)}`);
  if (hasil.jenis === "gagal") process.exitCode = 1;
  if (arg.sekali) break;
  await tunggu(jeda);
}

function jelaskan(h: Hasil): string {
  if (h.jenis === "tetap") return "Belum ada yang baru. Gratis.";
  if (h.jenis === "belum-pasti") return `PERINGATAN: ${h.pesan} Jangan anggap aman.`;
  if (h.jenis !== "dibeli") return `PERINGATAN: ${h.pesan}`;
  const kepala = `Laporan baru, dibayar ${keUsdc(h.harga)} USDC (${h.transaksi || "tanpa bukti"}).`;
  if (h.laporan.celah.length === 0) return `${kepala} Tidak ada celah yang cocok.`;
  const isi = h.laporan.celah.map(
    (c) => `  - [${c.tingkat}] ${c.library} ${c.versi_kamu}: ${c.ringkasan} Saran: ${c.perbaikan} (${c.id})`,
  );
  return [kepala, ...isi].join("\n");
}

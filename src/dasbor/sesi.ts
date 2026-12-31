import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buatPenjual } from "../penjual/aplikasi.ts";
import { LIBRARY_CONTOH } from "../penjual/celah.ts";
import { FacilitatorSimulasi } from "../penjual/facilitator-simulasi.ts";
import { fetchDalamMemori } from "./fetch-dalam-memori.ts";
import { Peserta, pesertaBaru, type DataPeserta } from "./peserta.ts";

// Demo untuk hosting tanpa server tetap (Vercel). Server tidak mengingat apa pun: seluruh keadaan
// demo dibawa browser, lalu penjual, gerbang, x402, dan kedua agen dibangun ulang di setiap panggilan.
// Selalu simulasi, jadi pengunjung yang mengubah keadaannya hanya mengubah tampilannya sendiri.

const JARINGAN = "eip155:84532";
const ALAMAT = "http://demo.internal";
const ID = "demo";
/** Bukan rahasia sungguhan. Harus sama di semua server, dan di sini tidak ada yang dijaga. */
const RAHASIA = "label-secret-for-the-public-simulation-only";
const BATAS = { batasHarga: "0.01", batasHarian: "5" };
const JEDA = 3_000;
const MAKS_CELAH = 50;

export interface Sesi {
  /** Satu isi per celah yang dimunculkan. true berarti di library lain. */
  celah: boolean[];
  rusak: boolean;
  biasa: DataPeserta;
  delta: DataPeserta;
}

export class SesiSalah extends Error {}

export async function jalankanSesi(masukan: unknown) {
  const { aksi, lain, rusak, sesi: kiriman } = (masukan ?? {}) as Record<string, unknown>;
  const sesi = kiriman === undefined
    ? { celah: [], rusak: false, biasa: pesertaBaru(), delta: pesertaBaru() }
    : periksa(kiriman);

  if (aksi === "celah-baru") {
    if (sesi.celah.length >= MAKS_CELAH) throw new SesiSalah("That is enough for one demo. Reload the page to start over.");
    sesi.celah.push(lain === true);
  } else if (aksi === "sumber") sesi.rusak = rusak === true;
  else if (aksi !== "cek" && aksi !== undefined) throw new SesiSalah("Unknown action.");

  const { app, sumber } = buatPenjual({
    facilitator: new FacilitatorSimulasi(JARINGAN),
    jaringan: JARINGAN,
    dompet: "0x000000000000000000000000000000000000dEaD",
    rahasia: RAHASIA,
    daftarTetap: new Map([[ID, Object.entries(LIBRARY_CONTOH)]]),
    tiap: "1s",
    basiSetelah: "1m",
    demo: true,
  });
  const celah = sesi.celah.map((diLibraryLain) => sumber.munculkan(diLibraryLain ? "lain" : undefined));
  sumber.rusak = sesi.rusak;

  const umum = {
    akun: privateKeyToAccount(generatePrivateKey()), jaringan: JARINGAN, ...BATAS, fetch: fetchDalamMemori(app),
  } as const;
  const biasa = new Peserta({ ...umum, alamat: `${ALAMAT}/plain/${ID}`, pakaiLabel: false }, sesi.biasa);
  const delta = new Peserta({ ...umum, alamat: `${ALAMAT}/watch/${ID}`, pakaiLabel: true }, sesi.delta);
  if (aksi === "cek") await Promise.all([biasa.cek(), delta.cek()]);

  const baru = aksi === "celah-baru" ? celah.at(-1) : undefined;
  return {
    sesi,
    ...(baru ? { id: baru.id, library: baru.library } : {}),
    status: {
      hosted: true, mode: "simulation", jeda: JEDA, sumberRusak: sesi.rusak, library: LIBRARY_CONTOH,
      biasa: biasa.ringkas(), delta: delta.ringkas(),
    },
  };
}

function periksa(x: unknown): Sesi {
  const s = x as Sesi | null;
  const angka = (n: unknown) => typeof n === "string" && /^\d{1,15}$/.test(n);
  const peserta = (p: DataPeserta | undefined) =>
    [p?.cek, p?.bayar, p?.gratis].every(Number.isSafeInteger) &&
    Array.isArray(p!.kejadian) && p!.kejadian.length <= 30 &&
    typeof p!.state?.day === "string" && angka(p!.state.spent) && angka(p!.state.pending) &&
    typeof p!.state.saved === "object" && p!.state.saved !== null;
  if (
    !Array.isArray(s?.celah) || s.celah.length > MAKS_CELAH || typeof s.rusak !== "boolean" ||
    !peserta(s.biasa) || !peserta(s.delta)
  ) throw new SesiSalah("The demo state is invalid. Reload the page.");
  return s;
}

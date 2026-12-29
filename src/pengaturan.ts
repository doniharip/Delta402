import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isAddress, type Hex } from "viem";
import { tulisJson } from "./middleware/simpanan.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const env = (nama: string) => process.env[nama]?.trim() || undefined;

export const JARINGAN = "eip155:84532"; // Base Sepolia, jaringan uji coba
/** Kontrak USDC di Base Sepolia. Agen menolak membayar dengan token lain. */
export const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
export const URL_FACILITATOR = env("URL_FACILITATOR") ?? "https://x402.org/facilitator";
export const FOLDER_DATA = env("FOLDER_DATA") ?? "data";
export const PORT_PENJUAL = Number(env("PORT_PENJUAL") ?? 4021);
export const PORT_DASBOR = Number(env("PORT_DASBOR") ?? 4022);

export type Mode = "simulasi" | "testnet";

export function bacaMode(): Mode {
  const mode = env("MODE") ?? "simulasi";
  if (mode !== "simulasi" && mode !== "testnet") {
    throw new Error("MODE harus `simulasi` atau `testnet`.");
  }
  return mode;
}

export function alamatPenjual(mode: Mode): Hex {
  const alamat = env("DOMPET_PENJUAL");
  if (alamat && isAddress(alamat)) return alamat;
  if (mode === "simulasi" && !alamat) return "0x000000000000000000000000000000000000dEaD";
  throw new Error("DOMPET_PENJUAL di .env belum diisi dengan alamat dompet yang benar.");
}

export function kunciAgen(mode: Mode): Hex {
  const kunci = env("KUNCI_AGEN");
  if (kunci && /^0x[0-9a-fA-F]{64}$/.test(kunci)) return kunci as Hex;
  // Di mode simulasi tidak ada uang, jadi dompet sekali pakai sudah cukup.
  if (mode === "simulasi" && !kunci) return `0x${randomBytes(32).toString("hex")}`;
  throw new Error("KUNCI_AGEN di .env belum benar. Jalankan `npm run dompet` untuk membuatnya.");
}

/** Batas belanja harian per agen, dalam satuan terkecil USDC. */
export const batasHarian = (mode: Mode) => bacaUsdc("BATAS_HARIAN", mode === "testnet" ? "0.10" : "5");

/** Harga tertinggi untuk satu pembelian, dalam satuan terkecil USDC. */
export const batasHarga = () => bacaUsdc("BATAS_HARGA", "0.01");

/** Mengubah "0.10" menjadi 100000n, karena USDC punya 6 angka desimal. */
function bacaUsdc(nama: string, bawaan: string): bigint {
  const teks = env(nama) ?? bawaan;
  if (!/^\d+(\.\d{1,6})?$/.test(teks)) throw new Error(`${nama} harus angka, misalnya 0.10.`);
  const [utuh, pecahan = ""] = teks.split(".");
  return BigInt(utuh + pecahan.padEnd(6, "0"));
}

/** Memakai RAHASIA_TANDA dari .env, atau membuatnya sekali dan menyimpannya di folder data. */
export function rahasiaTanda(): string {
  const dariEnv = env("RAHASIA_TANDA");
  if (dariEnv) return dariEnv;
  const path = join(FOLDER_DATA, "rahasia-tanda.json");
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as string;
  const baru = randomBytes(32).toString("hex");
  tulisJson(path, baru);
  return baru;
}

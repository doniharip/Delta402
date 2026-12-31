import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isAddress, type Hex } from "viem";
import { writeJson } from "../sdk/src/storage.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const env = (nama: string) => process.env[nama]?.trim() || undefined;

export const JARINGAN = "eip155:84532"; // Base Sepolia, jaringan uji coba
export const URL_FACILITATOR = env("FACILITATOR_URL") ?? "https://x402.org/facilitator";
export const FOLDER_DATA = env("DATA_FOLDER") ?? "data";
export const PORT_PENJUAL = Number(env("SELLER_PORT") ?? 4021);
export const PORT_DASBOR = Number(env("DASHBOARD_PORT") ?? 4022);

export type Mode = "simulation" | "testnet";

export function bacaMode(): Mode {
  const mode = env("MODE") ?? "simulation";
  if (mode !== "simulation" && mode !== "testnet") {
    throw new Error("MODE must be `simulation` or `testnet`.");
  }
  return mode;
}

export function alamatPenjual(mode: Mode): Hex {
  const alamat = env("SELLER_WALLET");
  if (alamat && isAddress(alamat)) return alamat;
  if (mode === "simulation" && !alamat) return "0x000000000000000000000000000000000000dEaD";
  throw new Error("SELLER_WALLET in .env is not a valid wallet address.");
}

export function kunciAgen(mode: Mode): Hex {
  const kunci = env("AGENT_KEY");
  if (kunci && /^0x[0-9a-fA-F]{64}$/.test(kunci)) return kunci as Hex;
  // Di mode simulasi tidak ada uang, jadi dompet sekali pakai sudah cukup.
  if (mode === "simulation" && !kunci) return `0x${randomBytes(32).toString("hex")}`;
  throw new Error("AGENT_KEY in .env is not valid. Run `npm run wallet` to create one.");
}

/** Batas belanja harian per agen, dalam USDC. */
export const batasHarian = (mode: Mode) => env("DAILY_LIMIT") ?? (mode === "testnet" ? "0.10" : "5");

/** Harga tertinggi untuk satu pembelian, dalam USDC. */
export const batasHarga = () => env("MAX_PRICE") ?? "0.01";

/** Memakai LABEL_SECRET dari .env, atau membuatnya sekali dan menyimpannya di folder data. */
export function rahasiaTanda(): string {
  const dariEnv = env("LABEL_SECRET");
  if (dariEnv) return dariEnv;
  const path = join(FOLDER_DATA, "rahasia-tanda.json");
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as string;
  const baru = randomBytes(32).toString("hex");
  writeJson(path, baru);
  return baru;
}

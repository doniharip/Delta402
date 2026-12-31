import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as tunggu } from "node:timers/promises";
import { parseArgs } from "node:util";
import { privateKeyToAccount } from "viem/accounts";
import { Delta402Client, formatUsdc, stateFile, type Result } from "../../sdk/src/client.ts";
import { toMilliseconds } from "../../sdk/src/server.ts";
import { readJson, writeJson } from "../../sdk/src/storage.ts";
import type { Laporan } from "../penjual/celah.ts";
import { bacaMode, batasHarga, batasHarian, FOLDER_DATA, JARINGAN, kunciAgen, PORT_PENJUAL } from "../pengaturan.ts";
import { daftarkan } from "./daftarkan.ts";
import { bacaPackageLock } from "./package-lock.ts";

const { values: arg } = parseArgs({
  options: {
    lock: { type: "string", default: "package-lock.json" },
    seller: { type: "string", default: `http://127.0.0.1:${PORT_PENJUAL}` },
    every: { type: "string", default: "1h" },
    once: { type: "boolean", default: false },
  },
});

const mode = bacaMode();
const jeda = toMilliseconds(arg.every, "--every");
const library = bacaPackageLock(arg.lock);

// Daftar yang sama tidak didaftarkan lagi, supaya laporan yang sudah dibeli tetap berlaku.
const pathDaftar = join(FOLDER_DATA, "agent-list.json");
const sidik = createHash("sha256").update(JSON.stringify([arg.seller, mode, library])).digest("hex");
const lama = readJson(pathDaftar) as { sidik: string; id: string } | undefined;
const id = lama?.sidik === sidik ? lama.id : await daftarkan(arg.seller, library);
if (id !== lama?.id) writeJson(pathDaftar, { sidik, id });

const agen = new Delta402Client({
  ...stateFile(join(FOLDER_DATA, "agent-state.json")),
  account: privateKeyToAccount(kunciAgen(mode)),
  network: JARINGAN,
  maxPrice: batasHarga(),
  dailyLimit: batasHarian(mode),
});

console.log(`Watching ${Object.keys(library).length} libraries from ${arg.lock} (mode: ${mode}).`);
for (;;) {
  const hasil = await agen.get<Laporan>(`${arg.seller}/watch/${id}`);
  console.log(`[${new Date().toLocaleTimeString("en-GB")}] ${jelaskan(hasil)}`);
  if (hasil.status === "failed") process.exitCode = 1;
  if (arg.once) break;
  await tunggu(jeda);
}

function jelaskan(h: Result<Laporan>): string {
  if (h.status === "unchanged") return "Nothing new. Free.";
  if (h.status === "unavailable") return `WARNING: ${h.message} Don't assume you are safe.`;
  if (h.status !== "new") return `WARNING: ${h.message}`;
  const kepala = `New report, paid ${formatUsdc(h.price)} USDC (${h.transaction || "no receipt"}).`;
  const isi = h.data.vulnerabilities.map(
    (c) => `  - [${c.severity}] ${c.library} ${c.your_version}: ${c.summary} Fix: ${c.fix} (${c.id})`,
  );
  return isi.length ? [kepala, ...isi].join("\n") : `${kepala} No matching vulnerabilities.`;
}

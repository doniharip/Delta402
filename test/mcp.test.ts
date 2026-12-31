import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { generatePrivateKey } from "viem/accounts";
import { parseOrigins } from "../mcp/src/server.ts";
import { daftarkan } from "../src/agen/daftarkan.ts";
import { buatPenjual } from "../src/penjual/aplikasi.ts";
import { FacilitatorSimulasi } from "../src/penjual/facilitator-simulasi.ts";
import { folderSementara, JARINGAN, nyalakan, PENJUAL, RAHASIA } from "./bantuan.ts";

const PROGRAM = fileURLToPath(new URL("../mcp/src/index.ts", import.meta.url));

test("MCP lewat stdio: bayar sekali, lalu gratis, dan penjual asing ditolak", async (t) => {
  const facilitator = new FacilitatorSimulasi(JARINGAN);
  const { app } = buatPenjual({
    facilitator, jaringan: JARINGAN, dompet: PENJUAL, rahasia: RAHASIA,
    folderData: folderSementara(t), tiap: 1, basiSetelah: 5_000,
  });
  const url = await nyalakan(t, app);
  const id = await daftarkan(url, { lodash: "4.17.20" });

  const klien = new Client({ name: "uji", version: "1.0.0" });
  await klien.connect(new StdioClientTransport({
    command: process.execPath,
    args: [PROGRAM],
    env: {
      DELTA402_PRIVATE_KEY: generatePrivateKey(),
      DELTA402_ALLOWED_ORIGINS: url,
      DELTA402_STATE_FILE: join(folderSementara(t), "mcp.json"),
    },
  }));
  t.after(() => klien.close());
  const panggil = async (name: string, args = {}) => {
    const h = await klien.callTool({ name, arguments: args });
    return JSON.parse((h.content as { text: string }[])[0]!.text);
  };

  assert.deepEqual((await klien.listTools()).tools.map((x) => x.name), ["get_paid_data", "get_spending"]);
  const alamat = `${url}/watch/${id}`;
  const pertama = await panggil("get_paid_data", { url: alamat });
  assert.deepEqual([pertama.status, pertama.paid_usdc, pertama.data.library_count], ["new", "0.01", 1]);
  const kedua = await panggil("get_paid_data", { url: alamat });
  assert.deepEqual([kedua.status, kedua.paid_usdc, kedua.data.library_count], ["unchanged", "0.00", 1]);
  assert.equal(facilitator.tagihan.length, 1);

  for (const asing of ["http://127.0.0.1:1/x", `${url}@contoh.com/x`, "bukan alamat"]) {
    assert.equal((await panggil("get_paid_data", { url: asing })).status, "refused");
  }
  const belanja = await panggil("get_spending");
  assert.equal(belanja.spent_today_usdc, "0.01");
  assert.deepEqual(belanja.saved_addresses, [alamat]);
});

test("MCP tidak mau menyala tanpa kunci atau daftar penjual, dan tidak mencetak kuncinya", () => {
  const jalan = (env: Record<string, string>) => spawnSync(process.execPath, [PROGRAM], { env, encoding: "utf8" });
  const tanpaKunci = jalan({ DELTA402_PRIVATE_KEY: "kunci-salah-rahasia" });
  assert.equal(tanpaKunci.status, 1);
  assert.match(tanpaKunci.stderr, /DELTA402_PRIVATE_KEY/);
  assert.ok(!tanpaKunci.stderr.includes("kunci-salah-rahasia"));
  assert.match(jalan({ DELTA402_PRIVATE_KEY: generatePrivateKey() }).stderr, /DELTA402_ALLOWED_ORIGINS/);
  assert.throws(() => parseOrigins("file:///etc"), /valid origin/);
});

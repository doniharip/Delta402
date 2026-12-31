import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { jalankanSesi, type Sesi } from "../src/dasbor/sesi.ts";
import handler from "../src/dasbor/vercel.ts";
import { minta } from "./bantuan.ts";

/** Setiap langkah lewat JSON, seperti yang terjadi antara browser dan Vercel. */
async function langkah(sesi: Sesi | undefined, aksi: string, lain = {}) {
  return JSON.parse(JSON.stringify(await jalankanSesi({ aksi, sesi, ...lain }))) as Awaited<ReturnType<typeof jalankanSesi>>;
}

test("demo tanpa server tetap: tagihan sama dengan demo lokal", async () => {
  let j = await langkah(undefined, "cek");
  for (let i = 0; i < 3; i++) j = await langkah(j.sesi, "cek");
  assert.deepEqual([j.status.biasa.biaya, j.status.delta.biaya], ["0.04", "0.01"]);
  assert.equal(j.status.delta.gratis, 3);

  const celah = await langkah(j.sesi, "celah-baru");
  assert.equal(celah.library, "lodash");
  j = await langkah(celah.sesi, "cek");
  assert.equal(j.status.delta.biaya, "0.02");
  assert.equal(j.status.delta.laporan!.vulnerabilities.length, 1);

  j = await langkah((await langkah(j.sesi, "celah-baru", { lain: true })).sesi, "cek");
  assert.equal(j.status.delta.kejadian[0]!.jenis, "unchanged");

  j = await langkah((await langkah(j.sesi, "sumber", { rusak: true })).sesi, "cek");
  assert.equal(j.status.delta.kejadian[0]!.jenis, "unavailable");
  j = await langkah((await langkah(j.sesi, "sumber", { rusak: false })).sesi, "cek");
  assert.equal(j.status.delta.kejadian[0]!.jenis, "unchanged");
  assert.equal(j.status.delta.biaya, "0.02");
});

test("fungsi Vercel: keadaan awal, satu langkah, dan masukan rusak", async (t) => {
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/session`;

  const awal = JSON.parse((await minta(url)).isi);
  assert.equal(awal.hosted, true);
  assert.equal(awal.delta.cek, 0);
  const j = await minta(url, {}, "POST", { aksi: "cek" });
  assert.equal(j.status, 200);
  const { sesi } = JSON.parse(j.isi) as { sesi: Sesi };

  const rusak = [
    { aksi: "ngawur" }, { aksi: "cek", sesi: null }, { aksi: "cek", sesi: { ...sesi, celah: Array(51).fill(true) } },
    { aksi: "cek", sesi: { ...sesi, delta: { ...sesi.delta, state: { ...sesi.delta.state, spent: "-1" } } } },
  ];
  for (const badan of rusak) assert.equal((await minta(url, {}, "POST", badan)).status, 400, JSON.stringify(badan).slice(0, 60));
  assert.equal((await minta(url, {}, "POST", "x".repeat(300_000))).status, 413);
  assert.equal((await minta(url, {}, "DELETE")).status, 405);
});

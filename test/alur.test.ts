import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Delta402Client, formatUsdc, parseUsdc, stateFile, type ClientOptions } from "../sdk/src/client.ts";
import { daftarkan } from "../src/agen/daftarkan.ts";
import { bacaPackageLock } from "../src/agen/package-lock.ts";
import { buatDasbor } from "../src/dasbor/aplikasi.ts";
import { buatPenjual, penentuBaru } from "../src/penjual/aplikasi.ts";
import { buatLaporan, type Laporan, LIBRARY_CONTOH, SumberCelahTiruan } from "../src/penjual/celah.ts";
import { FacilitatorSimulasi } from "../src/penjual/facilitator-simulasi.ts";
import { folderSementara, JARINGAN, minta, nyalakan, PENJUAL, RAHASIA } from "./bantuan.ts";

const lewat = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function siapkan(t: TestContext, demo = true, harga?: string) {
  const facilitator = new FacilitatorSimulasi(JARINGAN);
  const { app, sumber } = buatPenjual({
    facilitator, jaringan: JARINGAN, dompet: PENJUAL, rahasia: RAHASIA,
    folderData: folderSementara(t), tiap: 1, basiSetelah: 40, demo, harga,
  });
  const url = await nyalakan(t, app);
  const id = await daftarkan(url, LIBRARY_CONTOH);
  const agen = ({ alamat = `${url}/watch/${id}`, ...ubah }: Partial<ClientOptions> & { alamat?: string } = {}) => {
    const klien = new Delta402Client({
      account: privateKeyToAccount(generatePrivateKey()), maxPrice: "0.01", dailyLimit: "1", ...ubah,
    });
    return { cek: () => klien.get<Laporan>(alamat), klien };
  };
  return { facilitator, sumber, url, id, agen };
}

test("agen: bayar pertama, gratis selama sama, bayar lagi saat ada celah baru", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  assert.equal((await a.cek()).status, "new");
  for (let i = 0; i < 5; i++) assert.equal((await a.cek()).status, "unchanged");
  assert.equal(s.facilitator.tagihan.length, 1);

  s.sumber.munculkan();
  await lewat(5);
  const h = await a.cek();
  assert.ok(h.status === "new");
  assert.equal(h.data.vulnerabilities[0]!.library, "lodash");
  assert.equal(h.price, 10_000n);
  assert.equal((await a.cek()).status, "unchanged");
  assert.equal(a.klien.state.spent, "20000");
  assert.equal(a.klien.state.pending, "0");
});

test("celah di library lain tidak ditagih", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  await a.cek();
  s.sumber.munculkan("lain");
  await lewat(5);
  assert.equal((await a.cek()).status, "unchanged");
});

test("urutan celah tidak menentukan data baru", () => {
  const sumber = new SumberCelahTiruan();
  for (let i = 0; i < 3; i++) sumber.munculkan();
  const library = Object.entries(LIBRARY_CONTOH);
  const maju = buatLaporan(library, sumber.ambil());
  const mundur = buatLaporan(library, sumber.ambil().toReversed());
  assert.equal(maju.vulnerabilities.length, 3);
  assert.notDeepEqual(maju, mundur);
  assert.deepEqual(penentuBaru(maju), penentuBaru(mundur));
});

test("agen x402 biasa membayar setiap kali", async (t) => {
  const s = await siapkan(t);
  const a = s.agen({ alamat: `${s.url}/plain/${s.id}`, sendLabels: false });
  for (let i = 0; i < 4; i++) assert.equal((await a.cek()).status, "new");
  assert.equal(s.facilitator.tagihan.length, 4);
});

test("batas belanja menghentikan pembayaran, dan kembali terbuka besok", async (t) => {
  const s = await siapkan(t);
  let kini = new Date("2026-12-29T10:00:00Z");
  const a = s.agen({ dailyLimit: "0.01", now: () => kini });
  await a.cek();
  s.sumber.munculkan();
  await lewat(5);
  assert.equal((await a.cek()).status, "refused");
  assert.equal(s.facilitator.tagihan.length, 1);
  kini = new Date("2026-12-30T10:00:00Z");
  assert.equal((await a.cek()).status, "new");
});

test("agen menolak harga di atas batas per pembelian tanpa menandatangani", async (t) => {
  const s = await siapkan(t, true, "$0.010001");
  const a = s.agen();
  const h = await a.cek();
  assert.ok(h.status === "refused");
  assert.match(h.message, /0\.010001 USDC/);
  assert.equal(a.klien.state.pending, "0");
  assert.equal(s.facilitator.tagihan.length, 0);
  assert.equal((await s.agen({ maxPrice: "0.010001" }).cek()).status, "new");
});

test("agen menolak token yang tidak dikenal", async (t) => {
  const s = await siapkan(t);
  const a = s.agen({ asset: "0x1111111111111111111111111111111111111111" });
  assert.equal((await a.cek()).status, "refused");
  assert.equal(s.facilitator.tagihan.length, 0);
});

test("panggilan bersamaan tidak bisa melewati batas harian", async (t) => {
  const s = await siapkan(t);
  const a = s.agen({ alamat: `${s.url}/plain/${s.id}`, sendLabels: false, dailyLimit: "0.02" });
  const hasil = (await Promise.all([a.cek(), a.cek(), a.cek(), a.cek()])).map((h) => h.status);
  assert.deepEqual(hasil, ["new", "new", "refused", "refused"]);
  assert.equal(s.facilitator.tagihan.length, 2);
});

test("pembayaran yang tidak pasti tetap dihitung ke batas belanja", async (t) => {
  const s = await siapkan(t);
  s.facilitator.gagalkanTagihan = true;
  const a = s.agen({ dailyLimit: "0.02" });
  assert.equal((await a.cek()).status, "failed");
  assert.equal((await a.cek()).status, "failed");
  assert.equal((await a.cek()).status, "refused");
  assert.equal(a.klien.state.spent, "0");
  assert.equal(a.klien.state.pending, "20000");
});

test("sumber mati: agen memberi peringatan, tidak menganggap aman", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  await a.cek();
  s.sumber.rusak = true;
  await lewat(60);
  assert.equal((await a.cek()).status, "unavailable");
  assert.equal(s.facilitator.tagihan.length, 1);
});

test("agen yang dinyalakan ulang tidak membayar lagi", async (t) => {
  const s = await siapkan(t);
  const path = join(folderSementara(t), "agen.json");
  await s.agen(stateFile(path)).cek();
  const b = s.agen(stateFile(path));
  assert.equal((await b.cek()).status, "unchanged");
  assert.equal(s.facilitator.tagihan.length, 1);
});

test("pendaftaran memeriksa masukan", async (t) => {
  const s = await siapkan(t);
  for (const salah of [{}, [], { lodash: "ngawur" }, { "a b": "1.0.0" }, { lodash: { x: 1 } }]) {
    assert.equal((await minta(`${s.url}/register`, {}, "POST", salah)).status, 400, JSON.stringify(salah));
  }
  const ok = await minta(`${s.url}/register`, {}, "POST", { lodash: ["4.17.20", "3.10.1"] });
  assert.equal(ok.status, 201);
  assert.equal((await minta(`${s.url}/watch/tidak-ada`)).status, 404);
});

test("tanpa mode demo: endpoint demo dan x402 biasa tidak ada", async (t) => {
  const s = await siapkan(t, false);
  assert.equal((await minta(`${s.url}/plain/${s.id}`)).status, 404);
  assert.equal((await minta(`${s.url}/demo/new-vulnerability`, {}, "POST", {})).status, 404);
});

test("package-lock dibaca, termasuk versi ganda dan paket ber-scope", (t) => {
  const path = join(folderSementara(t), "package-lock.json");
  writeFileSync(path, JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { name: "saya", version: "1.0.0" },
      "node_modules/lodash": { version: "4.17.20" },
      "node_modules/x/node_modules/lodash": { version: "3.10.1" },
      "node_modules/@a/b": { version: "2.0.0" },
      "node_modules/tautan": { link: true },
      "node_modules/alias": { name: "asli", version: "1.1.1" },
    },
  }));
  assert.deepEqual(bacaPackageLock(path), {
    "@a/b": ["2.0.0"], asli: ["1.1.1"], lodash: ["3.10.1", "4.17.20"],
  });
});

test("formatUsdc", () => {
  assert.equal(formatUsdc(0n), "0.00");
  assert.equal(formatUsdc(10_000n), "0.01");
  assert.equal(formatUsdc(1_234_567n), "1.234567");
  assert.equal(formatUsdc(5_000_000n), "5.00");
  for (const n of [0n, 1n, 10_000n, 5_000_000n]) assert.equal(parseUsdc(formatUsdc(n)), n);
  for (const salah of ["", "-1", "1e3", "0.0000001", "1,5"]) assert.throws(() => parseUsdc(salah));
});

test("dashboard: dua agen berjalan, selisih biaya terlihat, situs lain ditolak", async (t) => {
  const s = await siapkan(t);
  const d = buatDasbor({
    penjual: s.url, akun: privateKeyToAccount(generatePrivateKey()), jaringan: JARINGAN,
    batasHarga: "0.01", batasHarian: "1", mode: "simulation", jeda: 20,
  });
  t.after(d.berhenti);
  const url = await nyalakan(t, d.app);
  assert.equal((await minta(`${url}/api/mulai`, {}, "POST", {})).status, 403);
  const kirim = (p: string, b = {}) => minta(`${url}/api/${p}`, { "X-Delta402": "1" }, "POST", b);
  const status = async () => JSON.parse((await minta(`${url}/api/status`)).isi);
  assert.equal((await kirim("mulai")).status, 200);
  while ((await status()).biasa.cek < 4) await lewat(20);
  assert.equal((await status()).delta.bayar, 1);
  await kirim("celah-baru");
  while ((await status()).delta.bayar < 2) await lewat(20);
  await kirim("berhenti");
  const akhir = await status();
  assert.equal(akhir.delta.biaya, "0.02");
  assert.ok(Number(akhir.biasa.biaya) > 0.02);
  assert.equal(akhir.delta.laporan.vulnerabilities.length, 1);
});

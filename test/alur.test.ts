import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Agen, daftarkan, keUsdc, type Catatan, type OpsiAgen } from "../src/agen/agen.ts";
import { bacaPackageLock } from "../src/agen/package-lock.ts";
import { buatDasbor } from "../src/dasbor/aplikasi.ts";
import { USDC } from "../src/pengaturan.ts";
import { buatPenjual, penentuBaru } from "../src/penjual/aplikasi.ts";
import { buatLaporan, LIBRARY_CONTOH, SumberCelahTiruan } from "../src/penjual/celah.ts";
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
  const agen = (ubah: Partial<OpsiAgen> = {}) =>
    new Agen({
      alamat: `${url}/pantau/${id}`, akun: privateKeyToAccount(generatePrivateKey()),
      jaringan: JARINGAN, token: USDC, batasHarga: 10_000n, batasHarian: 1_000_000n, ...ubah,
    });
  return { facilitator, sumber, url, id, agen };
}

test("agen: bayar pertama, gratis selama sama, bayar lagi saat ada celah baru", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  assert.equal((await a.cek()).jenis, "dibeli");
  for (let i = 0; i < 5; i++) assert.equal((await a.cek()).jenis, "tetap");
  assert.equal(s.facilitator.tagihan.length, 1);

  s.sumber.munculkan();
  await lewat(5);
  const h = await a.cek();
  assert.ok(h.jenis === "dibeli");
  assert.equal(h.laporan.celah[0]!.library, "lodash");
  assert.equal(h.harga, 10_000n);
  assert.equal((await a.cek()).jenis, "tetap");
  assert.equal(a.catatan.dibayar, "20000");
  assert.equal(a.catatan.tertahan, "0");
});

test("celah di library lain tidak ditagih", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  await a.cek();
  s.sumber.munculkan("lain");
  await lewat(5);
  assert.equal((await a.cek()).jenis, "tetap");
});

test("urutan celah tidak menentukan data baru", () => {
  const sumber = new SumberCelahTiruan();
  for (let i = 0; i < 3; i++) sumber.munculkan();
  const library = Object.entries(LIBRARY_CONTOH);
  const maju = buatLaporan(library, sumber.ambil());
  const mundur = buatLaporan(library, sumber.ambil().toReversed());
  assert.equal(maju.celah.length, 3);
  assert.notDeepEqual(maju, mundur);
  assert.deepEqual(penentuBaru(maju), penentuBaru(mundur));
});

test("agen x402 biasa membayar setiap kali", async (t) => {
  const s = await siapkan(t);
  const a = s.agen({ alamat: `${s.url}/biasa/${s.id}`, pakaiLabel: false });
  for (let i = 0; i < 4; i++) assert.equal((await a.cek()).jenis, "dibeli");
  assert.equal(s.facilitator.tagihan.length, 4);
});

test("batas belanja menghentikan pembayaran, dan kembali terbuka besok", async (t) => {
  const s = await siapkan(t);
  let kini = new Date("2026-12-29T10:00:00Z");
  const a = s.agen({ batasHarian: 10_000n, sekarang: () => kini });
  await a.cek();
  s.sumber.munculkan();
  await lewat(5);
  assert.equal((await a.cek()).jenis, "batas");
  assert.equal(s.facilitator.tagihan.length, 1);
  kini = new Date("2026-12-30T10:00:00Z");
  assert.equal((await a.cek()).jenis, "dibeli");
});

test("agen menolak harga di atas batas per pembelian tanpa menandatangani", async (t) => {
  const s = await siapkan(t, true, "$0.010001");
  const a = s.agen();
  const h = await a.cek();
  assert.ok(h.jenis === "batas");
  assert.match(h.pesan, /0\.010001 USDC/);
  assert.equal(a.catatan.tertahan, "0");
  assert.equal(s.facilitator.tagihan.length, 0);
  assert.equal((await s.agen({ batasHarga: 10_001n }).cek()).jenis, "dibeli");
});

test("agen menolak token yang tidak dikenal", async (t) => {
  const s = await siapkan(t);
  const a = s.agen({ token: "0x1111111111111111111111111111111111111111" });
  assert.equal((await a.cek()).jenis, "batas");
  assert.equal(s.facilitator.tagihan.length, 0);
});

test("pembayaran yang tidak pasti tetap dihitung ke batas belanja", async (t) => {
  const s = await siapkan(t);
  s.facilitator.gagalkanTagihan = true;
  const a = s.agen({ batasHarian: 20_000n });
  assert.equal((await a.cek()).jenis, "gagal");
  assert.equal((await a.cek()).jenis, "gagal");
  assert.equal((await a.cek()).jenis, "batas");
  assert.equal(a.catatan.dibayar, "0");
  assert.equal(a.catatan.tertahan, "20000");
});

test("sumber mati: agen memberi peringatan, tidak menganggap aman", async (t) => {
  const s = await siapkan(t);
  const a = s.agen();
  await a.cek();
  s.sumber.rusak = true;
  await lewat(60);
  assert.equal((await a.cek()).jenis, "belum-pasti");
  assert.equal(s.facilitator.tagihan.length, 1);
});

test("agen yang dinyalakan ulang tidak membayar lagi", async (t) => {
  const s = await siapkan(t);
  let disk = "";
  await s.agen({ simpan: (c) => (disk = JSON.stringify(c)) }).cek();
  const b = s.agen({ catatan: JSON.parse(disk) as Catatan });
  assert.equal((await b.cek()).jenis, "tetap");
  assert.equal(s.facilitator.tagihan.length, 1);
});

test("pendaftaran memeriksa masukan", async (t) => {
  const s = await siapkan(t);
  for (const salah of [{}, [], { lodash: "ngawur" }, { "a b": "1.0.0" }, { lodash: { x: 1 } }]) {
    assert.equal((await minta(`${s.url}/daftar`, {}, "POST", salah)).status, 400, JSON.stringify(salah));
  }
  const ok = await minta(`${s.url}/daftar`, {}, "POST", { lodash: ["4.17.20", "3.10.1"] });
  assert.equal(ok.status, 201);
  assert.equal((await minta(`${s.url}/pantau/tidak-ada`)).status, 404);
});

test("tanpa mode demo: endpoint demo dan x402 biasa tidak ada", async (t) => {
  const s = await siapkan(t, false);
  assert.equal((await minta(`${s.url}/biasa/${s.id}`)).status, 404);
  assert.equal((await minta(`${s.url}/demo/celah-baru`, {}, "POST", {})).status, 404);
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

test("keUsdc", () => {
  assert.equal(keUsdc(0n), "0.00");
  assert.equal(keUsdc(10_000n), "0.01");
  assert.equal(keUsdc(1_234_567n), "1.234567");
  assert.equal(keUsdc(5_000_000n), "5.00");
});

test("dashboard: dua agen berjalan, selisih biaya terlihat, situs lain ditolak", async (t) => {
  const s = await siapkan(t);
  const d = buatDasbor({
    penjual: s.url, akun: privateKeyToAccount(generatePrivateKey()), jaringan: JARINGAN,
    token: USDC, batasHarga: 10_000n, batasHarian: 1_000_000n, mode: "simulasi", jeda: 20,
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
  assert.equal(akhir.delta.laporan.celah.length, 1);
});

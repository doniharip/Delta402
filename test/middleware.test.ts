import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import express from "express";
import { payOnChange, type PayOnChangeOptions } from "../sdk/src/server.ts";
import { FacilitatorSimulasi } from "../src/penjual/facilitator-simulasi.ts";
import {
  beli, folderSementara, JARINGAN, minta, nyalakan, PENJUAL, RAHASIA, tandaTangani,
} from "./bantuan.ts";

interface Kurs {
  usd_idr: number;
  jam?: number;
}

async function siapkan(t: TestContext, ubah: Partial<PayOnChangeOptions<Kurs>> = {}) {
  const dunia = { data: { usd_idr: 16000 } as Kurs, rusak: false, waktu: 1_000_000, ambil: 0 };
  const fasilitator = new FacilitatorSimulasi(JARINGAN);
  const kurs = payOnChange<Kurs>({
    secret: RAHASIA,
    fetchData: () => {
      dunia.ambil++;
      if (dunia.rusak) throw new Error("sumber mati");
      return dunia.data;
    },
    changeOn: (d) => d.usd_idr,
    key: (req) => String(req.params.id),
    refreshEvery: 100,
    staleAfter: 1000,
    onError: () => {},
    now: () => dunia.waktu,
    ...ubah,
  });
  const app = express();
  app.get("/kurs/:id", kurs.gate);
  const accepts = { scheme: "exact", price: "$0.01", network: JARINGAN, payTo: PENJUAL } as const;
  app.use(
    paymentMiddleware(
      { "GET /kurs/:id": { accepts }, "GET /biasa": { accepts } },
      new x402ResourceServer(fasilitator).register(JARINGAN, new ExactEvmScheme()),
    ),
  );
  app.get("/kurs/:id", kurs.send);
  app.get("/biasa", (_req, res) => void res.json(dunia.data));
  const url = await nyalakan(t, app);
  return {
    dunia, fasilitator, url, kurs,
    alamat: `${url}/kurs/a`,
    ubahKurs(n: number) {
      dunia.data = { ...dunia.data, usd_idr: n };
      dunia.waktu += 100;
    },
    tagihan: () => fasilitator.tagihan.length,
  };
}

test("tanpa tanda: 402, lalu bayar dan terima data beserta tanda", async (t) => {
  const s = await siapkan(t);
  const j402 = await minta(s.alamat);
  assert.equal(j402.status, 402);
  assert.ok(!j402.isi.includes("16000"));
  const j = await beli(s.alamat);
  assert.equal(j.status, 200);
  assert.deepEqual(JSON.parse(j.isi), { usd_idr: 16000 });
  assert.match(j.header.etag!, /^"[0-9a-f]{64}"$/);
  assert.match(j.header["cache-control"]!, /no-store/);
  assert.match(j.header["cache-control"]!, /private/);
  assert.equal(s.tagihan(), 1);
});

test("data sama: 304 kosong, gratis, termasuk bentuk W/", async (t) => {
  const s = await siapkan(t);
  const { etag } = (await beli(s.alamat)).header;
  for (const tanda of [etag!, `W/${etag}`]) {
    const j = await minta(s.alamat, { "If-None-Match": tanda });
    assert.equal(j.status, 304);
    assert.equal(j.isi, "");
    assert.equal(j.header.etag, etag);
  }
  assert.equal(s.tagihan(), 1);
});

test("hanya jam yang berubah: tetap 304", async (t) => {
  const s = await siapkan(t);
  const { etag } = (await beli(s.alamat)).header;
  s.dunia.data = { jam: 123, usd_idr: 16000 };
  s.dunia.waktu += 100;
  assert.equal((await minta(s.alamat, { "If-None-Match": etag! })).status, 304);
});

test("urutan kolom yang berubah: tetap 304", async (t) => {
  const s = await siapkan(t, { changeOn: (d) => d });
  s.dunia.data = { usd_idr: 16000, jam: 1 };
  const { etag } = (await beli(s.alamat)).header;
  s.dunia.data = { jam: 1, usd_idr: 16000 };
  s.dunia.waktu += 100;
  assert.equal((await minta(s.alamat, { "If-None-Match": etag! })).status, 304);
});

test("data berubah: 402 tanpa bocoran, lalu 200 dengan tanda baru", async (t) => {
  const s = await siapkan(t);
  const lama = (await beli(s.alamat)).header.etag!;
  s.ubahKurs(16050);
  const j402 = await minta(s.alamat, { "If-None-Match": lama });
  assert.equal(j402.status, 402);
  const j = await beli(s.alamat, { "If-None-Match": lama });
  assert.equal(j.status, 200);
  assert.deepEqual(JSON.parse(j.isi), { usd_idr: 16050 });
  assert.notEqual(j.header.etag, lama);
  const tandaBaru = j.header.etag!.replaceAll('"', "");
  assert.ok(!(JSON.stringify(j402.header) + j402.isi).includes(tandaBaru));
  assert.equal(s.tagihan(), 2);
});

test("berubah lalu kembali ke nilai lama: tanda lama tetap mati", async (t) => {
  const s = await siapkan(t);
  const lama = (await beli(s.alamat)).header.etag!;
  s.ubahKurs(16050);
  assert.equal((await minta(s.alamat, { "If-None-Match": lama })).status, 402);
  s.ubahKurs(16000);
  assert.equal((await minta(s.alamat, { "If-None-Match": lama })).status, 402);
});

test("tanda tidak sah: 402, dan setelah dibayar isinya lengkap", async (t) => {
  const s = await siapkan(t);
  const benar = (await beli(s.alamat)).header.etag!;
  const milikLain = (await beli(`${s.url}/kurs/b`)).header.etag!;
  assert.notEqual(benar, milikLain);
  const palsu = `"${"0".repeat(64)}"`;
  for (const tanda of ["*", `${palsu}, ${benar}`, `${benar}, ${palsu}`, palsu, milikLain, "ngawur"]) {
    const sebelum = s.tagihan();
    const j = await beli(s.alamat, { "If-None-Match": tanda });
    assert.equal(j.status, 200, tanda);
    assert.deepEqual(JSON.parse(j.isi), { usd_idr: 16000 }, tanda);
    assert.equal(s.tagihan(), sebelum + 1);
  }
});

test("pembanding: x402 biasa menagih untuk 304 kosong", async (t) => {
  const s = await siapkan(t);
  const j = await beli(`${s.url}/biasa`, { "If-None-Match": "*" });
  assert.equal(j.status, 304);
  assert.equal(j.isi, "");
  assert.equal(s.tagihan(), 1);
});

test("menebak dengan hash polos tidak pernah mendapat 304", async (t) => {
  const s = await siapkan(t);
  for (let n = 15990; n <= 16010; n++) {
    for (const isi of [String(n), JSON.stringify({ usd_idr: n })]) {
      const tebakan = `"${createHash("sha256").update(isi).digest("hex")}"`;
      assert.equal((await minta(s.alamat, { "If-None-Match": tebakan })).status, 402);
    }
  }
});

test("sumber gagal: data segar masih dipakai, data basi menjadi 503 tanpa tagihan", async (t) => {
  const s = await siapkan(t);
  const etag = (await beli(s.alamat)).header.etag!;
  s.dunia.rusak = true;
  s.dunia.waktu += 500;
  assert.equal((await minta(s.alamat, { "If-None-Match": etag })).status, 304);
  s.dunia.waktu += 600;
  assert.equal((await minta(s.alamat, { "If-None-Match": etag })).status, 503);
  assert.equal((await minta(s.alamat)).status, 503);
  assert.equal(s.tagihan(), 1);
  s.dunia.rusak = false;
  s.dunia.waktu += 100;
  assert.equal((await minta(s.alamat, { "If-None-Match": etag })).status, 304);
});

test("sumber gagal di antara 402 dan pembayaran: 503, tidak ditagih", async (t) => {
  const s = await siapkan(t);
  const j = await beli(s.alamat, {}, () => {
    s.dunia.rusak = true;
    s.dunia.waktu += 2000;
  });
  assert.equal(j.status, 503);
  assert.equal(s.tagihan(), 0);
});

test("sumber data yang menggantung dihentikan oleh batas waktu", async (t) => {
  const s = await siapkan(t, { fetchData: () => new Promise(() => {}), timeout: 50 });
  assert.equal((await minta(s.alamat)).status, 503);
});

test("data berubah di antara 402 dan pembayaran: versi terbaru, ditagih sekali", async (t) => {
  const s = await siapkan(t);
  const j = await beli(s.alamat, {}, () => s.ubahKurs(16100));
  assert.deepEqual(JSON.parse(j.isi), { usd_idr: 16100 });
  assert.equal(s.tagihan(), 1);
  assert.equal((await minta(s.alamat, { "If-None-Match": j.header.etag! })).status, 304);
});

test("tanda yang cocok tidak ditagih walaupun membawa pembayaran", async (t) => {
  const s = await siapkan(t);
  const etag = (await beli(s.alamat)).header.etag!;
  const bayar = await tandaTangani(await minta(s.alamat));
  assert.equal((await minta(s.alamat, { "If-None-Match": etag, ...bayar })).status, 304);
  assert.equal(s.tagihan(), 1);
});

test("penagihan gagal: tidak ada data atau tanda yang bocor", async (t) => {
  const s = await siapkan(t);
  s.fasilitator.gagalkanTagihan = true;
  const j = await beli(s.alamat);
  assert.equal(j.status, 402);
  assert.ok(!j.isi.includes("16000"));
  s.fasilitator.gagalkanTagihan = false;
  const tandaAsli = (await beli(s.alamat)).header.etag;
  assert.notEqual(j.header.etag, tandaAsli);
});

test("pembayaran yang sama tidak bisa dipakai dua kali", async (t) => {
  const s = await siapkan(t);
  const bayar = await tandaTangani(await minta(s.alamat));
  assert.equal((await minta(s.alamat, bayar)).status, 200);
  assert.equal((await minta(s.alamat, bayar)).status, 402);
});

test("variasi alamat dan HEAD tidak bisa melewati kasir", async (t) => {
  const s = await siapkan(t);
  for (const p of ["/KURS/a", "/kurs/a/", "/%6burs/a", "/kurs/a?x=1", "/kurs/%2561", "//kurs/a", "/kurs//a"]) {
    const j = await minta(s.url + p);
    assert.ok(j.status === 402 || j.status === 404, `${p} menjawab ${j.status}`);
    assert.ok(!j.isi.includes("16000"), p);
  }
  assert.equal((await minta(s.alamat, {}, "HEAD")).status, 402);
});

test("server dinyalakan ulang: tanda dikenali kalau data sama, mati kalau berubah", async (t) => {
  const simpanan = join(folderSementara(t), "versi.json");
  const a = await siapkan(t, { storage: simpanan });
  const etag = (await beli(a.alamat)).header.etag!;

  const b = await siapkan(t, { storage: simpanan });
  assert.equal((await minta(b.alamat, { "If-None-Match": etag })).status, 304);

  const c = await siapkan(t, { storage: simpanan });
  c.dunia.data = { usd_idr: 17000 };
  assert.equal((await minta(c.alamat, { "If-None-Match": etag })).status, 402);

  for (const rusakkan of [() => rmSync(simpanan), () => writeFileSync(simpanan, "{rusak")]) {
    const baru = (await beli((await siapkan(t, { storage: simpanan })).alamat)).header.etag!;
    rusakkan();
    const d = await siapkan(t, { storage: simpanan });
    assert.equal((await minta(d.alamat, { "If-None-Match": baru })).status, 402);
  }
});

test("versi tidak bisa disimpan: 503, tidak dijual", async (t) => {
  const folder = folderSementara(t);
  writeFileSync(join(folder, "bukan-folder"), "");
  const s = await siapkan(t, { storage: join(folder, "bukan-folder", "versi.json") }).catch(() => null);
  if (s) assert.equal((await minta(s.alamat)).status, 503);
});

test("banyak pengecekan bersamaan hanya mengambil data sekali", async (t) => {
  const s = await siapkan(t);
  const semua = await Promise.all(Array.from({ length: 30 }, () => minta(s.alamat)));
  assert.ok(semua.every((j) => j.status === 402));
  assert.equal(s.dunia.ambil, 1);
});

test("kunci yang dilupakan: tanda lamanya mati", async (t) => {
  const s = await siapkan(t);
  const etag = (await beli(s.alamat)).header.etag!;
  s.kurs.forget("a");
  assert.equal((await minta(s.alamat, { "If-None-Match": etag })).status, 402);
});

test("pengaturan yang salah ditolak sejak awal", () => {
  const dasar = { secret: RAHASIA, fetchData: () => 1, changeOn: (d: number) => d, refreshEvery: "1s", staleAfter: "5s" };
  assert.throws(() => payOnChange({ ...dasar, secret: "pendek" }), /secret/);
  assert.throws(() => payOnChange({ ...dasar, refreshEvery: "1 menit" }), /refreshEvery/);
  assert.throws(() => payOnChange({ ...dasar, staleAfter: "500ms" }), /staleAfter/);
  assert.throws(() => payOnChange({ ...dasar, stateless: true, storage: "x.json" }), /stateless/);
});

test("stateless: dua server tanpa simpanan mengenali tanda yang sama", async (t) => {
  const [a, b, lain] = await Promise.all([
    siapkan(t, { stateless: true }), siapkan(t, { stateless: true }),
    siapkan(t, { stateless: true, secret: `${RAHASIA}-lain` }),
  ]);
  const etag = (await beli(a.alamat)).header.etag!;
  assert.equal((await minta(b.alamat, { "If-None-Match": etag })).status, 304);
  assert.equal((await minta(`${b.url}/kurs/b`, { "If-None-Match": etag })).status, 402);
  assert.equal((await minta(lain.alamat, { "If-None-Match": etag })).status, 402);
  b.ubahKurs(16050);
  assert.equal((await minta(b.alamat, { "If-None-Match": etag })).status, 402);
  // Kembali ke nilai lama: pembeli masih memegang data yang benar, jadi gratis.
  b.ubahKurs(16000);
  assert.equal((await minta(b.alamat, { "If-None-Match": etag })).status, 304);
});

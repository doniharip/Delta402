import { Alur } from "./alur.js";
import { tangan } from "./tangan.js";
import { pasangSalin } from "./salin.js";
import { gerak, Tulisan } from "./titik.js";

const $ = (s) => document.querySelector(s);
const el = (tag, teks = "", kelas = "") => Object.assign(document.createElement(tag), { textContent: teks, className: kelas });

tangan($("#dots"));

// ---------- Cara kerja ----------

const ADEGAN = {
  baru: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "The agent asks, carrying the label from its last purchase." },
    { dari: "gerbang", ke: "x402", teks: "≠", buka: true, judul: "Label differs", isi: "The data has changed, so the gate opens and x402 takes over." },
    { dari: "x402", ke: "agen", teks: "402", buka: true, judul: "402", isi: "x402 states the price. No money has moved yet." },
    { dari: "agen", ke: "x402", teks: "PAY", uang: true, buka: true, judul: "Pay", isi: "The agent sends the request again with a signed payment." },
    { dari: "api", ke: "agen", teks: "200", buka: true, judul: "200", isi: "The agent gets the new data, plus a new label for its next check." },
  ],
  tetap: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "The agent asks again, carrying the label it just received." },
    { dari: "gerbang", ke: "gerbang", teks: "=", judul: "Label matches", isi: "The gate compares that label with the current version of the data." },
    { dari: "gerbang", ke: "agen", teks: "304", judul: "304", isi: "Nothing is new. The answer is empty and free, and x402 is never reached." },
  ],
  mati: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "The agent asks as usual." },
    { dari: "gerbang", ke: "gerbang", teks: "!", judul: "Stale data", isi: "The data source has been down too long, so the gate can't confirm the version." },
    { dari: "gerbang", ke: "agen", teks: "503", judul: "503", isi: "The agent is told to try again later. It is not charged for old data." },
  ],
};
const POSISI = { agen: 0, gerbang: 0.36, x402: 0.68, api: 1 };
const alur = new Alur($("#alur"), POSISI, $("#cara .nama-stasiun"));
let dipilih = false;
let adeganAktif = "baru";

$("#adegan").replaceChildren(...Object.entries(ADEGAN).map(([nama, langkah]) => {
  const ol = el("ol");
  ol.dataset.nama = nama;
  ol.append(...langkah.map((l) => {
    const li = el("li");
    li.append(el("b", l.judul), el("span", l.isi));
    return li;
  }));
  return ol;
}));

function putar(nama) {
  adeganAktif = nama;
  let daftar;
  for (const ol of document.querySelectorAll("#adegan ol")) {
    ol.hidden = ol.dataset.nama !== nama;
    if (!ol.hidden) daftar = ol;
  }
  for (const b of document.querySelectorAll("[data-adegan]")) b.setAttribute("aria-pressed", String(b.dataset.adegan === nama));
  alur.mainkan(ADEGAN[nama], {
    lama: 1.3,
    diam: 1.2,
    saatLangkah: (n) => [...daftar.children].forEach((li, i) => {
      if (i === n) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    }),
    // Berganti sendiri sampai pengunjung memilih salah satu keadaan.
    saatSelesai: () => {
      const semua = Object.keys(ADEGAN);
      putar(dipilih ? nama : semua[(semua.indexOf(nama) + 1) % semua.length]);
    },
  });
}

function aturTombolAnimasi() {
  $("#animasi").textContent = gerak.mati ? "Turn on animation" : "Turn off animation";
}
$("#animasi").addEventListener("click", () => gerak.atur(gerak.mati));
gerak.saatBerubah(() => {
  aturTombolAnimasi();
  putar(adeganAktif);
});
aturTombolAnimasi();
$(".pilihan").addEventListener("click", (e) => {
  const b = e.target.closest("[data-adegan]");
  if (!b) return;
  dipilih = true;
  putar(b.dataset.adegan);
});
putar(adeganAktif);

// ---------- Demo langsung ----------

let status = {};
const POSISI_LAJUR = {
  biasa: { agen: 0, x402: 0.5, api: 1 },
  delta: { agen: 0, gerbang: 0.34, x402: 0.67, api: 1 },
};
const papan = Object.fromEntries(Object.entries(POSISI_LAJUR).map(([id, posisi]) => {
  const angka = new Tulisan($(`#${id} .angka`), { cols: 44, tepi: 2 });
  angka.tulis("0.00");
  return [id, { angka, lajur: new Alur($(`#${id} .lajur`), posisi, $(`#${id} .nama-stasiun`)), cek: null, biaya: null, riwayat: [] }];
}));

const golongan = (jenis) => (jenis === "new" ? "bayar" : jenis === "unchanged" ? "gratis" : "gagal");

function langkahKejadian(id, jenis) {
  const pintu = id === "delta" ? "gerbang" : "x402";
  const tanya = { dari: "agen", ke: pintu, teks: "GET" };
  if (jenis === "unchanged") return [tanya, { dari: pintu, ke: "agen", teks: "304" }];
  if (jenis === "unavailable") return [tanya, { dari: pintu, ke: "agen", teks: "503" }];
  const tagih = [{ ...tanya, ke: "x402", buka: true }, { dari: "x402", ke: "agen", teks: "402", buka: true }];
  if (jenis !== "new") return [...tagih, { dari: "agen", ke: "agen", teks: "!" }];
  return [
    ...tagih,
    { dari: "agen", ke: "x402", teks: "PAY", uang: true, buka: true },
    { dari: "api", ke: "agen", teks: "200", buka: true },
  ];
}

function barisCatatan(k) {
  const li = el("li", "", golongan(k.jenis));
  li.append(el("time", new Date(k.jam).toLocaleTimeString("en-GB")), el("span", k.pesan));
  if (status.mode === "testnet" && /^0x[0-9a-f]{64}$/i.test(k.transaksi ?? "")) {
    const tautan = el("a", "view transaction");
    tautan.href = `https://sepolia.basescan.org/tx/${k.transaksi}`;
    tautan.target = "_blank";
    tautan.rel = "noopener";
    li.append(tautan);
  }
  return li;
}

function gambarAgen(id, a) {
  const p = papan[id];
  const isi = $(`#${id} .isi`);
  if (!a) { isi.textContent = "Not started yet."; return; }

  if (a.biaya !== p.biaya) {
    p.angka.tulis(a.biaya, p.biaya !== null && Number(a.biaya) > 0);
    p.biaya = a.biaya;
  }
  const teks = [`${a.biaya} USDC spent. Checks: ${a.cek}, paid: ${a.bayar}, free: ${a.gratis}.`];
  if (Number(a.tertahan) > 0) teks.push(`Charge not confirmed: ${a.tertahan} USDC.`);
  isi.textContent = teks.join(" ");

  if (a.cek === p.cek) return;
  const pertama = p.cek === null && a.cek > 1;
  const jumlahBaru = Math.min(a.cek - (p.cek ?? 0), a.kejadian.length);
  p.cek = a.cek;
  $(`#${id} .catatan`).replaceChildren(...a.kejadian.map(barisCatatan));
  const titik = a.kejadian.map((k, n) => el("i", "", `titik ${golongan(k.jenis)}${!pertama && n < jumlahBaru ? " baru" : ""}`));
  $(`#${id} .riwayat`).replaceChildren(...titik.reverse());
  if (!pertama && jumlahBaru > 0) {
    const langkah = langkahKejadian(id, a.kejadian[0].jenis);
    // Semua langkah harus selesai sebelum cek berikutnya datang.
    const jatah = Math.min(0.7, ((status.jeda ?? 3000) / 1000) * 0.8 / langkah.length);
    p.lajur.mainkan(langkah, { lama: jatah * 0.8, diam: jatah * 0.2 });
  }
}

function gambarSelisih() {
  const { biasa, delta } = status;
  const beda = biasa && delta ? Math.round((Number(biasa.biaya) - Number(delta.biaya)) * 1e6) / 1e6 : 0;
  $("#selisih").textContent = beda > 0
    ? `Delta402 has saved ${beda} USDC on the same report. Checks so far: ${delta.cek}.`
    : "Let it run for a few seconds to see the difference in cost.";
}

const TINGKAT = { medium: 1, high: 2, critical: 3 };
let laporanTampil = null;
let idTampil = new Set();

function gambarLaporan(laporan) {
  const kunci = JSON.stringify(laporan ?? null);
  if (kunci === laporanTampil) return;
  const pertama = laporanTampil === null;
  laporanTampil = kunci;
  const celah = laporan?.vulnerabilities ?? [];
  $("#daftar-laporan").replaceChildren(...(celah.length === 0
    ? [el("li", laporan ? "No matching vulnerabilities. Press “Add a new vulnerability” in the demo section." : "No report yet. Start the demo so the agent buys its first one.", "kosong")]
    : [...celah].reverse().map((c) => {
      const li = el("li", "", !pertama && !idTampil.has(c.id) ? "masuk" : "");
      const tingkat = el("span", c.severity, "tingkat");
      tingkat.style.setProperty("--n", TINGKAT[c.severity] ?? 1);
      li.append(tingkat, el("strong", `${c.library} ${c.your_version}`), el("span", `${c.summary} Fix: ${c.fix}.`), el("small", c.id));
      return li;
    })));
  idTampil = new Set(celah.map((c) => c.id));
}

function gambar() {
  $("#mode").textContent = status.mode === "testnet"
    ? `Testnet mode: test USDC on Base Sepolia. Agent wallet ${status.dompet}. Each agent can spend up to ${status.batasHarga} USDC per purchase and ${status.batasHarian} USDC per day.`
    : "Simulation mode: payment signatures are checked, but no money moves and nothing is sent to a blockchain.";
  $("#jalan").textContent = status.berjalan ? "Stop" : "Start";
  $("#jalan").dataset.aksi = status.berjalan ? "berhenti" : "mulai";
  $("#sumber").textContent = status.sumberRusak ? "Turn on data source" : "Turn off data source";
  if (status.library) $("#library").textContent = Object.keys(status.library).join(", ");
  gambarAgen("biasa", status.biasa);
  gambarAgen("delta", status.delta);
  gambarSelisih();
  gambarLaporan(status.delta?.laporan);
}

// Di hosting tanpa server tetap, keadaan demo dipegang halaman ini dan dikirim di setiap langkah.
const hosted = { sesi: undefined, berjalan: false, antrean: Promise.resolve() };

/** Langkah dijalankan satu per satu, supaya tidak ada dua jawaban yang saling menimpa keadaan. */
function langkahHosted(badan) {
  const janji = hosted.antrean.then(async () => {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...badan, sesi: hosted.sesi }),
    });
    const hasil = await res.json();
    if (!res.ok) return { gagal: hasil.error };
    hosted.sesi = hasil.sesi;
    status = { ...hasil.status, berjalan: hosted.berjalan };
    gambar();
    return hasil;
  });
  hosted.antrean = janji.catch(() => {});
  return janji;
}

async function putaranHosted() {
  while (hosted.berjalan) {
    // Tab yang tidak dilihat tidak perlu memanggil server.
    if (!document.hidden) {
      const hasil = await langkahHosted({ aksi: "cek" }).catch(() => ({ gagal: "Can't reach the server." }));
      if (hasil.gagal) { hosted.berjalan = status.berjalan = false; $("#pesan").textContent = hasil.gagal; gambar(); return; }
    }
    await new Promise((ok) => setTimeout(ok, status.jeda));
  }
}

async function aksiHosted(jalur, badan) {
  if (jalur === "mulai" || jalur === "berhenti") {
    const sudah = hosted.berjalan;
    hosted.berjalan = status.berjalan = jalur === "mulai";
    gambar();
    if (hosted.berjalan && !sudah && !hosted.putaran) hosted.putaran = putaranHosted().finally(() => (hosted.putaran = undefined));
    return {};
  }
  return langkahHosted({ aksi: jalur, ...badan });
}

async function aksiLokal(jalur, badan) {
  const res = await fetch(`/api/${jalur}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Delta402": "1" },
    body: JSON.stringify(badan),
  });
  const hasil = await res.json();
  return res.ok ? hasil : { gagal: hasil.error };
}

async function muat() {
  if (status.hosted) return;
  const pesan = $("#pesan");
  try {
    const res = await fetch("/api/status");
    if (!res.ok) throw new Error();
    status = await res.json();
  } catch {
    pesan.textContent = "Can't reach the server.";
    pesan.dataset.putus = "1";
    return;
  }
  if (pesan.dataset.putus) { pesan.textContent = ""; delete pesan.dataset.putus; }
  gambar();
}

const AKSI = {
  mulai: ["mulai"],
  berhenti: ["berhenti"],
  celah: ["celah-baru"],
  lain: ["celah-baru", { lain: true }],
  sumber: ["sumber"],
};

async function jalankan(aksi, tombol) {
  let [jalur, badan = {}] = AKSI[aksi];
  if (jalur === "sumber") badan = { rusak: !status.sumberRusak };
  tombol.disabled = true;
  try {
    const hasil = await (status.hosted ? aksiHosted : aksiLokal)(jalur, badan);
    $("#pesan").textContent = hasil.gagal ? hasil.gagal
      : hasil.id ? `Added vulnerability ${hasil.id} in ${hasil.library}.` : "";
  } catch {
    $("#pesan").textContent = "Can't reach the server.";
  } finally {
    tombol.disabled = false;
    muat();
  }
}

$("#demo").addEventListener("click", (e) => {
  const tombol = e.target.closest("button[data-aksi]");
  if (tombol) jalankan(tombol.dataset.aksi, tombol);
});
$("#mulai-demo").addEventListener("click", (e) => {
  $("#demo").scrollIntoView();
  if (!status.berjalan) jalankan("mulai", e.currentTarget);
});

// ---------- Pasang dan penutup ----------

pasangSalin();

const tanda = new Tulisan($("#tanda"), { cols: 49, kursor: true });
const kata = ["DELTA402", "DELTA304"];
tanda.tulis(kata[0]);
let giliran = 0;
setInterval(() => { if (!document.hidden && !gerak.mati) tanda.tulis(kata[++giliran % 2]); }, 5000);

muat();
setInterval(muat, 1000);

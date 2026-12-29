import { Alur } from "./alur.js";
import { tangan } from "./tangan.js";
import { gerak, Tulisan } from "./titik.js";

const $ = (s) => document.querySelector(s);
const el = (tag, teks = "", kelas = "") => Object.assign(document.createElement(tag), { textContent: teks, className: kelas });

tangan($("#dots"));

// ---------- Cara kerja ----------

const ADEGAN = {
  tetap: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "Agen bertanya sambil membawa label dari pembelian terakhir." },
    { dari: "gerbang", ke: "gerbang", teks: "=", judul: "Label sama", isi: "Gerbang membandingkan label itu dengan versi data sekarang." },
    { dari: "gerbang", ke: "agen", teks: "304", judul: "304", isi: "Belum ada yang baru. Jawabannya kosong dan gratis, x402 tidak tersentuh." },
  ],
  baru: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "Agen bertanya dengan label yang sama seperti sebelumnya." },
    { dari: "gerbang", ke: "x402", teks: "≠", buka: true, judul: "Label beda", isi: "Datanya sudah berubah, jadi gerbang terbuka dan x402 mengambil alih." },
    { dari: "x402", ke: "agen", teks: "402", buka: true, judul: "402", isi: "x402 menyebutkan harga. Belum ada uang yang berpindah." },
    { dari: "agen", ke: "x402", teks: "BAYAR", uang: true, buka: true, judul: "Bayar", isi: "Agen mengirim ulang permintaan dengan tanda tangan pembayaran." },
    { dari: "api", ke: "agen", teks: "200", buka: true, judul: "200", isi: "Agen menerima data baru beserta label baru untuk cek berikutnya." },
  ],
  mati: [
    { dari: "agen", ke: "gerbang", teks: "GET", judul: "GET", isi: "Agen bertanya seperti biasa." },
    { dari: "gerbang", ke: "gerbang", teks: "!", judul: "Data basi", isi: "Sumber data mati terlalu lama, jadi gerbang tidak bisa memastikan versinya." },
    { dari: "gerbang", ke: "agen", teks: "503", judul: "503", isi: "Agen diminta mencoba lagi nanti. Tidak ada tagihan untuk data lama." },
  ],
};
const POSISI = { agen: 0, gerbang: 0.36, x402: 0.68, api: 1 };
const alur = new Alur($("#alur"), POSISI, $("#cara .nama-stasiun"));
let dipilih = false;
let adeganAktif = "tetap";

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
  $("#animasi").textContent = gerak.mati ? "Nyalakan animasi" : "Matikan animasi";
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

const golongan = (jenis) => (jenis === "dibeli" ? "bayar" : jenis === "tetap" ? "gratis" : "gagal");

function langkahKejadian(id, jenis) {
  const pintu = id === "delta" ? "gerbang" : "x402";
  const tanya = { dari: "agen", ke: pintu, teks: "GET" };
  if (jenis === "tetap") return [tanya, { dari: pintu, ke: "agen", teks: "304" }];
  if (jenis === "belum-pasti") return [tanya, { dari: pintu, ke: "agen", teks: "503" }];
  const tagih = [{ ...tanya, ke: "x402", buka: true }, { dari: "x402", ke: "agen", teks: "402", buka: true }];
  if (jenis !== "dibeli") return [...tagih, { dari: "agen", ke: "agen", teks: "!" }];
  return [
    ...tagih,
    { dari: "agen", ke: "x402", teks: "BAYAR", uang: true, buka: true },
    { dari: "api", ke: "agen", teks: "200", buka: true },
  ];
}

function barisCatatan(k) {
  const li = el("li", "", golongan(k.jenis));
  li.append(el("time", k.jam), el("span", k.pesan));
  if (status.mode === "testnet" && /^0x[0-9a-f]{64}$/i.test(k.transaksi ?? "")) {
    const tautan = el("a", "lihat transaksi");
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
  if (!a) { isi.textContent = "Belum dimulai."; return; }

  if (a.biaya !== p.biaya) {
    p.angka.tulis(a.biaya, p.biaya !== null && Number(a.biaya) > 0);
    p.biaya = a.biaya;
  }
  const teks = [`${a.biaya} USDC terpakai. ${a.cek} kali cek, ${a.bayar} kali bayar, ${a.gratis} kali gratis.`];
  if (Number(a.tertahan) > 0) teks.push(`Belum pasti ditagih: ${a.tertahan} USDC.`);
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
    ? `Setelah ${delta.cek} kali cek, Delta402 lebih hemat ${beda} USDC untuk laporan yang sama.`
    : "Biarkan berjalan beberapa detik untuk melihat selisih biayanya.";
}

const TINGKAT = { sedang: 1, tinggi: 2, kritis: 3 };
let laporanTampil = null;
let idTampil = new Set();

function gambarLaporan(laporan) {
  const kunci = JSON.stringify(laporan ?? null);
  if (kunci === laporanTampil) return;
  const pertama = laporanTampil === null;
  laporanTampil = kunci;
  const celah = laporan?.celah ?? [];
  $("#daftar-laporan").replaceChildren(...(celah.length === 0
    ? [el("li", laporan ? "Tidak ada celah yang cocok. Tekan “Munculkan celah baru” di bagian demo." : "Belum ada laporan. Mulai demo supaya agen membeli laporan pertamanya.", "kosong")]
    : [...celah].reverse().map((c) => {
      const li = el("li", "", !pertama && !idTampil.has(c.id) ? "masuk" : "");
      const tingkat = el("span", c.tingkat, "tingkat");
      tingkat.style.setProperty("--n", TINGKAT[c.tingkat] ?? 1);
      li.append(tingkat, el("strong", `${c.library} ${c.versi_kamu}`), el("span", `${c.ringkasan} Saran: ${c.perbaikan}.`), el("small", c.id));
      return li;
    })));
  idTampil = new Set(celah.map((c) => c.id));
}

function gambar() {
  $("#mode").textContent = status.mode === "testnet"
    ? `Mode testnet: USDC uji coba di Base Sepolia. Dompet agen ${status.dompet}. Batas ${status.batasHarga} USDC per pembelian dan ${status.batasHarian} USDC per hari untuk tiap agen.`
    : "Mode simulasi: tanda tangan pembayaran diperiksa, tetapi tidak ada uang atau transaksi blockchain.";
  $("#jalan").textContent = status.berjalan ? "Berhenti" : "Mulai";
  $("#jalan").dataset.aksi = status.berjalan ? "berhenti" : "mulai";
  $("#sumber").textContent = status.sumberRusak ? "Nyalakan sumber data" : "Matikan sumber data";
  if (status.library) $("#library").textContent = Object.keys(status.library).join(", ");
  gambarAgen("biasa", status.biasa);
  gambarAgen("delta", status.delta);
  gambarSelisih();
  gambarLaporan(status.delta?.laporan);
}

async function muat() {
  const pesan = $("#pesan");
  try {
    const res = await fetch("/api/status");
    if (!res.ok) throw new Error();
    status = await res.json();
  } catch {
    pesan.textContent = "Server tidak bisa dihubungi.";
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
    const res = await fetch(`/api/${jalur}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Delta402": "1" },
      body: JSON.stringify(badan),
    });
    const hasil = await res.json();
    $("#pesan").textContent = !res.ok ? hasil.error
      : hasil.id ? `Celah ${hasil.id} di ${hasil.library} dimunculkan.` : "";
  } catch {
    $("#pesan").textContent = "Server tidak bisa dihubungi.";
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

$("#salin").addEventListener("click", async (e) => {
  const tombol = e.currentTarget;
  try {
    await navigator.clipboard.writeText($(".kode code").textContent);
    tombol.textContent = "Tersalin";
  } catch {
    tombol.textContent = "Tidak bisa menyalin";
  }
  setTimeout(() => (tombol.textContent = "Salin kode"), 1800);
});

const tanda = new Tulisan($("#tanda"), { cols: 49, kursor: true });
const kata = ["DELTA402", "DELTA304"];
tanda.tulis(kata[0]);
let giliran = 0;
setInterval(() => { if (!document.hidden && !gerak.mati) tanda.tulis(kata[++giliran % 2]); }, 5000);

muat();
setInterval(muat, 1000);

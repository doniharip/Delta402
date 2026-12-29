// Alat gambar titik LED yang dipakai semua visual di halaman ini.

export const TINTA = "#0d0d0d";
const PADAM = "#e0e0db";
/** Warna hanya dipakai saat ada uang berpindah. */
const PELANGI = ["#f0a800", "#19b85c", "#1ba4e0", "#7b57f5", "#ec3fb8", "#f58a2c"];

const sistem = matchMedia("(prefers-reduced-motion: reduce)");
const pendengar = new Set();
let pilihan = null;
try { pilihan = localStorage.getItem("animasi"); } catch { /* penyimpanan browser diblokir */ }

/** Animasi mengikuti setelan komputer, kecuali pengunjung memilih sendiri lewat tombol. */
export const gerak = {
  get mati() { return pilihan ? pilihan === "mati" : sistem.matches; },
  atur(nyala) {
    pilihan = nyala ? "nyala" : "mati";
    try { localStorage.setItem("animasi", pilihan); } catch { /* pilihan hanya berlaku sampai halaman ditutup */ }
    kabarkan();
  },
  saatBerubah(f) { pendengar.add(f); },
};
function kabarkan() {
  document.documentElement.dataset.animasi = gerak.mati ? "mati" : "nyala";
  pendengar.forEach((f) => f());
}
sistem.addEventListener("change", kabarkan);
kabarkan();

export const hash = (a, b) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
export const halus = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Lima ukuran titik saja, supaya terlihat seperti papan LED dan bukan gradasi. */
export function jariJari(R, v) {
  if (v >= 0.87) return R;
  if (v >= 0.65) return R * 0.78;
  if (v >= 0.39) return R * 0.52;
  if (v >= 0.13) return R * 0.38;
  return 0;
}

/**
 * Menjalankan `gambar` hanya selama canvas terlihat dan selama `gambar` mengembalikan true.
 * Mengembalikan fungsi untuk meminta gambar ulang.
 */
export function pasang(canvas, gambar, saatUkur) {
  const ctx = canvas.getContext("2d");
  let W = 0, H = 0, terlihat = false, id = 0;
  const bingkai = (now) => {
    id = 0;
    if (!W) return;
    const lanjut = gambar(ctx, now / 1000, W, H);
    if (lanjut && terlihat && !gerak.mati) minta();
  };
  const minta = () => { id ||= requestAnimationFrame(bingkai); };
  const ukur = () => {
    W = canvas.clientWidth;
    if (!W) return;
    saatUkur?.(W);
    H = canvas.clientHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    minta();
  };
  new ResizeObserver(ukur).observe(canvas);
  new IntersectionObserver(([e]) => { terlihat = e.isIntersecting; if (terlihat) minta(); }).observe(canvas);
  gerak.saatBerubah(minta);
  return minta;
}

/** Kumpulan titik berukuran cols x rows. warna 0 = hitam, 1 = warna pelangi menurut kolom. */
export class Bidang {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.nilai = new Float32Array(cols * rows);
    this.warna = new Uint8Array(cols * rows);
  }
  kosongkan() { this.nilai.fill(0); this.warna.fill(0); }
  isi(i, j, v, warna = 0) {
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return;
    const k = j * this.cols + i;
    if (v > this.nilai[k]) { this.nilai[k] = v; this.warna[k] = warna; }
  }
  gambar(ctx, step) {
    const R = step * 0.44;
    const jalur = [new Path2D(), ...PELANGI.map(() => new Path2D())];
    const padam = new Path2D();
    for (let j = 0, k = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++, k++) {
      const r = jariJari(R, this.nilai[k]);
      const p = r ? jalur[this.warna[k] ? 1 + (Math.floor(i / 2) % PELANGI.length) : 0] : padam;
      const q = r || R * 0.38;
      const x = (i + 0.5) * step, y = (j + 0.5) * step;
      p.moveTo(x + q, y);
      p.arc(x, y, q, 0, 7);
    }
    ctx.clearRect(0, 0, this.cols * step + step, this.rows * step + step);
    ctx.fillStyle = PADAM;
    ctx.fill(padam);
    jalur.forEach((p, n) => { ctx.fillStyle = n ? PELANGI[n - 1] : TINTA; ctx.fill(p); });
  }
}

const HURUF = {
  0: "01110 10001 10011 10101 11001 10001 01110", 1: "00100 01100 00100 00100 00100 00100 01110",
  2: "01110 10001 00001 00110 01000 10000 11111", 3: "01110 10001 00001 00110 00001 10001 01110",
  4: "00010 00110 01010 10010 11111 00010 00010", 5: "11111 10000 11110 00001 00001 10001 01110",
  6: "01110 10000 10000 11110 10001 10001 01110", 7: "11111 00001 00010 00100 01000 01000 01000",
  8: "01110 10001 10001 01110 10001 10001 01110", 9: "01110 10001 10001 01111 00001 00001 01110",
  A: "01110 10001 10001 11111 10001 10001 10001", B: "11110 10001 10001 11110 10001 10001 11110",
  D: "11110 10001 10001 10001 10001 10001 11110", E: "11111 10000 10000 11110 10000 10000 11111",
  G: "01110 10001 10000 10111 10001 10001 01110", L: "10000 10000 10000 10000 10000 10000 11111",
  P: "11110 10001 10001 11110 10000 10000 10000", R: "11110 10001 10001 11110 10100 10010 10001", T: "11111 00100 00100 00100 00100 00100 00100",
  Y: "10001 10001 01010 00100 00100 00100 00100", ".": "00 00 00 00 00 11 11", "!": "1 1 1 1 1 0 1",
  "=": "00000 00000 11111 00000 11111 00000 00000", "≠": "00001 00010 11111 00100 11111 01000 10000",
};

/** Mengubah teks menjadi daftar baris berisi 0 dan 1. */
export function polaTeks(teks) {
  const baris = Array.from({ length: 7 }, () => "");
  [...teks].forEach((h, n) => {
    const g = (HURUF[h] ?? "").split(" ");
    if (g.length === 7) for (let j = 0; j < 7; j++) baris[j] += (n ? "0" : "") + g[j];
  });
  return baris;
}

/** Tulisan LED yang berganti dengan cara larut titik demi titik, sama seperti tangan di bagian atas. */
export class Tulisan {
  #canvas; #cols; #rows; #tepi; #minta; #bidang; #step = 1;
  #lama = [""]; #baru = [""]; #teks = null; #mulai = -99; #uang = false; #kursor = null;

  constructor(canvas, { cols, tepi = 1, kursor = false }) {
    this.#canvas = canvas;
    this.#cols = cols;
    this.#tepi = tepi;
    this.#rows = 7 + tepi * 2;
    this.#bidang = new Bidang(cols, this.#rows);
    canvas.style.aspectRatio = `${cols} / ${this.#rows}`;
    this.#minta = pasang(canvas, (ctx, t) => this.#gambar(ctx, t), (W) => { this.#step = W / cols; });
    if (kursor) {
      canvas.addEventListener("pointermove", (e) => {
        this.#kursor = [e.offsetX / this.#step, e.offsetY / this.#step];
        this.#minta();
      });
      canvas.addEventListener("pointerleave", () => { this.#kursor = null; this.#minta(); });
    }
  }

  tulis(teks, uang = false) {
    if (teks === this.#teks) return;
    const pertama = this.#teks === null;
    this.#lama = this.#baru;
    this.#baru = polaTeks(teks);
    this.#teks = teks;
    this.#uang = uang;
    this.#mulai = pertama && !uang ? -99 : performance.now() / 1000;
    this.#minta();
  }

  #gambar(ctx, t) {
    const umur = gerak.mati ? 99 : t - this.#mulai;
    const m = halus(0, 0.7, umur) * 1.01;
    const pudar = halus(1.1, 2.2, umur) * 1.01;
    const b = this.#bidang;
    b.kosongkan();
    for (let j = 0; j < 7; j++) for (let i = 0; i < this.#cols; i++) {
      const seed = 0.55 * hash(i, j) + 0.45 * hash(j * 3.1, 7.7);
      if ((seed < m ? this.#baru : this.#lama)[j]?.[i - this.#tepi] !== "1") continue;
      let v = 1;
      if (m < 1 && Math.abs(seed - m) < 0.12) v = Math.abs(seed - m) / 0.12;
      if (this.#kursor) v *= 0.3 + 0.7 * halus(0.5, 5, Math.hypot(i + 0.5 - this.#kursor[0], j + this.#tepi + 0.5 - this.#kursor[1]));
      b.isi(i, j + this.#tepi, v, this.#uang && seed >= pudar ? 1 : 0);
    }
    b.gambar(ctx, this.#step);
    return umur < 2.3;
  }
}

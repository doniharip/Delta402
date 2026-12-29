// Papan LED yang memperlihatkan permintaan berjalan dari agen sampai API dan kembali lagi.
import { Bidang, halus, hash, pasang, polaTeks, gerak } from "./titik.js";

const IKON = {
  agen: ["....#....", ".#######.", ".#.....#.", ".#.#.#.#.", ".#.....#.", ".#.###.#.", ".#######.", "...#.#...", "..##.##.."],
  x402: ["..#####..", ".#..#..#.", "#..####.#", "#.#.#...#", "#..###..#", "#...#.#.#", "#.####..#", ".#..#..#.", "..#####.."],
  api: ["#########", "#.#.....#", "#########", ".........", "#########", "#.#.....#", "#########", ".........", "#########"],
};
const BARIS = 19, TENGAH = 12;

export class Alur {
  #stasiun; #minta; #bidang = new Bidang(1, 1); #step = 5; #lalu = 0;
  #langkah = []; #n = 0; #t = 0; #opsi = {}; #buka = 0; #kena = {};

  /** stasiun: { nama: posisi 0..1 }. Isi `wadahNama` ditaruh tepat di bawah gambarnya. */
  constructor(canvas, stasiun, wadahNama) {
    this.#stasiun = stasiun;
    this.#minta = pasang(canvas, (ctx, t) => this.#gambar(ctx, t), (W) => {
      this.#step = Math.max(4, Math.min(8, W / 130));
      this.#bidang = new Bidang(Math.floor(W / this.#step), BARIS);
      canvas.style.height = `${BARIS * this.#step}px`;
      Object.keys(stasiun).forEach((n, i) => {
        wadahNama.children[i].style.setProperty("--x", `${(this.#kolom(n) + 0.5) * this.#step}px`);
      });
    });
  }

  #kolom(nama) { return Math.round(this.#stasiun[nama] * (this.#bidang.cols - 11)) + 5; }

  /** langkah: { dari, ke, teks, uang?, buka? }. `ke` boleh sama dengan `dari` untuk berhenti sebentar. */
  mainkan(langkah, { lama, diam, saatLangkah, saatSelesai }) {
    this.#langkah = langkah;
    this.#opsi = { lama, diam, saatLangkah, saatSelesai };
    this.#n = gerak.mati ? langkah.length - 1 : 0;
    this.#t = gerak.mati ? lama : 0;
    saatLangkah?.(this.#n);
    this.#minta();
  }

  #maju(dt) {
    const l = this.#langkah[this.#n];
    if (!l) return;
    const sebelum = this.#t;
    this.#t += dt;
    const { lama, diam, saatLangkah, saatSelesai } = this.#opsi;
    if (sebelum < lama && this.#t >= lama) this.#kena[l.ke] = 0.35;
    if (this.#t < lama + diam) return;
    this.#t = 0;
    this.#n++;
    if (this.#n < this.#langkah.length) saatLangkah?.(this.#n);
    else { this.#langkah = []; saatSelesai?.(); }
  }

  #gambar(ctx, now) {
    const dt = Math.min(0.25, Math.max(0, now - this.#lalu));
    this.#lalu = now;
    if (!gerak.mati) this.#maju(dt);
    const l = this.#langkah[this.#n], b = this.#bidang, tick = Math.floor(now * 14);
    const kolom = (nama) => this.#kolom(nama);
    b.kosongkan();

    const target = l?.buka ? 1 : 0;
    this.#buka = gerak.mati ? target : this.#buka + (target - this.#buka) * Math.min(1, dt * 9);

    const nama = Object.keys(this.#stasiun);
    for (let i = kolom(nama[0]) + 7; i < kolom(nama.at(-1)) - 6; i += 2) b.isi(i, TENGAH, 0.26);

    for (const n of nama) {
      const c = kolom(n);
      const getar = (this.#kena[n] = Math.max(0, (this.#kena[n] ?? 0) - dt)) > 0;
      const aktif = l && (l.dari === n || l.ke === n);
      if (n === "gerbang") {
        for (let j = 7; j < BARIS; j++) {
          if (Math.abs(j - TENGAH) < this.#buka * 3.2) continue;
          const g = getar && hash(j, tick) > 0.6 ? 1 : 0;
          for (let i = -1; i <= 1; i++) b.isi(c + i + g, j, i === 0 || aktif ? 1 : 0.52);
        }
        continue;
      }
      IKON[n].forEach((baris, j) => {
        const g = getar && hash(j, tick) > 0.6 ? (hash(tick, j) > 0.5 ? 1 : -1) : 0;
        for (let i = 0; i < 9; i++) if (baris[i] === "#") b.isi(c - 4 + i + g, TENGAH - 4 + j, aktif ? 1 : 0.7);
      });
    }

    if (l) {
      const tujuan = kolom(l.ke), asal = kolom(l.dari), arah = Math.sign(tujuan - asal);
      const p = halus(0, this.#opsi.lama, this.#t);
      const x = arah ? asal + arah * 7 + (tujuan - asal - arah * 14) * p : asal;
      if (arah) {
        for (let j = -2; j <= 2; j++) for (let i = -12; i <= 2; i++) {
          const kol = Math.round(x + i * arah), d = Math.hypot(kol - x, j);
          let v = 1.35 - d / 2.1;
          // Ekor yang rontok titik demi titik di belakang paket.
          if (i < -1 && Math.abs(j) < 2 && hash(kol + tick, j) > 0.45) v = Math.max(v, (1 + i / 13) * 0.75 * (1 - halus(0.8, 1, p)));
          b.isi(kol, TENGAH + j, v, l.uang ? 1 : 0);
        }
      }
      const pola = polaTeks(l.teks ?? ""), lebar = pola[0].length;
      const kiri = Math.max(0, Math.min(b.cols - lebar, Math.round(x - lebar / 2)));
      const muncul = gerak.mati ? 1 : halus(0, 0.25, this.#t / this.#opsi.lama) * 1.01;
      pola.forEach((baris, j) => {
        for (let i = 0; i < lebar; i++) if (baris[i] === "1" && hash(i, j) < muncul) b.isi(kiri + i, j, 1, l.uang ? 1 : 0);
      });
    }
    b.gambar(ctx, this.#step);
    return Boolean(l) || this.#buka > 0.01 || nama.some((n) => this.#kena[n] > 0);
  }
}

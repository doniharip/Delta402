import { pasangSalin } from "./salin.js";
import { Tulisan } from "./titik.js";

pasangSalin();
new Tulisan(document.querySelector("#tanda"), { cols: 49, kursor: true }).tulis("DELTA402");

// Menandai bagian yang sedang dibaca di daftar isi.
const tautan = [...document.querySelectorAll(".daftar-isi a")];
const bagian = tautan.map((a) => document.querySelector(a.hash));
function tandai() {
  const n = Math.max(0, bagian.findLastIndex((b) => b.getBoundingClientRect().top < innerHeight * 0.3));
  tautan.forEach((a, i) => (i === n ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
}
addEventListener("scroll", tandai, { passive: true });
tandai();

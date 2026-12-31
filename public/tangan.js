// Dua tangan yang saling meraih, digambar sebagai titik LED di atas canvas.
import { hash, halus, jariJari, pasang, TINTA } from "./titik.js";

const GAMBAR = "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261030_025250_100df7b8-31fd-4614-aa4a-c1b7d5b6b273.png&w=1600&q=85";
const POTONGAN = { LA: [0, .06, .47, .4], RA: [.53, .06, .47, .4], LB: [0, .55, .47, .4], RB: [.53, .55, .47, .4] };
const RASIO = (.4 * 1520) / (.47 * 2688);
const LOOP = 20;

const kanvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

function potong(gambar) {
  const hasil = {};
  for (const [nama, [x, y, w, h]] of Object.entries(POTONGAN)) {
    const k = kanvas(420, Math.round(420 * RASIO));
    const c = k.getContext("2d");
    c.imageSmoothingQuality = "high";
    c.drawImage(gambar, x * gambar.width, y * gambar.height, w * gambar.width, h * gambar.height, 0, 0, k.width, k.height);
    hasil[nama] = k;
  }
  return hasil;
}

/** Kalau gambar tangan tidak bisa dimuat (misalnya offline), pakai kode HTTP sebagai gantinya. */
function cadangan() {
  const tulis = (teks) => {
    const k = kanvas(420, Math.round(420 * RASIO));
    const c = k.getContext("2d");
    c.fillStyle = "#fff";
    c.fillRect(0, 0, k.width, k.height);
    c.fillStyle = "#444";
    c.font = "600 170px Inter, system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(teks, k.width / 2, k.height / 2);
    return k;
  };
  return { LA: tulis("402"), RA: tulis("304"), LB: tulis("200"), RB: tulis("200") };
}

export function tangan(canvas) {
  let ubin, cols = 0, rows = 0, step = 7, rowStep = 14, seed, fA, fB;

  const ukur = (W) => {
    const H = canvas.clientHeight;
    // Di HP titiknya lebih rapat, supaya bentuk jari tetap terbaca.
    step = Math.max(Math.min(5, W / 100), W / 205);
    rowStep = step * 2.05;
    cols = Math.ceil(W / step);
    rows = Math.ceil(H / rowStep);
    fA = kanvas(cols, rows).getContext("2d", { willReadFrequently: true });
    fB = kanvas(cols, rows).getContext("2d", { willReadFrequently: true });
    seed = new Float32Array(cols * rows);
    for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k++) {
      seed[k] = .55 * hash(i, j) + .45 * hash(j * 3.1, 7.7);
    }
  };

  function isiBidang(f, kiri, kanan, t, W, H) {
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = "source-over";
    f.fillStyle = "#fff";
    f.fillRect(0, 0, cols, rows);
    const tegak = H > W, a = (2 * Math.PI * t) / LOOP;
    const hw = W * (tegak ? .66 : .53), hh = hw * RASIO, cy = H * (tegak ? .66 : .54);
    // Kelebihan lebar digeser keluar layar, supaya ujung jari berhenti tepat sebelum tengah.
    const keluar = hw - W * .485;
    // Latar gambarnya putih. Tanpa ini, tangan yang digambar belakangan menutupi tangan pertama.
    f.globalCompositeOperation = "multiply";
    for (const [gambar, sisiKiri] of [[kiri, true], [kanan, false]]) {
      const ph = sisiKiri ? 0 : Math.PI;
      const raih = (.035 * Math.sin(a + ph) + .012 * Math.sin(2 * a + 1.3 + ph)) * W;
      const skala = 1 + .07 * Math.sin(a + .9 + ph);
      const putar = (sisiKiri ? 1 : -1) * .045 * Math.sin(a + 2.1 + ph);
      const x = sisiKiri ? raih - keluar : W - hw + keluar - raih;
      const poros = sisiKiri ? 0 : W;
      f.setTransform(cols / W, 0, 0, rows / H, 0, 0);
      f.translate(poros, cy);
      f.rotate(putar);
      f.scale(skala, skala);
      f.translate(-poros, -cy);
      f.drawImage(gambar, x, cy - hh / 2, hw, hh);
    }
    return f.getImageData(0, 0, cols, rows).data;
  }

  const campur = (t, on, off, d) => halus(on, on + d, t) * (1 - halus(off, off + d, t));

  function render(ctx, waktu, W, H) {
    if (!ubin) return false;
    const t = ((waktu % LOOP) + LOOP) % LOOP;
    const dA = isiBidang(fA, ubin.LA, ubin.RA, t, W, H);
    const dB = isiBidang(fB, ubin.LB, ubin.RB, t, W, H);
    const mL = campur(t, 6.2, 14.6, 1.6), mR = campur(t, 2.4, 10.4, 1.6);
    const tick = Math.floor(t * 7), R = step * .46, tegak = H > W;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    for (let j = 0; j < rows; j++) {
      const geser = hash(j, tick) > .965 ? Math.round((hash(tick, j) - .5) * 8) : 0;
      const ey = (((j + .5) * rowStep) / H - (tegak ? .33 : .385)) / .085;
      for (let i = 0; i < cols; i++) {
        const cx = Math.abs((i + .5) / cols - .5);
        if (cx < .035) continue;
        const k = j * cols + i, s = seed[k], m = i < cols / 2 ? mL : mR;
        const contoh = j * cols + Math.min(cols - 1, Math.max(0, i - geser));
        const lum = (s < m ? dB : dA)[contoh * 4] / 255;
        let v = Math.min(1, Math.max(0, (1 - lum - .16) / .42));
        if (!v) continue;
        const depan = Math.abs(s - m);
        if (m > .001 && m < .999 && depan < .12) {
          v *= depan / .12;
          if (hash(i + tick, j) <= .4) v *= .3;
        }
        v *= .86 + .14 * Math.sin(t * 3.2 + s * 40);
        v *= halus(.035, .11, cx) * halus(.85, 1.25, Math.hypot(cx / (tegak ? .44 : .2), ey));
        const r = jariJari(R, v);
        if (!r) continue;
        const x = (i + .5) * step, y = (j + .5) * rowStep;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 7);
      }
    }
    ctx.fill();
    return true;
  }

  let awal;
  const minta = pasang(canvas, (ctx, now, W, H) => {
    awal ??= now;
    return render(ctx, now - awal, W, H);
  }, ukur);
  window.__render = (t) => render(canvas.getContext("2d"), t, canvas.clientWidth, canvas.clientHeight);

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => { ubin = potong(img); minta(); };
  img.onerror = () => { ubin = cadangan(); minta(); };
  img.src = GAMBAR;
}

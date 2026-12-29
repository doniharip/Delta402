# Delta402

Middleware Express untuk API berbayar [x402](https://docs.x402.org). **Cek sepuasnya. Bayar hanya kalau ada yang baru.**

API x402 biasa menagih setiap kali dipanggil, walaupun datanya sama. Delta402 dipasang di depannya:

- **Data belum berubah:** `304`, gratis.
- **Data sudah berubah:** `402`, bayar, lalu terima data baru.

## Mencoba

Butuh Node.js 22.18 atau lebih baru.

```sh
npm install
npm run demo
```

Buka http://127.0.0.1:4022, lalu tekan **Start demo**. Kalau halamannya diam, tekan **Turn on animation**: bawaannya mengikuti setelan animasi komputer. Bawaannya mode simulasi: tanda tangan pembayaran diperiksa, tetapi tidak ada uang atau transaksi blockchain. Data celah keamanannya tiruan.

## Memasang di API sendiri

```ts
import { bayarKalauBaru } from "./src/middleware/index.ts";

const harga = bayarKalauBaru({
  rahasia: process.env.RAHASIA_TANDA!,      // minimal 32 karakter acak
  kunci: (req) => String(req.params.id),    // versi dihitung per produk
  ambilData: (id) => ambilHargaProduk(id),
  hitungDari: (d) => d.harga,               // hanya ini yang menentukan "baru"
  tiap: "10m",
  basiSetelah: "30m",
  simpanan: "data/versi.json",
});

app.get("/harga/:id", harga.gerbang);       // 1. jawab 304 kalau belum berubah
app.use(paymentMiddleware(rute, server));   // 2. x402 biasa
app.get("/harga/:id", harga.kirim);         // 3. kirim data dan label baru
```

- **Urutannya wajib seperti itu.** Tanpa langkah 2, data terkirim gratis.
- Jawab `404` untuk kunci yang tidak ada **sebelum** `gerbang`, supaya tidak ada yang membayar untuk itu.
- `tiap` adalah jarak minimal antar pengambilan data. Kalau data terakhir lebih tua dari `basiSetelah`, jawabannya `503` dan tidak ditagih.
- Hanya untuk satu proses server. Beberapa server sekaligus belum didukung.

## Agen dari terminal

Nyalakan `npm run demo` atau `npm run penjual`, lalu:

```sh
npm run agen -- --lock path/ke/package-lock.json --tiap 1h
```

Tambahkan `--sekali` untuk mengecek satu kali saja.

Agen menolak membayar lebih dari `BATAS_HARGA` per pembelian (bawaan 0,01 USDC) dan `BATAS_HARIAN` per hari. Naikkan `BATAS_HARGA` di `.env` kalau harga penjualnya memang lebih tinggi.

## Mode testnet

Memakai USDC uji coba di Base Sepolia.

1. Salin `.env.example` menjadi `.env`, isi `MODE=testnet` dan `DOMPET_PENJUAL`.
2. Jalankan `npm run dompet` untuk membuat dompet agen. Jangan pakai dompet pribadi.
3. Isi alamat yang ditampilkan dengan USDC Base Sepolia dari https://faucet.circle.com.
4. Jalankan `npm run demo`.

Pembayaran asli di testnet belum pernah diuji sampai berhasil.

## Pengembangan

```sh
npm test       # semua uji
npm run cek    # pengecekan tipe
```

| Folder | Isi |
|---|---|
| `src/middleware` | Produk utama |
| `src/penjual` | API contoh dan facilitator simulasi |
| `src/agen` | Agen pembeli contoh |
| `src/dasbor`, `public` | Dashboard pembanding |

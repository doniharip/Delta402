# PRD: Delta402 (bayar kalau baru)

| | |
|---|---|
| Status | Tahap 1 dan 2 berjalan dalam mode simulasi. Tahap 0 (pembayaran asli di testnet) belum selesai |
| Versi | 0.3 |
| Tanggal | 29 Desember 2026 |
| Prioritas | 1. Middleware, 2. API dan agen contoh, 3. Dashboard pembanding |
| Lingkungan | Base Sepolia, USDC testnet, tanpa uang asli |

**Perubahan dari versi 0.2** (menyesuaikan dengan kode)
- Data diambil saat ada yang mengecek, paling sering sekali per `tiap`, bukan dengan jadwal tetap. Daftar yang tidak dipantau tidak membebani server.
- Kode acak di dalam tanda dibuat per kunci, bukan satu untuk seluruh file (A4).
- Tanda tangan pembayaran yang hasilnya tidak pasti tetap dihitung ke batas belanja agen.

**Perubahan dari versi 0.1**
- Contoh utama diganti dari kurs ke **pemantauan celah keamanan library**. Produknya tetap middleware.
- Versi data dihitung **per sumber daya** (misalnya per daftar library), bukan satu untuk semua orang.
- Rancangan lama masih bisa menagih jawaban kosong. Diperbaiki lewat aturan A7 dan A8.
- Ambang perubahan dirancang ulang, karena rancangan lama membocorkan data (bagian 8).
- Klaim soal struk, penghematan, dan besarnya masalah dibuat lebih jujur.

## 1. Ringkasan

API yang dijual lewat x402 menagih **setiap kali dipanggil**, walaupun isinya sama seperti tadi. Akibatnya, memantau data yang jarang berubah menjadi boros: agen membayar ratusan kali untuk jawaban yang sama.

Projek ini adalah **middleware Express** yang dipasang penjual API di depan x402:

- **Data belum berubah** → `304 Not Modified`, gratis.
- **Data sudah berubah** → `402 Payment Required`, bayar, lalu terima data baru.

> **Cek sepuasnya. Bayar hanya kalau ada yang baru.**

Middleware tidak perlu tahu apa isi datanya. Pemantauan celah keamanan hanyalah **contoh pemakaian** untuk demo.

**Tujuan**
- Pembeli tidak ditagih kalau versi datanya belum berubah sejak pembelian terakhir.
- Penjual cukup menambah beberapa baris kode, tanpa smart contract.
- Isi data baru tidak bisa diintip tanpa membayar, selain fakta bahwa "ada perubahan".
- Tidak ada pembayaran yang dibalas dengan isi kosong.

**Di luar cakupan versi ini**
- Mainnet dan uang asli
- Marketplace atau daftar API. Penjual berjualan di server mereka sendiri
- Menyaingi alat keamanan seperti Dependabot
- Smart contract, escrow, refund otomatis, jaminan yang bisa dipotong
- Pemberitahuan dorong (webhook, WebSocket)
- Framework selain Express

## 2. Peran

| Peran | Tugas | Di demo |
|---|---|---|
| **Pembuat middleware (kita)** | Membuat alatnya | Kita |
| Penjual API | Memasang middleware, menentukan harga dan kolom yang dihitung, menerima USDC | API celah keamanan buatan kita |
| Pembeli (agen) | Mengecek berkala, membayar kalau ada yang baru | Agen contoh buatan kita |
| Penyedia data asli | Sumber data milik penjual | Data tiruan |
| Facilitator | Memeriksa tanda tangan dan mengirim pembayaran ke chain | Layanan yang sudah ada |

Uang langsung dari pembeli ke penjual, tidak lewat kita.

## 3. Cocok untuk apa

Middleware ini berguna kalau data **dicek berulang, jarang berubah, dan waktu berubahnya tidak bisa ditebak**. Tabel ini adalah penilaian kami, bukan hasil pengukuran.

| Jenis API | Cocok? |
|---|---|
| Celah keamanan library | Sangat cocok, menjadi contoh utama |
| Regulasi dan daftar sanksi | Sangat cocok |
| Harga dan stok produk | Sangat cocok |
| Lowongan, tender, status pengiriman | Cocok |
| Kurs dan harga kripto | Hanya dengan ambang (bagian 8), karena bisa berubah hampir di setiap pengecekan |
| Inferensi AI, terjemahan, analisis teks | Tidak, karena input-nya hampir selalu berbeda |
| Pencarian sekali pakai | Tidak, karena tidak ada versi sebelumnya |
| Sinyal trading | Tidak, karena kabar "ada perubahan" saja sudah berharga |
| Data dengan jadwal tetap | Tidak perlu, cukup dipanggil sekali setelah jadwalnya |

## 4. Alur

Contoh: agen memantau celah keamanan untuk library yang dipakai sebuah projek.

```
Agen                                Server penjual (middleware + x402)
 |-- POST /register {lodash:4.17.20} ->|
 |<-- { id: "abc123" }, GRATIS -------|
 |
 |-- GET /watch/abc123 -------------->| belum punya tanda
 |<-- 402, harga 0,01 USDC -----------|
 |-- GET + tanda tangan bayar ------->| cek, siapkan laporan, tagih
 |<-- 200, laporan awal, ETag "T1" ---|
 |
 |-- GET, If-None-Match "T1" -------->| masih sama
 |<-- 304, kosong, GRATIS ------------|
 |
 |      (muncul celah baru di lodash)
 |-- GET, If-None-Match "T1" -------->| sudah beda
 |<-- 402 ----------------------------|
 |-- GET + tanda tangan bayar ------->|
 |<-- 200, laporan baru, ETag "T2" ---|
```

- `ETag` dan `If-None-Match` adalah header HTTP standar. Di dokumen ini, isinya disebut **tanda**.
- Celah di library yang tidak ada di daftar tetap dijawab `304`.
- Pembelian pertama selalu dibayar, walaupun laporannya "tidak ada celah".
- Kalau beberapa celah muncul di antara dua pengecekan, pembeli membayar sekali dan menerima laporan lengkap terbaru.

### Contoh biaya

Mengecek tiap jam selama 30 hari, 5 perubahan (angka perumpamaan), harga 0,01 USDC:

| Cara | Jumlah bayar | Biaya |
|---|---|---|
| x402 biasa | 720 | 7,20 USDC |
| Bayar kalau baru | 6 (1 awal + 5 perubahan) | 0,06 USDC |

Penghematan bergantung pada seberapa jarang datanya berubah. Kalau data berubah di setiap pengecekan, tidak ada penghematan.

## 5. Yang sudah diuji

Semua uji dilakukan di komputer lokal dengan Express 5.3.0. **Belum pernah ada pembayaran sungguhan di testnet.**

**Uji otomatis** (`npm test`) memakai `@x402/express` 2.35.0 asli dan facilitator simulasi yang memeriksa tanda tangan. Seluruh daftar wajib tahap 1 di bagian 14 sudah tercakup dan lulus.

**Facilitator asli** (`x402.org`) sudah dihubungi dengan dompet kosong. Pembayarannya ditolak dengan alasan saldo tidak cukup, jadi yang belum terbukti adalah penagihan dengan saldo sungguhan.

Uji 1 dan 2 di bawah dilakukan sebelum kodenya ditulis.

**Uji 1**, dengan `@x402/express` 2.35.0 dan facilitator tiruan yang selalu setuju:

| Keadaan | Jawaban | Ditagih? |
|---|---|---|
| Middleware kita, data sama | 304 | Tidak |
| Middleware kita, data berubah | 200 | Ya |
| Middleware kita, sumber data gagal | 503 | Tidak |
| **x402 biasa, agen mengirim `If-None-Match`, data sama** | **304, isi kosong** | **Ya** |

**Uji 2**, dengan tiruan sederhana x402 yang menagih semua status di bawah 400:

| Keadaan | Jawaban | Ditagih? |
|---|---|---|
| x402 biasa, HTTP mentah, tanda sama | 304, isi kosong | Ya |
| x402 biasa, `fetch` bawaan Node 26, tanda sama | 200, ada isi | Ya |
| Rancangan 0.1, tanda `*`, daftar tanda, atau `W/"T2"` | **304, isi kosong** | **Ya** |
| Sama, tetapi `If-None-Match` dihapus setelah gerbang | 200, ada isi | Ya |

**Kesimpulan**
1. Pengecekan harus terjadi **sebelum** middleware x402. Express otomatis menjawab `304` kalau tandanya cocok, sedangkan x402 menagih semua jawaban di bawah 400. Perilaku ini juga disebut di [x402-foundation/x402#3465](https://github.com/x402-foundation/x402/issues/3465).
2. Gerbang saja belum cukup. `If-None-Match` harus dihapus setelah gerbang (A8).
3. Bug tagihan `304` nyata, tetapi **tidak mengenai semua agen**. `fetch` bawaan Node tidak terkena di uji ini. `@x402/fetch` belum diuji. Jangan mengklaim semua agen terkena.

## 6. Produk

### 6.1 Middleware (inti)

Contoh pemakaian. Nama fungsi dan opsinya berbahasa Inggris karena ini SDK untuk umum.

```js
import { payOnChange } from "delta402/server";

const celah = payOnChange({
  secret: process.env.LABEL_SECRET,
  key: (req) => req.params.id,              // versi dihitung terpisah per kunci
  fetchData: laporanUntukDaftar,            // (kunci) => data, paling sering sekali per `refreshEvery`
  refreshEvery: "10m",
  staleAfter: "30m",
  changeOn: (d) => d.vulnerabilities.map((c) => [c.id, c.severity, c.fix]).sort(),
});

app.get("/watch/:id", celah.gate);          // 1. jawab 304 kalau belum berubah
app.use(paymentMiddleware(rute, serverX402)); // 2. x402 biasa
app.get("/watch/:id", celah.send);          // 3. kirim data dan tanda baru
```

Untuk data yang sama bagi semua orang, `key` tidak perlu diisi. Penjual lain cukup mengganti `fetchData`, misalnya `ambilHargaProduk` atau `ambilStokBarang`.

Di hosting seperti Vercel, `stateless: true` menghitung tanda langsung dari isi data, jadi tidak ada yang disimpan. Bedanya dengan aturan versi: kalau data kembali ke nilai lama, pembeli yang masih memegang nilai itu mendapat `304`. Datanya memang benar, jadi tidak ditagih.

### 6.2 API contoh: celah keamanan

| Endpoint | Bayar? | Kegunaan |
|---|---|---|
| `POST /register` | Gratis | Menyimpan daftar library dan versinya, mengembalikan ID acak |
| `GET /watch/:id` | Lewat middleware | Laporan celah yang mengenai daftar itu |

Contoh isi laporan (data tiruan):

```json
{
  "vulnerabilities": [
    {
      "id": "DEMO-0001",
      "library": "lodash",
      "your_version": "4.17.20",
      "severity": "high",
      "fix": "upgrade to 4.17.21"
    }
  ]
}
```

- Data demo tiruan, dengan tombol **"munculkan celah baru"** yang hanya aktif di mode demo.
- Satu pengambilan data dipakai untuk semua daftar, lalu dicocokkan di server.
- Daftar tidak bisa diubah. Kalau library pengguna berubah, agen mendaftar lagi dan membayar laporan awal yang baru.

### 6.3 Agen contoh

Skrip Node.js biasa, **tanpa AI**:

```
baca package-lock.json, daftarkan ke server
ulangi berkala:
    kirim tanda terakhir
    304 → tidak ada yang baru
    402 → batas belanja cukup? bayar, simpan tanda baru, beri tahu pengguna
    503 → beri peringatan bahwa data belum tentu terbaru
```

- Memakai dompet khusus testnet dengan saldo kecil.
- Punya batas harga per pembelian (bawaan 0,01 USDC) dan batas belanja harian (0,10 USDC di testnet). Keduanya diperiksa sebelum tanda tangan dibuat.
- Tidak pernah menampilkan "aman" saat mendapat `503`.

AI, misalnya untuk membuat pull request perbaikan, hanya dikerjakan setelah tahap 2 selesai.

### 6.4 Dashboard

Dua agen berdampingan, yang satu memakai x402 biasa dan yang satu memakai middleware ini. Keduanya mengecek data yang sama, dengan penghitung biaya yang berjalan.

## 7. Aturan yang tidak boleh dilanggar

**Perubahan data**

| Kode | Aturan |
|---|---|
| A1 | "Baru" ditentukan hanya dari kolom yang dipilih penjual (`changeOn`). Jam pengambilan dan ID request tidak ikut dihitung. |
| A2 | Setiap kunci punya nomor versi sendiri, yang naik satu setiap kali kolom itu berubah. Nomor versi dan sidik datanya disimpan, supaya perubahan saat server mati tetap terdeteksi. |
| A3 | Urutan kolom objek dirapikan sebelum dihitung, supaya `{a,b}` dan `{b,a}` dianggap sama. Urutan isi larik dirapikan penjual di `changeOn`. |

**Tanda (ETag)**

| Kode | Aturan |
|---|---|
| A4 | Tanda dibuat dengan HMAC memakai rahasia server, dari **kunci, nomor versi, dan kode acak milik kunci itu**. Bukan hash polos dari data (T1). Kode acak dibuat ulang kalau catatan versinya hilang, supaya nomor versi lama tidak terpakai lagi. |
| A5 | Jawaban `402` tidak memuat tanda versi baru maupun petunjuk isi data baru. |
| A6 | Hanya satu tanda diterima per request. Daftar tanda, `*`, tanda palsu, dan tanda milik kunci lain dianggap tidak punya tanda, sehingga dijawab `402`. |
| A7 | `W/"T1"` dianggap sama dengan `"T1"`, karena sebagian proxy mengubah tanda ke bentuk itu. |
| A8 | Setelah request lolos dari gerbang, header `If-None-Match` **dihapus**, supaya Express tidak mengubah jawaban berbayar menjadi `304` kosong. |
| A9 | Jawaban `304` tetap menyertakan `ETag`, sesuai standar HTTP. |

**Pembayaran**

| Kode | Aturan |
|---|---|
| A10 | Jawaban `304` tidak pernah ditagih. |
| A11 | Kalau sumber data gagal dan tidak ada data yang masih segar, jawab `503` dan jangan menagih. |
| A12 | Kalau data terakhir lebih tua dari `staleAfter`, jawab `503`, **bukan** `304`. Di contoh celah keamanan, `304` yang salah membuat pengguna merasa aman padahal belum tentu. |
| A13 | Gerbang dan pengirim memakai salinan data yang sama dalam satu request. |
| A14 | Semua jawaban memakai `Cache-Control: private, no-store`, supaya data berbayar tidak disimpan dan dibagikan oleh perantara. |

**API celah keamanan**

| Kode | Aturan |
|---|---|
| A15 | ID daftar dibuat acak dan sulit ditebak. Isi daftar tidak pernah ditampilkan di endpoint lain atau dicatat di log, karena bisa menunjukkan titik lemah pengguna. |
| A16 | Jumlah daftar per IP dan jumlah library per daftar dibatasi. Daftar yang lama tidak dipakai dihapus. |

## 8. Fitur tambahan: ambang bertingkat

Hanya untuk data angka seperti kurs. **Tidak dibutuhkan oleh contoh utama**, jadi dikerjakan di tahap 3.

Penjual menyediakan beberapa tingkat, lalu pembeli memilih salah satu:

```
GET /kurs?ambang=0.5     → tingkat yang tersedia: 0,1 / 0,5 / 1 persen
```

- Setiap tingkat punya **salinan data dan nomor versi sendiri**. Tingkat 0,5% baru naik versi kalau kurs bergeser minimal 0,5% dari salinan terakhir tingkat itu.
- Pembeli menerima nilai dari salinan tingkat tersebut, jadi bisa sedikit tertinggal dari kurs terbaru. Ini harus ditulis di dokumentasi.
- Tingkat ikut dihitung di dalam tanda. Nilai di luar pilihan dijawab `400`.

**Kenapa bukan ambang bebas seperti di versi 0.1?** Di sana, tanda lama tetap berlaku selama kurs masih dekat dengan nilai belinya. Pembeli bisa mengumpulkan banyak tanda lama, mengecek semuanya gratis, lalu menyempitkan tebakan kurs terbaru. Dengan tingkat, semua tanda lama mati begitu versinya naik.

## 9. Tantangan

### Teknis

| Kode | Tantangan | Rencana |
|---|---|---|
| T1 | **Data bisa ditebak dari hash.** Untuk data dengan sedikit kemungkinan, orang bisa menghitung hash semua nilai, lalu mencobanya sampai mendapat `304`. | HMAC dengan rahasia server (A4), tidak membocorkan tanda baru (A5) |
| T2 | **Tanda lama dikumpulkan.** Untuk data seperti "buka" atau "tutup", pembeli bisa membeli dua kali, lalu mengecek gratis selamanya. | Nomor versi ikut di dalam tanda. Akibatnya, data yang berubah lalu kembali ke nilai lama tetap dihitung sebagai perubahan |
| T3 | **"Ada perubahan" terlihat gratis.** Di contoh celah keamanan, pengguna bisa lalu mencari celahnya sendiri di sumber publik. | Tidak bisa dihilangkan, karena itu inti produknya. Yang dijual adalah penyaringan sesuai daftar library dan saran perbaikannya |
| T4 | **Pengecekan gratis bisa dibanjiri.** | Batas jumlah request per IP. Pengecekan hanya membandingkan tanda di memori |
| T5 | **Penjual curang membuat perubahan palsu**, misalnya mengubah data sedikit supaya bisa menagih lagi. | **Belum bisa dicegah.** Agen dilindungi batas belanja. Penjual mengumumkan kolom yang dihitung. Struk hanya membantu di kasus tertentu (bagian 12) |
| T6 | **Penjual diam saat data berubah**, atau sumbernya memang salah. | A12 untuk data basi. Selebihnya pembeli tetap harus percaya pada penjual |
| T7 | **Sudah bayar tapi jawabannya hilang** karena koneksi putus. | Pelajari ekstensi resmi [Payment-Identifier](https://docs.x402.org/extensions/payment-identifier.md) |
| T8 | **Banyak daftar library memperberat server.** | Satu pengambilan data untuk semua daftar (6.2), ditambah batas di A16 |

### Bisnis

| Kode | Tantangan | Jawaban saat ini |
|---|---|---|
| B1 | **Kenapa penjual mau, kalau pendapatannya turun?** Di contoh tadi, dari 7,20 menjadi 0,06 USDC per agen. Ini pertanyaan paling berat. | Harga per perubahan bisa dinaikkan. Dengan 0,50 USDC, pendapatannya 3 USDC dan pembeli tetap hemat sekitar 58%. Harapannya, pemantauan yang tadinya terlalu mahal jadi masuk akal. **Ini dugaan, belum ada buktinya** |
| B2 | **Apakah masalah ini sering terjadi?** | **Belum terbukti**, lihat bagian 10 |
| B3 | **Kenapa tidak webhook saja?** | Webhook butuh agen dengan alamat publik yang selalu menyala, serta langganan yang dikelola penjual. Di sini agen boleh mati dan hidup lagi. Untuk data yang harus sampai seketika, webhook tetap lebih baik |
| B4 | **"Ini cuma ETag, terlalu kecil untuk satu projek."** | Tonjolkan bug tagihan `304`, serangan tebak hash, dan pengumpulan tanda lama. Memasang ETag di x402 dengan benar ternyata tidak sederhana |
| B5 | **"Kan sudah ada Dependabot yang gratis?"** | Celah keamanan hanya contoh. Sebutkan middleware lebih dulu saat pitch |
| B6 | **Data milik orang lain dijual ulang.** | Demo memakai data tiruan. Untuk data asli seperti OSV atau NVD, periksa dulu syarat pemakaiannya |

## 10. Bukti kebutuhan

Hasil pencarian 28 Desember 2026. Tidak ditemukan sumber yang mengukur berapa banyak pembayaran x402 yang keluar untuk data yang sama.

| Temuan | Artinya |
|---|---|
| TRM Labs memperkirakan pembayaran yang benar-benar dari agen [sekitar 5.000–11.000 USD per bulan](https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain) | Pasarnya masih sangat kecil |
| Di satu platform dengan 74 endpoint, pendapatan terbesar datang dari [mengubah teks menjadi data terstruktur](https://dev.to/karim_gueye_48291b6fc720c/what-ai-agents-actually-pay-for-data-from-74-pay-per-call-endpoints-23m1) | Data mentah belum laku. Sampel kecil, dari penjualnya sendiri |
| Di satu marketplace, sebuah data feed [dicek 124 kali dan dibeli sekali](https://dev.to/nathanielc85523/why-ai-agents-pay-for-skills-but-not-data-feeds-368-probe-analysis-m2d) | Data feed belum laku. Sampel kecil, angkanya tidak sepenuhnya konsisten |

**Klaim yang boleh dipakai:** "Memantau data lewat x402 itu boros, karena setiap pengecekan harus dibayar."

**Klaim yang jangan dipakai:** "Agen membuang banyak uang untuk data yang sama."

**Cara membuktikan:** cari di transaksi publik Base dompet yang membayar penjual yang sama, dengan harga sama, pada jarak waktu teratur. Ini menunjukkan seberapa umum pemantauan berkala, walaupun belum membuktikan datanya tidak berubah.

## 11. Referensi dan pembeda

### Yang paling mirip

**Ide dasarnya tidak sepenuhnya baru.** Dua projek ini ditemukan di GitHub:

| Projek | Yang sama | Yang belum ada di sana |
|---|---|---|
| [mcp-proxy, PR 185](https://github.com/bnmbnmai/mcp-proxy/pull/185) (September 2026) | Sudah memakai `If-None-Match` dan `304` tanpa bayar di API x402 miliknya | Dibuat khusus untuk API-nya sendiri. Dari deskripsinya tidak terlihat middleware siap pakai atau ambang |
| [x402-price-watch](https://github.com/nirholas/x402-price-watch) | Pembeli mengirim penanda dari jawaban sebelumnya, lalu menerima selisih harganya | Setiap pengecekan tetap dibayar (0,002 USDC) |

Jadi klaim yang aman saat pitch adalah **"middleware siap pakai pertama yang kami temukan"**, bukan "belum pernah ada yang memikirkan". Periksa ulang sebelum mendaftar.

### Dari arsip hackathon

Dari 522 projek di arsip yang menyebut x402 atau HTTP 402, pencarian kata kunci tidak menemukan yang menagih berdasarkan perubahan data. Yang berdekatan:

| Projek | Hackathon | Hasil | Yang bisa dipelajari |
|---|---|---|---|
| [Glassbox402](https://ethglobal.com/showcase/glassbox402-qyepd) | ETHGlobal Lisbon 2026 | Finalis, juara track Hedera | Alat developer yang sederhana bisa menang: ubah API biasa jadi x402, ditambah dashboard |
| [router402](https://ethglobal.com/showcase/router402-b717q) | HackMoney 2026 | Finalis | Pesan "bayar sesuai pakai" mudah dipahami |
| RequestTap | SF Agentic Commerce x402 | Juara 1 track Google Cloud (AP2) | Pemasangan cepat sebagai nilai jual |
| Pag0 | SF Agentic Commerce x402 | Tidak menang | Punya cache pintar, tapi di sisi pembeli. Ini yang paling dekat di arsip |
| Aegis402 | Cronos x402 Paytech | Tidak menang | Refund yang dijamin jaminan kalau layanan gagal |
| Refund Shield | x402 Stacks Challenge | Tidak menang | Escrow dan refund untuk x402 |

### Di luar arsip

[Covenant](https://ethglobal.com/showcase/covenant-kxv95) (ETHOnline 2026, juara 1 track The Graph untuk AI Tooling). Penjual menaruh jaminan yang pindah ke pembeli kalau ia lalai mengecek. Pola ini bisa dipakai untuk pengembangan setelah hackathon.

### Pembeda yang diambil

1. Middleware siap pakai, bukan fitur di satu API.
2. Tanda yang tidak bisa ditebak atau dikumpulkan (T1 dan T2).
3. Pembayaran tidak pernah dibalas isi kosong (A7 dan A8).
4. Ambang bertingkat untuk data angka, kalau tahap 3 sempat dikerjakan.

## 12. Tahap pengerjaan

| Tahap | Isi | Selesai jika |
|---|---|---|
| 0. Bukti awal (**menunggu dompet berisi USDC testnet**) | Satu endpoint x402 dan agen pembayar | Satu pembayaran asli berhasil di Base Sepolia |
| 1. Inti | Middleware, API celah keamanan, agen skrip | Bayar pertama berhasil, pengecekan berikutnya `304` tanpa transaksi baru, dan semua uji wajib di bagian 14 lulus |
| 2. Demo | Dashboard dua agen, tombol "munculkan celah baru" | Selisih biaya terlihat dalam 2 menit |
| 3. Tambahan | Ambang bertingkat, lalu struk bertanda tangan | Uji ambang lulus. Dua struk berurutan dengan isi sama terdeteksi |
| 4. Rilis | README, paket npm, contoh pasang | Orang lain bisa memasangnya dengan mengikuti README saja |

Kalau waktunya kurang, **tahap 0 sampai 2 sudah cukup untuk didemokan**.

**Struk (tahap 3)** ditandatangani penjual dan berisi kunci, nomor versi, hash isi, dan waktu. Mulai dari ekstensi resmi [Signed Offers & Receipts](https://docs.x402.org/extensions/offer-receipt.md). Hash isi kemungkinan harus ditambah sendiri, karena masih berupa [usulan](https://github.com/x402-foundation/x402/issues/3234). Kemampuannya terbatas:

| Keadaan | Bisa dibuktikan? |
|---|---|
| Dua versi **berurutan** dengan isi yang sama persis | Ya |
| Penjual mengubah data sedikit supaya bisa menagih lagi | Tidak, karena hash-nya berbeda |
| Data berubah lalu kembali ke nilai lama | Bukan kecurangan, walaupun isinya sama. Terlihat dari nomor versi yang tidak berurutan |

## 13. Teknologi

| Bagian | Pilihan |
|---|---|
| Server | Node.js, TypeScript, Express |
| Pembayaran | `@x402/express`, `@x402/core`, `@x402/evm`, skema `exact` |
| Agen | `@x402/fetch` dan `viem` |
| Jaringan | Base Sepolia (`eip155:84532`) |
| Facilitator | `https://x402.org/facilitator`, disebut di dokumentasi resmi untuk pengujian |
| Penyimpanan | File lokal untuk nomor versi dan daftar library. Cukup untuk satu server, belum untuk beberapa server sekaligus |
| Dashboard | Next.js, atau satu halaman HTML kalau waktunya sempit |
| Smart contract | Tidak ada. Memakai kontrak USDC yang sudah ada |

## 14. Pengujian

**Wajib di tahap 1**

| Yang diuji | Hasil yang benar |
|---|---|
| Pengecekan pertama tanpa tanda | `402` |
| Data sama, tanda cocok | `304`, jumlah tagihan tetap |
| Data sama, tanda berbentuk `W/"T1"` | `304`, tidak ditagih |
| Hanya jam pengambilan atau urutan celah yang berubah | `304` |
| Celah baru di library yang ada di daftar | `402`, lalu `200` dengan tanda baru |
| Celah baru di library yang tidak ada di daftar | `304` |
| Data berubah lalu kembali ke nilai lama | `402` |
| Tanda palsu, `*`, daftar tanda, atau tanda milik daftar lain | `402` |
| **Request di baris atas, setelah dibayar** | **`200` dengan isi lengkap, bukan `304` kosong** |
| Menebak dengan hash polos dari semua nilai yang mungkin | Tidak ada yang mendapat `304` |
| Sumber data gagal dan tidak ada data segar | `503`, tidak ditagih |
| Data lebih tua dari `staleAfter` | `503`, bukan `304` |
| Server dinyalakan ulang, data sama | Tanda lama masih dikenali |
| Data berubah saat server mati | Tanda lama dijawab `402` |
| File versi hilang | Tanda lama dijawab `402` |
| Data berubah tepat di antara `402` dan pembayaran | Pembeli menerima versi terbaru, ditagih sekali |
| Batas belanja agen tercapai | Agen berhenti membayar dan memberi tahu pengguna |
| Penjual menaikkan harga di atas batas per pembelian | Agen menolak dan tidak menandatangani apa pun |

Uji tanda dijalankan dengan **HTTP mentah**, bukan hanya `fetch`, karena `fetch` bawaan Node bisa menyembunyikan bug `304`.

**Tahap 3**

| Yang diuji | Hasil yang benar |
|---|---|
| Kurs bergeser di bawah tingkat yang dipilih | `304` |
| Tingkat naik versi, lalu semua tanda lamanya dicoba | Semuanya `402` |
| Tanda dari satu tingkat dipakai di tingkat lain | `402` |

## 15. Demo (sekitar 2 menit)

1. Buka dengan middleware-nya: *"Kami membuat middleware supaya pembeli API x402 hanya bayar kalau datanya baru. Contohnya, agen yang memantau celah keamanan ini."*
2. Tampilkan dua agen. Keduanya membeli laporan pertama, masing-masing 0,01 USDC.
3. Biarkan berjalan dengan jarak cek beberapa detik. Biaya agen x402 biasa naik terus, sedangkan agen kita diam di 0,01.
4. Tekan **"munculkan celah baru"**. Agen kita mendapat `402`, membayar, dan menampilkan saran perbaikan.
5. Buka transaksinya di explorer Base Sepolia.
6. Tunjukkan API x402 biasa yang menagih untuk jawaban `304` kosong. **Pakai skrip HTTP mentah, bukan `fetch`**, dan sebutkan bahwa tidak semua agen terkena.
7. Tutup: *"Cek sepuasnya. Bayar hanya kalau ada yang baru."*

## 16. Keputusan yang masih terbuka

| Kode | Pertanyaan | Usulan |
|---|---|---|
| K1 | Hackathon dan track mana yang dituju? | Tentukan dulu, karena memengaruhi jaringan yang dipakai |
| K2 | Perlu mengecek pola pemantauan di data publik Base? | Ya, sebelum menyusun pitch. Tidak menghalangi tahap 0 dan 1 |
| K3 | Berapa lama tanda berlaku? | Sampai versinya berubah. Aman, karena tanda lama otomatis mati |
| K4 | Nama projek | Delta402 |

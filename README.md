# Plyr & HTML5 Fast M4A Audio Downloader (All Blocks & CSP)

Userscript untuk mengunduh dan mengekstrak trek audio menjadi file **`.m4a` (AAC / ISO-BMFF)** langsung di browser tanpa memerlukan FFmpeg atau server eksternal. Dirancang untuk bekerja di berbagai pemutar video (Plyr maupun `<video>` HTML5 standar) termasuk halaman dengan **CSP ketat**, **Trusted Types**, **Shadow DOM**, dan **`<iframe>` sandbox**.

## Fitur Utama

- **Ekstraksi Audio Cepat & Hemat Kuota (HTTP Range)**
  - Untuk sumber `.mp4`, script memindai atom `moov` (di awal maupun akhir file) dan hanya mengunduh *byte range* trek audio (`mp4a`), sehingga jauh lebih cepat dan hemat data dibanding mengunduh seluruh file video.
  - Otomatis beralih ke mode unduh penuh apabila server tidak mendukung `HTTP 206 Partial Content`.
- **Dukungan Penuh Streaming HLS (`.m3u8`)**
  - Mendukung *master playlist* (memilih trek audio khusus atau *bitrate* tertinggi), unduhan segmen paralel (hingga 8 koneksi bersamaan dengan *auto-retry*), dekripsi **AES-128** bawaan via Web Crypto API, serta remuxing langsung dari **MPEG-TS (`.ts`)** maupun **fMP4** ke kontainer `.m4a`.
- **Fitur Potong Audio (`✂ Potong audio`)**
  - Klik tombol unduh untuk membuka panel pemotong waktu (**Mulai** & **Selesai** dalam format `j:mm:ss` atau `mm:ss`), dilengkapi tombol ambil waktu pemutar saat ini (`⏱`) atau unduh keseluruhan (`Semua`).
- **Kompatibel dengan CSP, Trusted Types, & Iframe**
  - Seluruh elemen UI dan ikon SVG dibangun menggunakan DOM API murni tanpa `innerHTML` maupun tag `<style>`, serta menembus *open Shadow DOM* dan *same-origin iframe*.
- **Integrasi Pemutar & Auto-Hide Fullscreen**
  - Menyatu langsung ke *control bar* **Plyr**, atau muncul sebagai tombol melayang (`⬇ M4A`) pada pemutar HTML5 lain (Video.js, JW Player, DPlayer, Artplayer, dll.) dan otomatis tersembunyi saat mode layar penuh (*fullscreen*).
- **Penamaan File Otomatis & Tombol Batal**
  - Nama file mengikuti judul halaman, label tab/blok aktif (atau durasi video), serta rentang waktu potongan. Dilengkapi indikator progres persen secara *real-time* dan tombol batal (`✕`).

## Instalasi

1. Pasang ekstensi userscript manager di browser kamu:
   - **Violentmonkey** (Direkomendasikan — Chrome/Brave/Edge/Firefox)
   - **Tampermonkey**
2. Klik tautan instalasi langsung di bawah ini:
   - **[Install Script (Raw)](https://raw.githubusercontent.com/justikky/plyr-html5-fast-m4a-downloader/main/plyr-html5-fast-m4a-downloader.user.js)**
3. Klik **Confirm installation** pada halaman Violentmonkey/Tampermonkey.

## Cara Menggunakan

1. Buka halaman yang memuat pemutar video dan putar (*play*) videonya agar URL media terdeteksi.
2. Klik ikon unduh pada *control bar* **Plyr** atau tombol **`⬇ M4A`** di pojok kanan atas video.
3. Pada panel **Potong audio**:
   - Klik **`Semua`** untuk mengunduh seluruh audio dari awal sampai akhir.
   - Atau isi kolom **Mulai** dan **Selesai** (bisa gunakan tombol **`⏱`** untuk menyalin posisi detik video yang sedang diputar), lalu klik **`Unduh potongan`**.
4. Tunggu indikator progres mencapai `100%` hingga proses remuxing `M4A...` selesai dan file `.m4a` otomatis tersimpan.

## Konfigurasi Opsional

Di bagian atas file `plyr-html5-fast-m4a-downloader.user.js`, kamu dapat menyesuaikan konstanta berikut bila diperlukan:

| Konstanta | Default | Keterangan |
| :--- | :--- | :--- |
| `MAX_CONCURRENCY` | `8` | Jumlah unduhan segmen `.m3u8` paralel secara bersamaan. |
| `SEGMENT_TIMEOUT_MS` | `12000` | Batas waktu tunggu (ms) per segmen sebelum mencoba ulang. |
| `MAX_RETRIES` | `3` | Jumlah percobaan ulang otomatis saat terjadi galat jaringan. |
| `DEBUG` | `false` | Ubah ke `true` untuk menampilkan log `[M4A]` di DevTools Console (`F12`). |

## Catatan & Disclaimer

- Script ini hanya mendukung stream standar atau enkripsi `AES-128` terbuka; stream yang dilindungi **DRM** (seperti Widevine/FairPlay) tidak dapat diunduh.
- Gunakan script ini secara bertanggung jawab untuk keperluan pribadi, arsip pembelajaran, atau konten yang kamu miliki hak aksesnya sesuai hukum hak cipta yang berlaku.

## Lisensi

Dirilis di bawah [MIT License](LICENSE).

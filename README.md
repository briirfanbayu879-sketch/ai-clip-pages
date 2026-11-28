# AI-CLIP — GitHub Pages AI Upgrade

Website statis yang berjalan langsung di browser. Tidak membutuhkan backend Python, Render, atau hosting server terpisah. Video tetap diproses lokal oleh browser.

## Fitur

- Upload video lokal dan membaca metadata.
- Transkripsi audio dengan Whisper Tiny melalui Transformers.js.
- Quick, Balanced, dan Full Scan untuk audio.
- Analisis visual opsional dengan MediaPipe Face Landmarker: memeriksa sampel frame (maksimum 240) untuk petunjuk blendshape wajah seperti senyum, mata melebar, dan mulut terbuka.
- Menggabungkan petunjuk transkrip + visual untuk memberi peringkat kandidat momen.
- AI memilih titik acuan dan menghitung awal/akhir klip secara otomatis.
- Pilihan durasi default 15 detik, 30 detik, atau 1 menit; durasi masing-masing klip juga dapat diubah pada daftar klip.
- Tombol untuk memasukkan hingga 10 momen berperingkat tertinggi ke daftar klip.
- Subtitle berdasarkan timestamp transkrip, pilihan font Poppins, Montserrat, Anton, Bebas Neue, Arial, Georgia, gaya kotak/outline/highlight/minimal, ukuran, dan warna.
- Crop 9:16 (crop tengah) atau rasio asli.
- Ekspor WebM melalui MediaRecorder browser.

## Pasang ke GitHub Pages

1. Ekstrak ZIP ini.
2. Upload `index.html`, `app.js`, `style.css`, `.nojekyll`, dan `README.md` ke folder utama repository `ai-clip-pages`.
3. Timpa file lama jika diminta, lalu klik **Commit changes**.
4. Buka **Settings → Pages** dan pastikan `Deploy from a branch`, branch `main`, folder `/(root)`.
5. Tunggu workflow Pages selesai, kemudian refresh website dengan Ctrl+F5.

Repository Public diperlukan untuk GitHub Pages pada GitHub Free. Source code menjadi dapat dilihat publik. Jangan menaruh token, kata sandi, atau file video di repository.

## Cara pakai

1. Buka website melalui Chrome atau Edge desktop.
2. Pilih video.
3. Pilih mode audio dan bahasa, lalu biarkan opsi analisis visual aktif bila ingin menggabungkan petunjuk ekspresi wajah.
4. Klik **Analisis audio + visual dan cari momen**.
5. Pada pemakaian pertama browser mengunduh model Whisper Tiny dan Face Landmarker. Koneksi internet dibutuhkan. Model akan tersimpan di cache browser jika browser mengizinkan.
6. Pilih durasi default. Klik tombol pada kartu momen atau **Masukkan momen terbaik ke daftar**.
7. Ubah durasi setiap klip dari dropdown pada baris daftar bila diperlukan.
8. Pilih rasio dan pengaturan subtitle, lalu klik **Buat klip** dan unduh WebM.

## Penentuan titik klip

Sistem mengambil waktu acuan dari timestamp transkrip atau dari sampel frame wajah. Awal dan akhir dibuat otomatis mengelilingi waktu acuan dengan durasi pilihan. Waktu acuan tidak dimaksudkan sebagai batas cerita sempurna; pengguna dapat memilih durasi yang berbeda untuk membuat konteks lebih panjang atau lebih pendek.

## Arti nama kategori klip

Nama seperti `Momen Lucu`, `Momen Kejutan`, `Reaksi Menarik`, dan `Potongan Cerita` adalah label kategori untuk memudahkan pengelompokan dan menjadi bagian nama file unduhan. Label tersebut tidak mengubah atau memengaruhi isi video.

## Batasan dan kejujuran kemampuan

- Face Landmarker menghasilkan titik wajah dan 52 skor blendshape, bukan pemahaman semantik penuh atas adegan, objek, atau konteks. Senyum, mata melebar, atau mulut terbuka hanya petunjuk visual yang bisa salah ditafsirkan; bukan diagnosis emosi dan bukan bukti seseorang tertawa/terkejut.
- Analisis visual mengambil maksimum 240 frame secara berkala. Momen singkat di antara sampel dapat terlewat.
- Quick/Balanced audio scan hanya memeriksa jendela sampel, sedangkan Full Scan memeriksa semua audio dan lebih lama.
- Analisis kategori teks masih memakai kata/frasa, konteks, dan skor heuristik. Skor bukan jaminan klip terbaik.
- Ekspor menggunakan WebM; kompatibilitas bergantung pada browser. Video panjang bisa memerlukan waktu, RAM, dan kemampuan CPU/GPU yang tinggi. Tidak ada jaminan semua video panjang selesai pada setiap perangkat.
- Crop vertikal adalah crop tengah, belum pelacakan wajah atau objek.
- Aplikasi berjalan tanpa akun/login. Jangan menggunakan komputer umum untuk video pribadi.

## Teknologi dan dokumentasi

- Transformers.js: https://huggingface.co/docs/transformers.js
- MediaPipe Face Landmarker web: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- MediaPipe Web setup: https://developers.google.com/edge/mediapipe/solutions/setup_web

Face Landmarker dan runtime MediaPipe dimuat dari CDN resmi/jsDelivr ketika pengguna memilih analisis visual. Model tidak disimpan di repository ini.

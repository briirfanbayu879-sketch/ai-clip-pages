# AI-CLIP — Stable GitHub Pages Build

Versi ini tetap 100% browser-only, tetapi memperbaiki beberapa masalah dari build sebelumnya.

## Perubahan
- Smart Scan 10 detik setiap 45 detik.
- Analisis visual hanya pada kandidat audio terbaik, sehingga jauh lebih cepat daripada memeriksa 240 frame seluruh video.
- Skor momen adalah skor ranking relatif; kandidat terbaik diprioritaskan di kisaran 90-an.
- Tombol `Tambah & buat` langsung membuat klip.
- Setelah selesai, preview video langsung muncul dan tombol `Unduh video` langsung tersedia.
- Preview klip menampilkan video sebelum diunduh.
- Mode `Gaming 9:16` mempertahankan seluruh frame game + overlay/facecam dengan latar blur, bukan crop tengah yang memotong pemain.
- Audio ekspor diambil langsung dari `captureStream()` video sumber agar lebih stabil.
- Bitrate video/audio ekspor dinaikkan agar gerakan dan suara lebih stabil.
- Subtitle untuk setiap klip ditranskripsi ulang pada rentang klip sehingga timestamp subtitle lebih dekat dengan ucapan.
- Durasi 15/30/60 detik tetap tersedia.

## Instalasi GitHub Pages
Upload `index.html`, `app.js`, `style.css`, `.nojekyll`, dan `README.md` ke root repository Pages.
Settings → Pages → Deploy from a branch → `main` → `/(root)`.

## Catatan
Browser-only tidak dapat menjamin transkripsi 100% akurat. Untuk video sangat panjang, Smart Scan tetap merupakan sampling sehingga beberapa momen dapat terlewat. Full Scan tersedia jika ingin cakupan penuh.

Ekspor memakai WebM karena format ini paling konsisten dengan MediaRecorder di browser modern.

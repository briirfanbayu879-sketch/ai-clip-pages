# AI-CLIP Smart Scan — GitHub Pages

Browser-only version. Tidak membutuhkan server Python.

## Cara pakai
1. Upload semua file ke repository GitHub.
2. Aktifkan GitHub Pages dari `main` / root.
3. Buka halaman Pages.
4. Upload video.
5. Klik `Mulai Smart Scan`.
6. Momen terbaik akan tampil otomatis, tanpa tombol "+ Masukkan Momen Terbaik".

## Catatan teknis
- Smart Scan memakai sampling frame agar video panjang tidak diproses frame-per-frame selama durasi penuh.
- Rating 0–100 adalah ranking otomatis berbasis sinyal visual seperti perubahan frame dan karakteristik gambar; ini bukan klaim bahwa model memahami isi percakapan manusia secara penuh.
- Preview menggunakan video asli.
- Export menggunakan MediaRecorder browser dan menghasilkan WebM.
- Audio dicoba ikut direkam melalui Web Audio API; dukungan dapat berbeda antar-browser.
- Caption/hashtag dibuat otomatis berdasarkan kategori/ranking. Untuk caption yang benar-benar memahami isi percakapan, dibutuhkan model speech-to-text/LLM tambahan.

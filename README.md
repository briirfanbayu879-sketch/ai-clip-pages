# AI-CLIP — GitHub Pages Edition

Website statis yang berjalan langsung di browser. Tidak membutuhkan backend Python, server Render, FFmpeg yang diinstal, atau biaya hosting terpisah.

## Fitur pada edisi browser

- Memuat video dari perangkat pengguna dan membaca durasi/resolusi.
- Transkripsi audio menggunakan Whisper Tiny melalui Transformers.js di browser.
- Menyarankan momen berdasarkan frasa/kata pemicu pada transkrip.
- Menambahkan rentang klip secara manual atau dari daftar momen.
- Mengekspor klip sebagai WebM melalui MediaRecorder.
- Pilihan crop tengah 9:16 atau mempertahankan rasio asli.
- Opsi membakar teks transkrip ke video sebagai subtitle sederhana.

## Cara memasang di repository GitHub

1. Tambahkan `index.html`, `style.css`, dan `app.js` ke folder utama repository, sejajar dengan file README.
2. Ganti file `README.md` lama dengan README ini.
3. Commit perubahan.
4. Buka **Settings → Pages**.
5. Pada **Build and deployment**, pilih **Deploy from a branch**.
6. Pilih branch `main` dan folder `/(root)`, lalu klik **Save**.
7. Setelah proses publikasi selesai, buka URL GitHub Pages yang ditampilkan pada bagian Pages.

Untuk akun GitHub Free, GitHub Pages memerlukan repository Public. Mengubah repository Private menjadi Public akan membuat source code dapat dilihat orang lain. Pastikan tidak ada token, password, data pribadi, atau file video di dalam repository sebelum mengubah visibilitasnya.

## Cara menggunakan website

1. Buka URL GitHub Pages melalui Chrome atau Edge desktop.
2. Pilih video dari perangkat.
3. Klik **Mulai transkripsi & cari momen**.
4. Pada penggunaan pertama, browser mengunduh model Whisper Tiny dari Hugging Face dan menyimpannya dalam cache browser. Dibutuhkan koneksi internet.
5. Setelah transkrip muncul, tambahkan momen yang diinginkan ke daftar klip. Kamu juga dapat memasukkan waktu mulai dan selesai secara manual.
6. Pilih rasio ekspor dan opsi subtitle, lalu klik **Buat klip**.
7. Unduh hasil WebM.

## Batasan penting

- Semua pemrosesan video dilakukan oleh browser di komputer pengguna. File video tidak dikirim ke backend aplikasi.
- Model Whisper Tiny dan library Transformers.js diunduh dari CDN/Hugging Face. Koneksi internet diperlukan saat pertama kali model dimuat.
- Analisis momen adalah pemeringkatan heuristik dari teks transkrip, bukan pemahaman semantik penuh atau deteksi visual otomatis. Momen dapat terlewat atau salah dikategorikan.
- Klip diekspor ke WebM menggunakan MediaRecorder browser. Dukungan codec bergantung pada browser.
- Crop 9:16 menggunakan crop tengah; belum ada pelacakan wajah/objek otomatis.
- Transkripsi video panjang dapat memakan waktu lama karena video diputar dan audio diproses bertahap. Penggunaan memori dan performa bergantung pada komputer dan browser; tidak ada jaminan video berdurasi berapa pun akan selesai.
- Website ini merupakan aplikasi browser tanpa login. Jangan memakai perangkat bersama untuk video pribadi.

## File lama dari versi backend

`app.py`, `run.py`, `requirements.txt`, dan `Dockerfile` dari versi backend tidak digunakan oleh GitHub Pages. Boleh dihapus dari repository agar struktur project tidak membingungkan. Jangan menyimpan file video, token, atau password di repository.

# AI-CLIP Smart Scan — GitHub Pages

Browser-only AI-CLIP upgrade. Tidak membutuhkan server atau API berbayar.

## Fitur yang benar-benar diimplementasikan
- Smart Scan adaptif untuk video pendek maupun panjang; interval sampling menyesuaikan durasi.
- Ranking 0–100 berbasis gabungan sinyal visual + audio: perubahan frame, intensitas audio, lonjakan audio, perubahan visual, build-up, event, dan penalti bagian monoton.
- Kandidat diberi kategori dan alasan pemilihan, bukan hanya label "high activity".
- Diversity filter supaya kandidat tidak menumpuk pada timestamp yang sama.
- Window klip otomatis 15/30/60 detik dengan usaha mempertahankan build-up sebelum event.
- Export 9:16 melalui canvas + MediaRecorder browser dengan audio bila browser mendukung capture Web Audio.
- Adaptive facecam framing berbasis heuristik area wajah/skin pada sudut frame. Ini BUKAN model face detector dan tidak diklaim sebagai face detection AI.
- Caption dan hashtag disesuaikan dengan kategori momen.
- Semua proses berat tetap asynchronous sehingga UI tidak sengaja dikunci/di-freeze.

## Keterbatasan yang sengaja tidak dipalsukan
- Project ini belum memakai Whisper/ASR browser untuk transkripsi ucapan dari file video. Implementasi speech-to-text penuh membutuhkan model ASR yang cukup besar dan perlu di-load di browser; menambahkan tombol/mock subtitle tanpa model nyata akan menyesatkan.
- Preview sebelum export tetap menggunakan source video. Renderer export adalah canvas 9:16. Setelah export, file yang di-download adalah hasil renderer tersebut. Menyamakan preview dan export 100% membutuhkan preview pipeline berbasis canvas yang lebih lanjut.
- Export saat ini WebM karena MediaRecorder merupakan jalur browser-native paling stabil. Jangan menganggap output sebagai MP4.

## Cara pakai
1. Upload seluruh file ke repository GitHub.
2. Aktifkan GitHub Pages dari branch `main` / root.
3. Buka halaman Pages.
4. Upload video.
5. Klik **Mulai Smart Scan**.
6. Pilih 15, 30, atau 60 detik.
7. Pilih kandidat dan klik **Buat & Rekam Klip**.
8. Download file `.webm`.

## File utama
- `index.html` — struktur UI.
- `style.css` — tampilan dan layout.
- `app.js` — Smart Scan, ranking, adaptive framing, preview, dan export.
- `.nojekyll` — kompatibilitas GitHub Pages.

## v6 export update
- Audio export now prefers the source video's native `captureStream()` audio track so creator voice and in-game audio remain together.
- Web Audio is retained only as a fallback when native audio capture is unavailable.
- The render loop starts before frame callbacks are scheduled, fixing the callback timing issue that could produce choppy/static output.
- Output resolution can be selected as 540x960, 720x1280, or 1080x1920.
- `Buat & Download Klip` now renders the selected moment and automatically downloads the resulting WebM. A manual fallback link remains available if the browser blocks automatic download.
- Output remains 9:16 and is capped at 120 seconds.

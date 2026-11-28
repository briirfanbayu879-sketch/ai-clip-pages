const $ = (id) => document.getElementById(id);

const videoFile = $('videoFile');
const player = $('player');
const dropzone = $('dropzone');
const analyzeBtn = $('analyzeBtn');
const analyzeTextBtn = $('analyzeTextBtn');
const momentsList = $('momentsList');
const transcriptList = $('transcriptList');
const queueList = $('queueList');
const analysisStatus = $('analysisStatus');
const renderStatus = $('renderStatus');
const progressWrap = $('progressWrap');
const progressBar = $('progressBar');
const progressText = $('progressText');
const progressPercent = $('progressPercent');

let currentFile = null;
let currentObjectUrl = null;
let videoDuration = 0;
let transcriptSegments = [];
let detectedMoments = [];
let clipQueue = [];
let transcriberPromise = null;
let faceLandmarkerPromise = null;
let visualCues = [];
let audioContext = null;
let mediaSource = null;
let scriptProcessor = null;
let mutedGain = null;
let audioDestination = null;
let isTranscribing = false;
let isCapturingChunk = false;
let pendingVideoEnd = false;
let captureBuffers = [];
let captureSampleCount = 0;
let captureBaseTime = 0;
let stopTranscription = false;
let renderBusy = false;

const KEYWORDS = {
  LUCU: ['hahaha', 'haha', 'wkwk', 'ngakak', 'kocak', 'lucu', 'ketawa', 'tertawa', 'funny', 'lol'],
  HOOK: ['ternyata', 'tunggu dulu', 'jangan lewatkan', 'rahasia', 'pertama kali', 'ini dia', 'yang wajib', 'percaya atau tidak'],
  KEJUTAN: ['wow', 'wah', 'serius', 'astaga', 'kaget', 'tidak mungkin', 'nggak mungkin', 'gak mungkin', 'no way', 'surprise'],
  EMOSIONAL: ['terharu', 'menangis', 'sedih', 'bahagia', 'bersyukur', 'kehilangan', 'rindu', 'sayang'],
  REAKSI: ['reaksi', 'aku tidak percaya', 'aku gak percaya', 'aku kaget', 'what', 'oh my god'],
  INSPIRATIF: ['jangan menyerah', 'semangat', 'berhasil', 'perjuangan', 'motivasi', 'pelajaran hidup'],
  MENARIK: ['fakta', 'tips', 'cara', 'penting', 'menarik', 'perhatikan', 'alasan', 'ternyata'],
  CERITA: ['waktu itu', 'dulu', 'pengalaman', 'ceritanya', 'ketika', 'akhirnya', 'suatu hari']
};

function setStatus(element, message, type = '') {
  element.textContent = message;
  element.classList.remove('error', 'success');
  if (type) element.classList.add(type);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '00:00';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fileSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function safeText(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function setProgress(percent, label) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  progressWrap.classList.remove('hidden');
  progressBar.style.width = `${safePercent}%`;
  progressText.textContent = label;
  progressPercent.textContent = `${safePercent}%`;
}

function updateMetadata() {
  const boxes = $('metadata').querySelectorAll('div strong');
  boxes[0].textContent = formatTime(videoDuration);
  boxes[1].textContent = `${player.videoWidth || 0} × ${player.videoHeight || 0}`;
  boxes[2].textContent = currentFile ? fileSize(currentFile.size) : '—';
  $('videoState').textContent = currentFile ? 'Video siap' : 'Belum ada video';
}

function loadVideo(file) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !/\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(file.name)) {
    setStatus(analysisStatus, 'File tidak dikenali sebagai video. Pilih file video yang didukung.', 'error');
    return;
  }
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentFile = file;
  currentObjectUrl = URL.createObjectURL(file);
  player.src = currentObjectUrl;
  player.style.display = 'block';
  $('emptyPreview').classList.add('hidden');
  $('fileInfo').classList.remove('hidden');
  $('fileInfo').textContent = `${file.name} · ${fileSize(file.size)} · file tetap di perangkat ini`;
  analyzeBtn.disabled = false;
  $('addAllMomentsBtn').disabled = true;
  visualCues = [];
  transcriptSegments = [];
  detectedMoments = [];
  clipQueue = [];
  renderTranscript();
  renderMoments();
  renderQueue();
  setStatus(analysisStatus, 'Video siap. Pilih mode scan, lalu jalankan analisis audio + visual. Titik potong klip akan dipilih otomatis.');
  renderStatus.textContent = '';
}

videoFile.addEventListener('change', (event) => loadVideo(event.target.files?.[0]));
['dragenter', 'dragover'].forEach((name) => dropzone.addEventListener(name, (event) => {
  event.preventDefault();
  dropzone.classList.add('dragover');
}));
['dragleave', 'drop'].forEach((name) => dropzone.addEventListener(name, (event) => {
  event.preventDefault();
  dropzone.classList.remove('dragover');
}));
dropzone.addEventListener('drop', (event) => loadVideo(event.dataTransfer?.files?.[0]));
player.addEventListener('loadedmetadata', () => {
  videoDuration = Number.isFinite(player.duration) ? player.duration : 0;
  updateMetadata();

});

async function getTranscriber() {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      setProgress(3, 'Memuat library AI…');
      const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2');
      env.useBrowserCache = true;
      env.allowRemoteModels = true;
      setProgress(8, 'Mengunduh model Whisper Tiny (pertama kali bisa cukup lama)…');
      const model = await pipeline(
        'automatic-speech-recognition',
        'onnx-community/whisper-tiny',
        {
          dtype: 'q8',
          progress_callback: (progress) => {
            if (progress && typeof progress.progress === 'number') {
              setProgress(8 + progress.progress * 0.35, `Mengunduh model: ${progress.file || 'Whisper'}`);
            }
          }
        }
      );
      return model;
    })().catch((error) => {
      transcriberPromise = null;
      throw error;
    });
  }
  return transcriberPromise;
}

function ensureAudioGraph() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Browser ini tidak mendukung Web Audio API. Coba Chrome atau Edge versi terbaru.');
    audioContext = new AudioContextClass();
    mediaSource = audioContext.createMediaElementSource(player);
    scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
    mutedGain = audioContext.createGain();
    mutedGain.gain.value = 1;
    audioDestination = audioContext.createMediaStreamDestination();
    mediaSource.connect(scriptProcessor);
    scriptProcessor.connect(mutedGain);
    mutedGain.connect(audioContext.destination);
    mediaSource.connect(audioDestination);
  }
  return audioContext.resume();
}

function concatenateBuffers(buffers, totalLength) {
  const joined = new Float32Array(totalLength);
  let offset = 0;
  for (const part of buffers) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function resampleTo16k(input, inputRate) {
  const targetRate = 16000;
  if (inputRate === targetRate) return input;
  const ratio = inputRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = position - left;
    output[i] = input[left] * (1 - fraction) + input[right] * fraction;
  }
  return output;
}

function clearCapture() {
  captureBuffers = [];
  captureSampleCount = 0;
}

function appendWhisperResult(result, baseTime, capturedDuration) {
  const text = (result?.text || '').trim();
  const chunks = Array.isArray(result?.chunks) ? result.chunks : [];
  if (chunks.length) {
    for (const chunk of chunks) {
      const chunkText = (chunk.text || '').trim();
      if (!chunkText) continue;
      const stamp = Array.isArray(chunk.timestamp) ? chunk.timestamp : [0, capturedDuration];
      const localStart = Number.isFinite(stamp[0]) ? stamp[0] : 0;
      const localEnd = Number.isFinite(stamp[1]) ? stamp[1] : capturedDuration;
      transcriptSegments.push({
        start: baseTime + Math.max(0, localStart),
        end: baseTime + Math.max(localStart, localEnd),
        text: chunkText
      });
    }
  } else if (text) {
    transcriptSegments.push({ start: baseTime, end: baseTime + capturedDuration, text });
  }
}

async function transcribeVideoFull() {
  if (!currentFile) return;
  if (isTranscribing || renderBusy) return;
  analyzeBtn.disabled = true;
  analyzeTextBtn.disabled = true;
  stopTranscription = false;
  isTranscribing = true;
  pendingVideoEnd = false;
  transcriptSegments = [];
  detectedMoments = [];
  renderTranscript();
  renderMoments();
  clearCapture();

  try {
    setStatus(analysisStatus, 'Menyiapkan Whisper dan audio…');
    const transcriber = await getTranscriber();
    await ensureAudioGraph();
    await seekVideo(0);
    const sampleRate = audioContext.sampleRate;
    let finished = false;
    let processing = false;
    let lastUiUpdate = 0;

    const finalize = async () => {
      if (finished) return;
      finished = true;
      scriptProcessor.onaudioprocess = null;
      player.pause();
      transcriptSegments.sort((a, b) => a.start - b.start);
      let audioCandidates = detectMoments(transcriptSegments, videoDuration, []);
      try { visualCues = $('visualAnalysis')?.checked ? await analyzeVisualCandidateFrames(audioCandidates.slice(0, 28).map(m => m.anchorTime)) : []; }
      catch (visualError) { console.warn('Analisis visual dilewati:', visualError); visualCues = []; }
      isTranscribing = false;
      detectedMoments = rerankWithVisual(audioCandidates, visualCues);
      renderTranscript();
      renderMoments();
      setProgress(100, 'Analisis selesai');
      setStatus(analysisStatus, `Selesai. ${transcriptSegments.length} segmen transkrip, ${visualCues.length} petunjuk visual, dan ${detectedMoments.length} kandidat momen ditemukan.`, 'success');
      analyzeBtn.disabled = false;
      analyzeTextBtn.disabled = false;
    };

    const handleChunk = async (isFinal) => {
      if (processing || finished) return;
      processing = true;
      player.pause();
      const chunks = captureBuffers;
      const count = captureSampleCount;
      const base = captureBaseTime;
      clearCapture();
      if (!count) {
        processing = false;
        if (isFinal || player.ended || pendingVideoEnd) finalize();
        else if (!stopTranscription) player.play().catch(() => {});
        return;
      }
      try {
        const joined = concatenateBuffers(chunks, count);
        const capturedDuration = joined.length / sampleRate;
        const audio = resampleTo16k(joined, sampleRate);
        const language = $('language').value;
        const options = { sampling_rate: 16000, task: 'transcribe', return_timestamps: true };
        if (language !== 'auto') options.language = language;
        const result = await transcriber(audio, options);
        appendWhisperResult(result, base, capturedDuration);
        transcriptSegments.sort((a, b) => a.start - b.start);
      } catch (error) {
        console.error(error);
        setStatus(analysisStatus, `Ada bagian audio yang gagal ditranskripsikan: ${error.message || error}`, 'error');
      }
      processing = false;
      renderTranscript();
      const currentPercent = videoDuration > 0 ? Math.min(96, (player.currentTime / videoDuration) * 100) : 0;
      setProgress(currentPercent, `Menganalisis audio · ${formatTime(player.currentTime)} / ${formatTime(videoDuration)}`);
      if (stopTranscription || pendingVideoEnd || player.ended) {
        finalize();
      } else {
        player.play().catch((error) => {
          setStatus(analysisStatus, `Tekan Play pada video untuk melanjutkan. ${error.message || ''}`, 'error');
        });
      }
    };

    scriptProcessor.onaudioprocess = (event) => {
      if (!isTranscribing || processing || player.paused || stopTranscription) return;
      const data = event.inputBuffer.getChannelData(0);
      if (captureSampleCount === 0) captureBaseTime = Math.max(0, player.currentTime - (data.length / sampleRate));
      captureBuffers.push(new Float32Array(data));
      captureSampleCount += data.length;
      const elapsed = captureSampleCount / sampleRate;
      if (elapsed >= 20) {
        captureBaseTime = Math.max(0, player.currentTime - elapsed);
        handleChunk(false);
      }
      const now = Date.now();
      if (now - lastUiUpdate > 1200 && videoDuration > 0) {
        lastUiUpdate = now;
        const percent = Math.min(95, (player.currentTime / videoDuration) * 100);
        setProgress(percent, `Mendengarkan · ${formatTime(player.currentTime)} / ${formatTime(videoDuration)}`);
      }
    };

    player.onended = () => {
      pendingVideoEnd = true;
      if (!processing) {
        captureBaseTime = Math.max(0, player.currentTime - captureSampleCount / sampleRate);
        handleChunk(true);
      }
    };
    setStatus(analysisStatus, 'Audio sedang dianalisis. Browser dapat berhenti sementara saat Whisper memproses setiap bagian.');
    setProgress(10, 'Memulai pemutaran dan menangkap audio…');
    await player.play();
  } catch (error) {
    console.error(error);
    isTranscribing = false;
    analyzeBtn.disabled = false;
    analyzeTextBtn.disabled = false;
    setStatus(analysisStatus, `Analisis gagal: ${error.message || error}`, 'error');
  }
}


// Quick Scan samples selected time windows instead of listening to every second.
// It trades coverage for speed: moments between sample windows can be missed.
async function captureAudioWindow(start, seconds, sampleRate) {
  await seekVideo(start);
  player.pause();

  const buffers = [];
  let sampleCount = 0;
  let settled = false;
  let timeoutId = null;

  return new Promise(async (resolve, reject) => {
    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      scriptProcessor.onaudioprocess = null;
      player.removeEventListener('ended', onEnded);
    };

    const finish = (error = null) => {
      if (settled) return;
      settled = true;
      player.pause();
      cleanup();
      if (error) return reject(error);
      if (!sampleCount) return resolve({ audio: new Float32Array(0), duration: 0 });
      resolve({ audio: concatenateBuffers(buffers, sampleCount), duration: sampleCount / sampleRate });
    };

    const onEnded = () => finish();

    scriptProcessor.onaudioprocess = (event) => {
      if (!isTranscribing || player.paused) return;
      const data = event.inputBuffer.getChannelData(0);
      buffers.push(new Float32Array(data));
      sampleCount += data.length;
      if (sampleCount >= seconds * sampleRate) finish();
    };

    player.addEventListener('ended', onEnded, { once: true });
    timeoutId = setTimeout(() => {
      if (sampleCount > sampleRate) finish();
      else finish(new Error('Audio sample gagal ditangkap. Coba browser Chrome atau Edge terbaru.'));
    }, (seconds + 12) * 1000);

    try {
      player.playbackRate = 1;
      await player.play();
    } catch (error) {
      finish(error);
    }
  });
}

async function transcribeVideoQuick() {
  if (!currentFile || isTranscribing || renderBusy) return;

  const mode = $('scanMode')?.value || 'quick';
  const settings = mode === 'balanced'
    ? { windowSeconds: 15, intervalSeconds: 30, label: 'Balanced Scan' }
    : { windowSeconds: 10, intervalSeconds: 45, label: 'Smart Scan' };

  isTranscribing = true;
  stopTranscription = false;
  analyzeBtn.disabled = true;
  analyzeTextBtn.disabled = true;
  transcriptSegments = [];
  detectedMoments = [];
  renderTranscript();
  renderMoments();

  const originalTime = player.currentTime || 0;
  const originalRate = player.playbackRate || 1;

  try {
    setStatus(analysisStatus, `Menyiapkan ${settings.label}: AI memeriksa sampel audio berkala, bukan memutar seluruh video.`);
    const transcriber = await getTranscriber();
    await ensureAudioGraph();

    const sampleStarts = [];
    for (let t = 0; t < videoDuration; t += settings.intervalSeconds) sampleStarts.push(t);
    if (!sampleStarts.length) sampleStarts.push(0);

    const sampleRate = audioContext.sampleRate;
    let completed = 0;

    for (const start of sampleStarts) {
      if (stopTranscription) break;
      const duration = Math.min(settings.windowSeconds, Math.max(0, videoDuration - start));
      if (duration < 2) continue;

      setProgress(10 + (completed / sampleStarts.length) * 82,
        `${settings.label}: memeriksa ${formatTime(start)} dari ${formatTime(videoDuration)}`);

      const captured = await captureAudioWindow(start, duration, sampleRate);
      if (captured.audio.length >= sampleRate * 2) {
        const audio = resampleTo16k(captured.audio, sampleRate);
        const options = { sampling_rate: 16000, task: 'transcribe', return_timestamps: true };
        const language = $('language').value;
        if (language !== 'auto') options.language = language;
        const result = await transcriber(audio, options);
        appendWhisperResult(result, start, captured.duration);
        transcriptSegments.sort((a, b) => a.start - b.start);
        renderTranscript();
      }

      completed++;
      setProgress(10 + (completed / sampleStarts.length) * 82,
        `${settings.label}: ${completed}/${sampleStarts.length} sampel selesai`);
    }

    transcriptSegments.sort((a, b) => a.start - b.start);
    // Audio/text ranks candidates first. Visual analysis only inspects those candidates.
    const audioCandidates = detectMoments(transcriptSegments, videoDuration, []);
    try {
      visualCues = $('visualAnalysis')?.checked
        ? await analyzeVisualCandidateFrames(audioCandidates.slice(0, 28).map(m => m.anchorTime))
        : [];
    } catch (visualError) {
      console.warn('Analisis visual dilewati; analisis audio tetap digunakan:', visualError);
      visualCues = [];
    }
    detectedMoments = rerankWithVisual(audioCandidates, visualCues);
    renderTranscript();
    renderMoments();
    setProgress(100, 'Pencarian audio + visual selesai');
    const coverage = Math.round((settings.windowSeconds / settings.intervalSeconds) * 100);
    setStatus(analysisStatus,
      `Selesai: ${transcriptSegments.length} segmen transkrip, ${visualCues.length} petunjuk visual, dan ${detectedMoments.length} kandidat momen. Mode ${settings.label} memeriksa sekitar ${coverage}% audio; visual hanya diperiksa pada kandidat terbaik.`,
      'success');
  } catch (error) {
    console.error(error);
    setStatus(analysisStatus, `Analisis gagal: ${error.message || error}`, 'error');
  } finally {
    isTranscribing = false;
    if (scriptProcessor) scriptProcessor.onaudioprocess = null;
    player.pause();
    player.playbackRate = originalRate;
    player.onended = null;
    try { await seekVideo(originalTime); } catch {}
    analyzeBtn.disabled = false;
    analyzeTextBtn.disabled = false;
  }
}

async function transcribeVideo() {
  const mode = $('scanMode')?.value || 'quick';
  if (mode === 'full') return transcribeVideoFull();
  return transcribeVideoQuick();
}

function seekVideo(time) {
  return new Promise((resolve, reject) => {
    if (!Number.isFinite(time)) return reject(new Error('Waktu video tidak valid.'));
    const target = Math.max(0, Math.min(time, videoDuration || time));
    if (Math.abs(player.currentTime - target) < 0.05 && player.readyState >= 2) return resolve();
    const onSeeked = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('Tidak dapat berpindah ke waktu video yang dipilih.')); };
    const cleanup = () => {
      player.removeEventListener('seeked', onSeeked);
      player.removeEventListener('error', onError);
    };
    player.addEventListener('seeked', onSeeked, { once: true });
    player.addEventListener('error', onError, { once: true });
    player.currentTime = target;
  });
}


// Browser-side visual cues via MediaPipe Face Landmarker. Facial blendshapes
// are treated as weak visual signals, never as a definitive emotion detector.
async function getFaceLandmarker() {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = (async () => {
      const { FilesetResolver, FaceLandmarker } = await import(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/vision_bundle.mjs'
      );
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
      );
      const modelAssetPath = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
      const options = {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 3,
        outputFaceBlendshapes: true
      };
      try {
        return await FaceLandmarker.createFromOptions(vision, options);
      } catch (gpuError) {
        console.warn('GPU tidak tersedia, mencoba CPU:', gpuError);
        return await FaceLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: { modelAssetPath, delegate: 'CPU' }
        });
      }
    })().catch((error) => {
      faceLandmarkerPromise = null;
      throw error;
    });
  }
  return faceLandmarkerPromise;
}

function getBlendScore(categories, name) {
  const item = categories?.find((entry) => entry.categoryName === name);
  return item ? Number(item.score) || 0 : 0;
}

async function analyzeVisualFrames() {
  if (!$('visualAnalysis')?.checked || !currentFile || !videoDuration) return [];
  const previousTime = player.currentTime || 0;
  const previousRate = player.playbackRate || 1;
  const cues = [];
  setProgress(84, 'Memuat model visual wajah…');
  setStatus(analysisStatus, 'Analisis visual: memuat Face Landmarker. Pertama kali dapat mengunduh model tambahan.');
  try {
    const landmarker = await getFaceLandmarker();
    const sampleCount = Math.min(240, Math.max(1, Math.ceil(videoDuration / 5)));
    let completed = 0;
    for (let i = 0; i < sampleCount; i++) {
      const time = Math.min(Math.max(0, videoDuration - 0.08), ((i + 0.5) / sampleCount) * videoDuration);
      await seekVideo(time);
      if (player.readyState < 2) await new Promise((resolve) => player.addEventListener('loadeddata', resolve, { once: true }));
      const timestampMs = Math.max(i + 1, Math.round(time * 1000));
      const result = landmarker.detectForVideo(player, timestampMs);
      const faces = result.faceBlendshapes || [];
      let best = null;
      for (const face of faces) {
        const categories = face.categories || [];
        const smile = Math.max(getBlendScore(categories, 'mouthSmileLeft'), getBlendScore(categories, 'mouthSmileRight'));
        const jawOpen = getBlendScore(categories, 'jawOpen');
        const eyeWide = Math.max(getBlendScore(categories, 'eyeWideLeft'), getBlendScore(categories, 'eyeWideRight'));
        const browUp = getBlendScore(categories, 'browInnerUp');
        const surpriseScore = Math.min(1, eyeWide * 0.48 + jawOpen * 0.28 + browUp * 0.24);
        const smileOpenScore = Math.min(1, smile * 0.62 + jawOpen * 0.38);
        let category = 'REAKSI';
        let score = 34 + smile * 25 + jawOpen * 12 + eyeWide * 8;
        let reason = 'petunjuk ekspresi wajah terdeteksi';
        if (eyeWide > 0.22 && jawOpen > 0.12 && surpriseScore > 0.25) {
          category = 'KEJUTAN';
          score = 42 + surpriseScore * 48;
          reason = 'mata melebar dan mulut terbuka';
        } else if (smile > 0.28 && jawOpen > 0.12 && smileOpenScore > 0.28) {
          category = 'REAKSI';
          score = 42 + smileOpenScore * 42;
          reason = 'senyum dan mulut terbuka';
        } else if (smile > 0.34) {
          category = 'REAKSI';
          score = 38 + smile * 45;
          reason = 'senyum terdeteksi';
        }
        if (!best || score > best.score) best = { category, score: Math.min(88, score), reason };
      }
      if (best && best.score >= 48) {
        cues.push({ time, category: best.category, score: best.score, reason: best.reason, faceCount: faces.length });
      }
      completed++;
      setProgress(84 + (completed / sampleCount) * 15,
        `Analisis visual: ${completed}/${sampleCount} sampel frame`);
      if (i % 4 === 3) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return cues;
  } finally {
    player.pause();
    player.playbackRate = previousRate;
    try { await seekVideo(Math.min(previousTime, videoDuration)); } catch {}
  }
}


async function analyzeVisualCandidateFrames(times) {
  if (!$('visualAnalysis')?.checked || !currentFile || !videoDuration || !times.length) return [];
  const previousTime = player.currentTime || 0;
  const cues = [];
  setProgress(84, 'Memeriksa kandidat visual terbaik…');
  const landmarker = await getFaceLandmarker();
  const uniqueTimes = [...new Set(times.map(t => Math.max(0, Math.min(videoDuration - 0.08, Number(t) || 0))))];
  for (let i = 0; i < uniqueTimes.length; i++) {
    const time = uniqueTimes[i];
    await seekVideo(time);
    if (player.readyState < 2) await new Promise(r => player.addEventListener('loadeddata', r, { once: true }));
    const result = landmarker.detectForVideo(player, Math.max(i + 1, Math.round(time * 1000)));
    const faces = result.faceBlendshapes || [];
    let best = null;
    for (const face of faces) {
      const categories = face.categories || [];
      const smile = Math.max(getBlendScore(categories, 'mouthSmileLeft'), getBlendScore(categories, 'mouthSmileRight'));
      const jawOpen = getBlendScore(categories, 'jawOpen');
      const eyeWide = Math.max(getBlendScore(categories, 'eyeWideLeft'), getBlendScore(categories, 'eyeWideRight'));
      const browUp = getBlendScore(categories, 'browInnerUp');
      const surprise = Math.min(1, eyeWide * .5 + jawOpen * .3 + browUp * .2);
      let score = 38 + smile * 34 + jawOpen * 18 + eyeWide * 10;
      let category = 'REAKSI';
      let reason = 'petunjuk ekspresi wajah';
      if (eyeWide > .22 && jawOpen > .12 && surprise > .25) { category = 'KEJUTAN'; score = 48 + surprise * 45; reason = 'mata melebar + mulut terbuka'; }
      else if (smile > .28 && jawOpen > .12) { category = 'REAKSI'; score = 48 + smile * 34 + jawOpen * 18; reason = 'senyum + mulut terbuka'; }
      else if (smile > .34) { category = 'REAKSI'; score = 45 + smile * 42; reason = 'senyum terdeteksi'; }
      if (!best || score > best.score) best = { category, score: Math.min(96, score), reason };
    }
    if (best && best.score >= 50) cues.push({ time, ...best, faceCount: faces.length });
    setProgress(84 + ((i + 1) / uniqueTimes.length) * 15, `Visual kandidat: ${i + 1}/${uniqueTimes.length}`);
    await new Promise(r => setTimeout(r, 0));
  }
  try { await seekVideo(previousTime); } catch {}
  player.pause();
  return cues;
}

function rerankWithVisual(audioCandidates, visualSignals) {
  const merged = audioCandidates.map(item => {
    const visual = nearestVisualCue(item.anchorTime, visualSignals, 8);
    let raw = Number(item.score) || 0;
    let category = item.category;
    let reason = item.reason;
    if (visual) {
      raw += Math.max(0, visual.score - 45) * .28;
      reason += ` · visual: ${visual.reason}`;
      if (visual.category === 'KEJUTAN') category = 'KEJUTAN';
      else if (category === 'MENARIK' && visual.category === 'REAKSI') category = 'REAKSI';
    }
    return { ...item, category, reason, visual: Boolean(visual), rawScore: Math.min(100, raw) };
  });
  merged.sort((a,b) => b.rawScore - a.rawScore);
  const max = merged[0]?.rawScore ?? 0;
  const min = merged[merged.length - 1]?.rawScore ?? 0;
  return merged.map((item, i) => {
    // This is a relative ranking score: it ranks the candidates against each other.
    const normalized = max > min ? (item.rawScore - min) / (max - min) : 1;
    const rankBoost = i < 5 ? [96,94,92,90,88][i] : 60 + normalized * 24;
    return { ...item, score: Math.round(Math.max(55, Math.min(98, rankBoost))) };
  }).sort((a,b) => a.start - b.start).slice(0, 18);
}

function nearestVisualCue(anchor, cues, maxDistance = 10) {
  let best = null;
  for (const cue of cues || []) {
    const distance = Math.abs(cue.time - anchor);
    if (distance <= maxDistance && (!best || distance < best.distance)) best = { ...cue, distance };
  }
  return best;
}

function detectMoments(segments, duration, visualSignals = []) {
  const ordered = [...segments].sort((a, b) => a.start - b.start);
  const groups = [];

  // Whisper can return very short timestamp chunks; merge nearby chunks for context.
  for (const segment of ordered) {
    const previous = groups[groups.length - 1];
    if (previous && segment.start - previous.end <= 3.5 && segment.start - previous.start <= 22) {
      previous.end = Math.max(previous.end, segment.end);
      previous.text = `${previous.text} ${segment.text}`.trim();
    } else {
      groups.push({ start: segment.start, end: segment.end, text: segment.text });
    }
  }

  const candidates = [];
  for (const segment of groups) {
    const text = segment.text.trim();
    const lower = text.toLowerCase();
    if (!text) continue;

    const categoryHits = [];
    for (const [category, words] of Object.entries(KEYWORDS)) {
      const hits = words.filter((word) => lower.includes(word));
      if (hits.length) categoryHits.push({ category, hits });
    }

    const wordCount = lower.split(/\s+/).filter(Boolean).length;
    const punctuationBonus = (/[!?]/.test(text) ? 5 : 0) + (/\.\.\.|…/.test(text) ? 2 : 0);
    const expressionBonus = /(haha|hahaha|wkwk|aduh|astaga|wow|wah|waduh|ya ampun|serius)/i.test(text) ? 8 : 0;
    const contextBonus = /(karena|ternyata|akhirnya|bagaimana|kenapa|bayangkan|pertama|paling|berhasil|gagal)/i.test(text) ? 5 : 0;
    const lengthBonus = Math.min(10, Math.max(0, wordCount - 5) * 0.65);

    const primary = categoryHits[0];
    const category = primary?.category || 'MENARIK';
    const reason = primary ? primary.hits.slice(0, 3).join(', ') : 'konteks percakapan yang cukup lengkap';
    let score = primary ? 50 + primary.hits.length * 9 : 38;
    score += punctuationBonus + expressionBonus + contextBonus + lengthBonus;
    if (wordCount < 4) score -= 10;
    score = Math.max(25, Math.min(97, score));

    if (primary || (wordCount >= 7 && score >= 48)) {
      const start = Math.max(0, segment.start - 5);
      const end = Math.min(duration || segment.end + 10, Math.max(segment.end + 8, start + 12));
      const anchorTime = Math.max(start, Math.min(duration || end, (segment.start + segment.end) / 2));
      const visual = nearestVisualCue(anchorTime, visualSignals, 10);
      let combinedScore = score;
      let combinedReason = reason;
      let combinedCategory = category;
      if (visual) {
        combinedScore = Math.min(98, combinedScore + Math.round((visual.score - 35) * 0.22));
        combinedReason += ` · visual: ${visual.reason}`;
        if (visual.category === 'KEJUTAN' && combinedCategory !== 'LUCU') combinedCategory = 'KEJUTAN';
        else if (combinedCategory === 'MENARIK' && visual.category === 'REAKSI') combinedCategory = 'REAKSI';
      }
      candidates.push({
        id: `${combinedCategory}-${Math.round(start * 10)}-${candidates.length}`,
        start,
        end: Math.max(start + 3, Math.min(end, start + 55)),
        anchorTime: visual && visual.score > 65 ? visual.time : anchorTime,
        category: combinedCategory,
        score: combinedScore,
        text,
        reason: combinedReason,
        visual: Boolean(visual)
      });
    }
  }

  for (const cue of visualSignals || []) {
    const hasNearbyText = candidates.some((item) => Math.abs((item.anchorTime ?? (item.start + item.end) / 2) - cue.time) <= 7);
    if (hasNearbyText) continue;
    const start = Math.max(0, cue.time - 2);
    const end = Math.min(duration || cue.time + 2, cue.time + 3);
    candidates.push({
      id: `VIS-${Math.round(cue.time * 10)}-${candidates.length}`,
      start,
      end: Math.max(start + 1, end),
      anchorTime: cue.time,
      category: cue.category,
      score: Math.min(76, Math.round(cue.score * 0.78)),
      text: `Petunjuk visual: ${cue.reason}. Ini hanya sinyal ekspresi, bukan kepastian emosi.`,
      reason: `Ekspresi wajah pada ${cue.faceCount} wajah terdeteksi`,
      visual: true
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const item of candidates) {
    const itemAnchor = item.anchorTime ?? (item.start + item.end) / 2;
    const overlaps = chosen.some((other) => {
      const otherAnchor = other.anchorTime ?? (other.start + other.end) / 2;
      return Math.abs(itemAnchor - otherAnchor) < 10;
    });
    if (!overlaps) chosen.push(item);
    if (chosen.length >= 18) break;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

function categoryLabel(category) {
  const labels = {
    LUCU: 'Momen Lucu', HOOK: 'Pembuka Menarik', KEJUTAN: 'Momen Kejutan',
    EMOSIONAL: 'Momen Emosional', REAKSI: 'Reaksi Menarik',
    INSPIRATIF: 'Momen Inspiratif', MENARIK: 'Bagian Menarik', CERITA: 'Potongan Cerita'
  };
  return labels[category] || 'Momen Menarik';
}

function selectedClipDuration() {
  return Number($('clipDuration')?.value || 30);
}

function computeClipRange(anchorTime, requestedDuration) {
  const actualDuration = Math.min(Math.max(1, requestedDuration), videoDuration || requestedDuration);
  const anchor = Math.max(0, Math.min(videoDuration, Number(anchorTime) || 0));
  // Put a little more context before the peak, while keeping the AI cue inside the clip.
  const start = Math.max(0, Math.min(anchor - actualDuration * 0.42, videoDuration - actualDuration));
  return { start, end: Math.min(videoDuration, start + actualDuration), actualDuration };
}

function captionSegmentsForRange(start, end) {
  return transcriptSegments.filter((segment) => segment.end >= start && segment.start <= end);
}

function renderMoments() {
  $('momentCount').textContent = `${detectedMoments.length} momen`;
  $('addAllMomentsBtn').disabled = detectedMoments.length === 0 || !currentFile;
  if (!detectedMoments.length) {
    momentsList.className = 'empty-list';
    momentsList.textContent = 'Belum ada momen. Jalankan analisis audio + visual terlebih dahulu.';
    return;
  }
  momentsList.className = 'moment-list';
  momentsList.innerHTML = detectedMoments.map((moment, index) => `
    <article class="moment-card">
      <div class="moment-top"><span class="category-tag">${safeText(categoryLabel(moment.category))}</span><span class="score">Skor AI ${Math.round(moment.score)}/100 · ${moment.visual ? 'audio + visual' : 'audio'}</span></div>
      <p>${safeText(moment.text)}</p>
      <div class="moment-foot"><span class="moment-time">Petunjuk waktu dipilih AI · ${safeText(moment.reason)}</span><button class="btn btn-secondary" data-moment="${index}">+ Tambah & buat ${selectedClipDuration()} dtk</button></div>
    </article>`).join('');
  momentsList.querySelectorAll('[data-moment]').forEach((button) => button.addEventListener('click', () => {
    const moment = detectedMoments[Number(button.dataset.moment)];
    addMomentToQueue(moment, selectedClipDuration());
  }));
}

function renderTranscript() {
  $('copyTranscriptBtn').disabled = transcriptSegments.length === 0;
  if (!transcriptSegments.length) {
    transcriptList.className = 'transcript-list muted';
    transcriptList.textContent = 'Transkrip akan tampil setelah analisis selesai.';
    return;
  }
  transcriptList.className = 'transcript-list';
  transcriptList.innerHTML = transcriptSegments.map((segment) => `
    <div class="transcript-item"><span class="transcript-time">${formatTime(segment.start)}</span><span class="transcript-text">${safeText(segment.text)}</span></div>`).join('');
}

function renderQueue() {
  $('queueCount').textContent = `${clipQueue.length} klip`;
  if (!clipQueue.length) {
    queueList.className = 'empty-list';
    queueList.textContent = 'Pilih momen terbaik. Saat ditambahkan, klip langsung dibuat dan preview + tombol unduh muncul otomatis.';
    return;
  }
  queueList.className = 'queue-list';
  queueList.innerHTML = clipQueue.map((clip, index) => `
    <div class="queue-item queue-item-rich">
      <div class="clip-preview-wrap">
        ${clip.url ? `<video class="clip-preview" controls playsinline preload="metadata" src="${clip.url}"></video>` : `<div class="clip-preview pending"><span>AI sedang membuat klip…</span></div>`}
      </div>
      <div class="queue-description"><div class="moment-top"><strong>${safeText(clip.title)}</strong><span class="score">Skor AI ${Math.round(clip.score || 0)}/100</span></div><p>${safeText(categoryLabel(clip.category))} · ${clip.actualDuration || clip.durationRequested} detik · titik dipilih AI</p></div>
      <div class="queue-actions">
        <label class="queue-duration-label">Durasi<select data-duration="${index}" aria-label="Durasi klip ${index + 1}"><option value="15" ${clip.durationRequested === 15 ? 'selected' : ''}>15 dtk</option><option value="30" ${clip.durationRequested === 30 ? 'selected' : ''}>30 dtk</option><option value="60" ${clip.durationRequested === 60 ? 'selected' : ''}>1 menit</option></select></label>
        ${clip.url ? `<a class="download-link download-primary" href="${clip.url}" download="${safeText(clip.filename)}">⬇ Unduh video</a>` : `<button class="btn btn-primary queue-render" data-render="${index}" ${renderBusy ? 'disabled' : ''}>Buat video</button>`}
        <button class="btn btn-secondary" data-remove="${index}">Hapus</button>
      </div>
    </div>`).join('');
  queueList.querySelectorAll('[data-render]').forEach(btn => btn.addEventListener('click', () => renderClip(Number(btn.dataset.render))));
  queueList.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', () => {
    const i = Number(btn.dataset.remove); const clip = clipQueue[i]; if (clip?.url) URL.revokeObjectURL(clip.url); clipQueue.splice(i,1); renderQueue();
  }));
  queueList.querySelectorAll('[data-duration]').forEach(select => select.addEventListener('change', () => {
    const i = Number(select.dataset.duration); const clip = clipQueue[i]; if (!clip) return;
    if (clip.url) URL.revokeObjectURL(clip.url); clip.url = null; clip.filename = null;
    clip.durationRequested = Number(select.value);
    const range = computeClipRange(clip.anchorTime, clip.durationRequested);
    clip.start = range.start; clip.end = range.end; clip.actualDuration = range.actualDuration;
    clip.captionSegments = captionSegmentsForRange(clip.start, clip.end);
    renderQueue();
    renderClip(i);
  }));
}

function addMomentToQueue(moment, requestedDuration) {
  if (!moment || !currentFile) return;
  const anchorTime = Number.isFinite(moment.anchorTime) ? moment.anchorTime : (moment.start + moment.end) / 2;
  const range = computeClipRange(anchorTime, requestedDuration);
  const duplicate = clipQueue.some((item) => Math.abs(item.anchorTime - anchorTime) < 4 && item.durationRequested === requestedDuration);
  if (duplicate) {
    setStatus(renderStatus, 'Momen ini dengan durasi tersebut sudah ada di daftar.', 'error');
    return;
  }
  const number = clipQueue.length + 1;
  const title = `${categoryLabel(moment.category)} #${String(number).padStart(2, '0')}`;
  const clip = {
    title, category: moment.category, score: moment.score, anchorTime,
    start: range.start, end: range.end, durationRequested: Number(requestedDuration),
    actualDuration: range.actualDuration, caption: moment.text || '',
    captionSegments: captionSegmentsForRange(range.start, range.end), url: null, filename: null
  };
  clipQueue.push(clip);
  renderQueue();
  setStatus(renderStatus, `“${title}” ditambahkan. AI langsung membuat preview video…`, 'success');
  const index = clipQueue.indexOf(clip);
  if (!renderBusy) renderClip(index);
}

function addBestMomentsToQueue() {
  const topMoments = [...detectedMoments].sort((a, b) => b.score - a.score).slice(0, 10);
  let added = 0;
  for (const moment of topMoments) {
    const before = clipQueue.length;
    addMomentToQueue(moment, selectedClipDuration());
    if (clipQueue.length > before) added++;
  }
  setStatus(renderStatus, `${added} momen terbaik dimasukkan ke daftar klip.`, added ? 'success' : '');
}

analyzeBtn.addEventListener('click', transcribeVideo);
analyzeTextBtn.addEventListener('click', async () => {
  const text = $('manualTranscript').value.trim();
  if (!text) {
    setStatus(analysisStatus, 'Tempel transkrip terlebih dahulu.', 'error');
    return;
  }
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const approxPart = videoDuration > 0 ? videoDuration / lines.length : 15;
  transcriptSegments = lines.map((line, index) => ({ start: index * approxPart, end: (index + 1) * approxPart, text: line }));
  const audioCandidates = detectMoments(transcriptSegments, videoDuration || lines.length * approxPart, []);
  visualCues = await analyzeVisualCandidateFrames(audioCandidates.slice(0, 28).map(m => m.anchorTime)).catch((error) => { console.warn(error); return []; });
  detectedMoments = rerankWithVisual(audioCandidates, visualCues);
  renderTranscript();
  renderMoments();
  setStatus(analysisStatus, 'Transkrip yang ditempel dianalisis. Timestamp baris merupakan perkiraan merata, bukan hasil pengenalan audio.', 'success');
});

$('addAllMomentsBtn').addEventListener('click', addBestMomentsToQueue);
$('clipDuration').addEventListener('change', renderMoments);

$('copyTranscriptBtn').addEventListener('click', async () => {
  const text = transcriptSegments.map((segment) => `[${formatTime(segment.start)}] ${segment.text}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    setStatus(analysisStatus, 'Transkrip disalin.', 'success');
  } catch {
    setStatus(analysisStatus, 'Browser tidak mengizinkan akses clipboard.', 'error');
  }
});

function drawVideoFrame(context, video, canvas, aspect) {
  const sourceWidth = video.videoWidth, sourceHeight = video.videoHeight;
  if (!sourceWidth || !sourceHeight) return;
  context.fillStyle = '#000'; context.fillRect(0,0,canvas.width,canvas.height);
  if (aspect === 'gaming') {
    // Keep the whole gameplay frame so the game and facecam overlay are not cut off.
    const scale = Math.min(canvas.width / sourceWidth, canvas.height / sourceHeight);
    const dw = sourceWidth * scale, dh = sourceHeight * scale;
    const dx = (canvas.width - dw) / 2, dy = (canvas.height - dh) / 2;
    context.save();
    context.filter = 'blur(28px) brightness(.45)';
    context.drawImage(video, 0, 0, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    context.filter = 'none';
    context.drawImage(video, 0, 0, sourceWidth, sourceHeight, dx, dy, dw, dh);
    context.restore();
    return;
  }
  let sx=0,sy=0,sw=sourceWidth,sh=sourceHeight;
  if (aspect === 'vertical') {
    const ratio=9/16, sourceRatio=sourceWidth/sourceHeight;
    if (sourceRatio > ratio) { sw=sourceHeight*ratio; sx=(sourceWidth-sw)/2; }
    else { sh=sourceWidth/ratio; sy=(sourceHeight-sh)/2; }
  }
  context.drawImage(video,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
}

function drawCaption(context, text, width, height) {
  if (!text) return;
  const maxWidth = width * 0.86;
  const fontName = $('captionFont')?.value || 'Poppins';
  const style = $('captionStyle')?.value || 'box';
  const sizeChoice = $('captionSize')?.value || 'medium';
  const colorChoice = $('captionColor')?.value || 'white';
  const sizeFactor = { small: 0.034, medium: 0.045, large: 0.056 }[sizeChoice] || 0.045;
  const fontSize = Math.max(17, Math.round(width * sizeFactor));
  const color = { white: '#ffffff', yellow: '#ffe45e', cyan: '#8fe7ff' }[colorChoice] || '#ffffff';
  context.save();
  context.font = `800 ${fontSize}px "${fontName}", Arial, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (context.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 2);
  const lineHeight = fontSize * 1.22;
  const boxHeight = shown.length * lineHeight + 24;
  const y = height - boxHeight - height * 0.075;
  if (style === 'box') {
    context.fillStyle = 'rgba(0,0,0,.72)';
    roundRect(context, width * 0.055, y, width * 0.89, boxHeight, 15);
    context.fill();
  }
  shown.forEach((textLine, index) => {
    const textY = y + 12 + lineHeight * (index + 0.5);
    if (style === 'outline') {
      context.lineJoin = 'round';
      context.lineWidth = Math.max(3, fontSize * 0.15);
      context.strokeStyle = 'rgba(0,0,0,.95)';
      context.strokeText(textLine, width / 2, textY, maxWidth);
      context.fillStyle = color;
      context.fillText(textLine, width / 2, textY, maxWidth);
    } else if (style === 'highlight') {
      context.shadowColor = 'rgba(0,0,0,.9)';
      context.shadowBlur = 8;
      context.shadowOffsetY = 3;
      context.fillStyle = '#ffe45e';
      context.fillText(textLine, width / 2, textY, maxWidth);
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
    } else if (style === 'clean') {
      context.shadowColor = 'rgba(0,0,0,.95)';
      context.shadowBlur = 9;
      context.shadowOffsetY = 3;
      context.fillStyle = color;
      context.fillText(textLine, width / 2, textY, maxWidth);
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
    } else {
      context.fillStyle = color;
      context.fillText(textLine, width / 2, textY, maxWidth);
    }
  });
  context.restore();
}

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}


async function transcribeClipCaptions(start, end) {
  if (!currentFile || end <= start) return [];
  const transcriber = await getTranscriber();
  await ensureAudioGraph();
  const wasTranscribing = isTranscribing;
  isTranscribing = true;
  try {
    const captured = await captureAudioWindow(start, end - start, audioContext.sampleRate);
    if (!captured.audio.length) return [];
    const audio = resampleTo16k(captured.audio, audioContext.sampleRate);
    const options = { sampling_rate: 16000, task: 'transcribe', return_timestamps: true };
    const language = $('language').value;
    if (language !== 'auto') options.language = language;
    const result = await transcriber(audio, options);
    const out = [];
    const chunks = Array.isArray(result?.chunks) ? result.chunks : [];
    for (const c of chunks) {
      const text = (c.text || '').trim();
      if (!text) continue;
      const ts = Array.isArray(c.timestamp) ? c.timestamp : [0, captured.duration];
      const a = Number.isFinite(ts[0]) ? ts[0] : 0;
      const b = Number.isFinite(ts[1]) ? ts[1] : captured.duration;
      out.push({ start: start + Math.max(0,a), end: start + Math.max(a,b), text });
    }
    if (!out.length && result?.text) out.push({ start, end, text: result.text.trim() });
    return out;
  } finally { isTranscribing = wasTranscribing; }
}

async function renderClip(index) {
  if (renderBusy) return;
  const clip = clipQueue[index];
  if (!clip || !currentFile) return;
  if (typeof player.captureStream !== 'function') {
    setStatus(renderStatus, 'Browser ini belum mendukung perekaman video langsung. Gunakan Chrome atau Edge terbaru.', 'error');
    return;
  }
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    setStatus(renderStatus, 'Browser ini tidak mendukung MediaRecorder atau Canvas Capture.', 'error');
    return;
  }
  renderBusy = true;
  renderQueue();
  setStatus(renderStatus, `Membuat “${clip.title}” berdurasi ${clip.actualDuration || clip.durationRequested} detik… jangan tutup tab.`, '');
  const previousTime = player.currentTime;
  const previousVolume = player.volume;
  const aspect = $('aspect').value;
  const subtitleEnabled = $('burnCaption').checked;
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  if (aspect === 'vertical' || aspect === 'gaming') {
    canvas.width = 720;
    canvas.height = 1280;
  } else {
    const scale = Math.min(1, 1280 / Math.max(player.videoWidth, player.videoHeight));
    canvas.width = Math.max(2, Math.floor(player.videoWidth * scale / 2) * 2);
    canvas.height = Math.max(2, Math.floor(player.videoHeight * scale / 2) * 2);
  }
  const context = canvas.getContext('2d');
  const canvasStream = canvas.captureStream(30);
  let exportStream = null;
  let recorder = null;
  let sourceCapture = null;
  let drawRequest = 0;
  const chunks = [];
  try {
    if ($('burnCaption').checked) {
      try {
        clip.captionSegments = await transcribeClipCaptions(clip.start, clip.end);
      } catch (captionError) {
        console.warn('Subtitle khusus klip gagal, memakai transkrip kandidat:', captionError);
      }
    }
    await seekVideo(clip.start);
    player.volume = 0;
    // Capture the original media audio directly from the video element for a more stable soundtrack.
    sourceCapture = typeof player.captureStream === 'function' ? player.captureStream() : null;
    const audioTracks = sourceCapture?.getAudioTracks() || [];
    if (!audioTracks.length) throw new Error('Audio asli tidak tersedia pada video sumber.');
    exportStream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
    const mimeCandidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mimeType = mimeCandidates.find((type) => MediaRecorder.isTypeSupported(type));
    recorder = mimeType ? new MediaRecorder(exportStream, { mimeType, videoBitsPerSecond: 6500000, audioBitsPerSecond: 160000 }) : new MediaRecorder(exportStream);
    const recordingDone = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = (event) => reject(event.error || new Error('Perekaman klip gagal.'));
      recorder.onstop = () => resolve();
    });
    const draw = () => {
      drawVideoFrame(context, player, canvas, aspect);
      if (subtitleEnabled) {
        const activeCaption = (clip.captionSegments || []).find((segment) => player.currentTime >= segment.start && player.currentTime <= segment.end);
        const subtitleText = activeCaption?.text || (!clip.captionSegments?.length ? clip.caption : '');
        if (subtitleText) drawCaption(context, subtitleText, canvas.width, canvas.height);
      }
      if (player.currentTime >= clip.end || player.ended) {
        player.pause();
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      drawRequest = requestAnimationFrame(draw);
    };
    recorder.start(500);
    await player.play();
    draw();
    await recordingDone;
    cancelAnimationFrame(drawRequest);
    const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
    if (!blob.size) throw new Error('File hasil kosong. Coba lagi dengan rentang yang lebih pendek.');
    const url = URL.createObjectURL(blob);
    const safeCategory = String(clip.title || 'clip').normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();
    const filename = `AI-CLIP_${String(index + 1).padStart(2, '0')}_${safeCategory || 'clip'}.webm`;
    clip.url = url;
    clip.filename = filename;
    renderQueue();
    setStatus(renderStatus, `Klip selesai dibuat (${fileSize(blob.size)}). Klik “Unduh WebM”.`, 'success');
  } catch (error) {
    console.error(error);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    setStatus(renderStatus, `Ekspor gagal: ${error.message || error}`, 'error');
  } finally {
    cancelAnimationFrame(drawRequest);
    player.pause();
    if (exportStream) exportStream.getTracks().forEach((track) => { if (!audioTracksContains(track)) track.stop(); });
    if (sourceCapture) sourceCapture.getTracks().forEach(track => track.stop());
    canvasStream.getTracks().forEach((track) => track.stop());
    player.volume = previousVolume;
    try { await seekVideo(Math.min(previousTime, videoDuration)); } catch { /* video may have been cleared */ }
    renderBusy = false;
    renderQueue();
  }
}

function audioTracksContains(track) {
  return audioDestination?.stream.getAudioTracks().includes(track) || false;
}

window.addEventListener('beforeunload', () => {
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  for (const clip of clipQueue) if (clip.url) URL.revokeObjectURL(clip.url);
});

const $ = s => document.querySelector(s);
const videoInput = $('#videoInput'), dropZone = $('#dropZone'), workspace = $('#workspace');
const previewVideo = $('#previewVideo');
let sourceFile = null, sourceURL = null, selectedMoment = null, clipDuration = 30, scanBusy = false, generatedURL = null, activeFilter = 'all';
const state = { moments: [], allMoments: [] };

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const fmt=sec=>{sec=Math.max(0,Math.floor(sec||0));const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return h?`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(window.__toast);window.__toast=setTimeout(()=>el.classList.remove('show'),2600)}
function escapeHTML(s){return String(s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function updateProgress(p,msg){$('#scanPercent').textContent=Math.round(p)+'%';$('#progressBar').style.width=Math.round(p)+'%';$('#scanMessage').textContent=msg}

function captionFor(m){
  const desc={
    'Jumpscare + Reaction':'Kejadian mengejutkan memicu reaksi pemain yang kuat. Build-up dan reaksinya dipertahankan agar konteks tetap terasa.',
    'Reaction / Emotion':'Perubahan emosi atau reaksi pemain menjadi pusat momen ini.',
    'Funny / Punchline':'Ucapan atau kejadian pada bagian ini berpotensi menjadi punchline yang kuat.',
    'Chase / Danger':'Situasi berbahaya atau pengejaran membuat tensi momen ini meningkat.',
    'Surprise / Event':'Ada perubahan visual atau kejadian mendadak yang membuat bagian ini menonjol.',
    'Story / Context':'Bagian ini memiliki konteks kejadian yang lebih kuat dibanding gameplay biasa.'
  };return desc[m.category]||desc['Surprise / Event'];
}
function hashtags(m){
  const base=['#gaming','#shorts','#tiktokgaming','#reels'];
  if(/jumpscare|surprise/i.test(m.category))base.push('#jumpscare','#gamehoror');
  else if(/funny|reaction/i.test(m.category))base.push('#lucu','#gamingreaction');
  else if(/chase|danger/i.test(m.category))base.push('#horror','#gaming');
  return [...new Set(base)].join(' ');
}
function classifyMoment(s){
  // Heuristik berbasis sinyal yang benar-benar tersedia di browser.
  // Jumpscare/surprise/panic/chase/death bisa diperkirakan dari audio+visual.
  // Marah/lucu tidak diklaim sebagai emotion-AI; tanpa ASR/model emosi, hasilnya tetap kandidat heuristik.
  if(s.audioJump>.38 && s.visualJump>.18) return 'Jumpscare';
  if(s.audioJump>.25 && s.event>.42) return 'Terkejut';
  if(s.audio>.52 && s.build>.48) return 'Panik';
  if(s.motion>.45 && s.build>.35) return 'Dikejar';
  if(s.event>.48 && s.audio<.16) return 'Mati / Gagal';
  if(s.audio>.42 && s.audioJump>.16) return 'Reaksi Emosi';
  if(s.novelty>.45) return 'Kejadian Mengejutkan';
  return 'Gameplay Menarik';
}
function categoryKey(cat){
  return ({'Jumpscare':'jumpscare','Terkejut':'surprise','Panik':'panic','Dikejar':'chase','Mati / Gagal':'death','Reaksi Emosi':'angry','Kejadian Mengejutkan':'surprise','Gameplay Menarik':'funny'})[cat]||'all';
}
function categoryScore(s,key){
  const vals={
    jumpscare:s.audioJump*.55+s.visualJump*.35+s.event*.1,
    surprise:s.event*.55+s.audioJump*.25+s.novelty*.2,
    panic:s.audio*.5+s.build*.3+s.audioJump*.2,
    chase:s.motion*.55+s.build*.25+s.event*.2,
    death:s.event*.45+(s.audioJump*.25)+(1-s.audio)*.15+s.visualJump*.15,
    angry:s.audio*.4+s.audioJump*.25+s.build*.2+s.event*.15,
    funny:s.audioJump*.2+s.novelty*.3+s.reaction*.3+s.event*.2
  }; return clamp((vals[key]||s.score/100)*100,0,100);
}
function scoreCategory(s){return classifyMoment(s)}

$('#chooseBtn').onclick=()=>videoInput.click();
$('#changeVideoBtn').onclick=()=>videoInput.click();
videoInput.onchange=e=>{if(e.target.files[0])loadVideo(e.target.files[0])};
['dragenter','dragover'].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.add('drag')}));
['dragleave','drop'].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.remove('drag')}));
dropZone.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f?.type.startsWith('video/'))loadVideo(f);else toast('Pilih file video yang valid.')});

function loadVideo(file){
  sourceFile=file;if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(file);
  $('#fileName').textContent=file.name;$('#sizeLabel').textContent=(file.size/1024/1024).toFixed(1)+' MB';workspace.classList.remove('hidden');dropZone.classList.add('hidden');
  const v=document.createElement('video');v.preload='metadata';v.src=sourceURL;v.onloadedmetadata=()=>{$('#durationLabel').textContent=fmt(v.duration);$('#resolutionLabel').textContent=`${v.videoWidth}×${v.videoHeight}`;previewVideo.src=sourceURL;previewVideo.load()};
  $('#resultsSection').classList.add('hidden');state.moments=[];state.allMoments=[];selectedMoment=null;activeFilter='all';document.querySelectorAll('#momentFilters button').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all')); $('#makeClipBtn').disabled=true;$('#downloadBtn').classList.add('hidden');$('#captionCard').innerHTML='<div class="caption-empty">Jalankan Smart Scan untuk menemukan momen.</div>';$('#scanTitle').textContent='Siap mencari momen';$('#scanMessage').textContent='Klik mulai untuk memindai video.';updateProgress(0,'Klik mulai untuk memindai video.');toast('Video siap dianalisis.');window.scrollTo({top:workspace.offsetTop-80,behavior:'smooth'});
}

function seek(v,t){return new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve()};const err=()=>{cleanup();reject(v.error||new Error('Seek gagal'))};const cleanup=()=>{v.removeEventListener('seeked',done);v.removeEventListener('error',err)};v.addEventListener('seeked',done,{once:true});v.addEventListener('error',err,{once:true});v.currentTime=clamp(t,0,Math.max(0,v.duration-.05))})}
function getVideoInfo(url){return new Promise((resolve,reject)=>{const v=document.createElement('video');v.preload='metadata';v.muted=true;v.src=url;v.onloadedmetadata=()=>resolve(v);v.onerror=reject})}

async function sampleAudio(video,t,analyser,ac){
  try{
    await seek(video,t);video.muted=false;video.volume=0;await video.play();
    const started=performance.now();let peak=0,sum=0,n=0;const buf=new Uint8Array(analyser.fftSize);
    while(performance.now()-started<170){analyser.getByteTimeDomainData(buf);let rms=0;for(let i=0;i<buf.length;i++){const x=(buf[i]-128)/128;rms+=x*x}rms=Math.sqrt(rms/buf.length);peak=Math.max(peak,rms);sum+=rms;n++;await wait(20)}
    video.pause();return clamp((peak*.75+(n?sum/n:0)*.25)*2.2,0,1);
  }catch{return 0}
}

function frameMetrics(data,prev){
  let sum=0,diff=0,brightPixels=0;const vals=[];
  for(let p=0;p<data.length;p+=16){const r=data[p],g=data[p+1],b=data[p+2],lum=(r+g+b)/765;sum+=lum;vals.push(lum);if(lum>.78)brightPixels++;if(prev)diff+=Math.abs(lum-prev[p/16]);}
  const count=vals.length;return {brightness:sum/count,motion:prev?clamp(diff/count*3,0,1):0,flash:brightPixels/count,vals};
}

function detectCandidates(samples,duration){
  const out=[];
  for(let i=0;i<samples.length;i++){
    const s=samples[i], prev=samples[i-1], next=samples[i+1];
    const audioJump=prev?Math.max(0,s.audio-prev.audio):s.audio;
    const visualJump=prev?Math.max(0,s.motion-(prev.motion||0)):s.motion;
    const build=prev?clamp((prev.audio+s.audio)*.5 + (prev.motion+s.motion)*.25,0,1):0;
    const reaction=Math.max(s.audio,audioJump*1.35,s.motion*1.1);
    const event=clamp(s.motion*.55+audioJump*.25+Math.max(0,s.flash-.55)*.4,0,1);
    const novelty=clamp(visualJump*.55+audioJump*.45,0,1);
    const quietPenalty=(s.motion<.06&&s.audio<.08)?0.35:0;
    const repetitive=(prev&&next)?clamp(1-Math.abs(next.motion-prev.motion),0,1):0;
    let score=20+reaction*30+event*20+novelty*12+build*8+(s.audio>0.25?5:0)-quietPenalty*22-repetitive*4;
    // Give an isolated audio/visual spike more weight, but keep the result diverse.
    if(s.audio>0.55&&s.motion>0.35)score+=12;
    if(audioJump>0.25&&s.audio>0.3)score+=8;
    score=Math.round(clamp(score,0,100));
    out.push({...s,score,signals:{reaction,event,build,novelty,audioJump,visualJump}});
  }
  out.sort((a,b)=>b.score-a.score);return out;
}

function makeWindow(c,samples,duration){
  // AI menentukan durasi dari kepadatan sinyal di sekitar event.
  // Minimum 8 detik, maksimum 120 detik. Tidak dipaksa 15/30/60 detik.
  const idx=Math.max(0,samples.findIndex(x=>Math.abs(x.time-c.time)<0.001));
  const localSignal=x=>clamp(x.audio*.42+x.motion*.22+x.brightness*.03+x.flash*.08,0,1);
  const interesting=x=>localSignal(x)>.24;
  let left=idx, right=idx;
  while(left>0 && (idx-left)<Math.ceil(120/Math.max(1,samples[1]?.time-samples[0]?.time))){
    const x=samples[left-1];
    if(interesting(x)) left--;
    else if((idx-left)<2) left--;
    else break;
  }
  while(right<samples.length-1 && (right-idx)<Math.ceil(120/Math.max(1,samples[1]?.time-samples[0]?.time))){
    const x=samples[right+1];
    if(interesting(x)) right++;
    else if((right-idx)<2) right++;
    else break;
  }
  let start=Math.max(0,samples[left].time-1.5);
  let end=Math.min(duration,samples[right].time+Math.max(3,Math.min(8,(samples[right]?.audio||0)*6)));
  let len=end-start;
  if(len<8){const pad=(8-len)/2;start=Math.max(0,start-pad);end=Math.min(duration,end+pad);len=end-start;}
  if(len>120){
    const center=clamp(c.time,start,end);start=Math.max(0,center-60);end=Math.min(duration,start+120);start=Math.max(0,end-120);len=end-start;
  }
  return {start,duration:len,sourceDuration:len,autoDuration:true};
}
function chooseAdaptiveWindow(c,samples,duration){
  const w=makeWindow(c,samples,duration);
  // Sedikit prefer build-up sebelum event utama.
  const targetStart=Math.max(0,c.time-Math.min(18,w.duration*.45));
  if(targetStart<w.start && c.signals?.build>.38){
    const end=w.start+w.duration;
    w.start=targetStart;w.duration=Math.min(120,end-targetStart);w.sourceDuration=w.duration;
  }
  return w;
}

async function scanVideo(){
  if(!sourceURL||scanBusy)return;scanBusy=true;$('#scanBtn').disabled=true;$('#scanBtn').textContent='⏳ Sedang menganalisis...';$('#scanTitle').textContent='AI Smart Scan berjalan';$('#resultsSection').classList.remove('hidden');$('#momentGrid').innerHTML='';$('#topResult').innerHTML='';
  try{
    const v=await getVideoInfo(sourceURL),duration=v.duration;
    // Adaptive interval: enough coverage for long videos without frame-by-frame decoding.
    const step=duration>7200?15:duration>3600?12:duration>1800?10:duration>900?8:duration>300?6:4;
    const total=Math.ceil(duration/step);const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});canvas.width=320;canvas.height=180;
    const audioV=document.createElement('video');audioV.src=sourceURL;audioV.preload='auto';audioV.playsInline=true;audioV.crossOrigin='anonymous';audioV.muted=true;
    let ac=null,analyser=null,audioReady=false;try{ac=new AudioContext();const src=ac.createMediaElementSource(audioV);analyser=ac.createAnalyser();analyser.fftSize=512;src.connect(analyser);analyser.connect(ac.destination);audioReady=true}catch(e){audioReady=false}
    let prev=null;const samples=[];
    for(let i=0;i<total;i++){
      const t=Math.min(Math.max(0,duration-.08),i*step);await seek(v,t);ctx.drawImage(v,0,0,320,180);const fm=frameMetrics(ctx.getImageData(0,0,320,180).data,prev);prev=fm.vals;
      let audio=0;if(audioReady){if(ac.state==='suspended')await ac.resume();audio=await sampleAudio(audioV,t,analyser,ac)}
      samples.push({time:t,...fm,audio});
      const pct=20+((i+1)/total)*60;updateProgress(pct,`Analyzing video + audio: ${fmt(t)} / ${fmt(duration)}`);await wait(3);
    }
    if(ac)try{await ac.close()}catch{}
    updateProgress(84,'Ranking kandidat terbaik...');await wait(20);
    let candidates=detectCandidates(samples,duration);
    const picked=[];const minGap=24;
    for(const c of candidates){if(picked.every(x=>Math.abs(x.time-c.time)>minGap)){const w=chooseAdaptiveWindow(c,samples,duration);const cat=classifyMoment(c);picked.push({...c,...w,category:cat,title:cat,categoryKey:categoryKey(cat)});if(picked.length>=8)break}}
    picked.sort((a,b)=>b.score-a.score);state.allMoments=picked;state.moments=picked;updateProgress(92,'Membuat penjelasan momen...');
    state.moments.forEach((m,i)=>m.title=`${m.category} #${i+1}`);
    updateProgress(100,'Analisis selesai. Momen terbaik siap ditampilkan.');await wait(150);renderResults();
  }catch(err){console.error(err);toast('Smart Scan gagal: '+(err.message||'browser tidak dapat membaca video ini.'));$('#scanMessage').textContent='Scan gagal. Coba video lain atau browser Chromium terbaru.'}
  finally{scanBusy=false;$('#scanBtn').disabled=false;$('#scanBtn').textContent='↻ Scan Lagi'}
}

function renderResults(){
  const all=state.allMoments.length?state.allMoments:state.moments;
  const m=activeFilter==='all'?all:all.filter(x=>x.categoryKey===activeFilter);
  state.moments=m;
  $('#resultCount').textContent=`${m.length} momen`;
  $('#resultSummary').textContent=m.length?`Menampilkan kandidat ${activeFilter==='all'?'semua jenis':activeFilter}. Skor menggabungkan audio, visual, build-up, kejutan, reaksi, dan penalti bagian monoton.`:'Tidak ada kandidat kuat untuk jenis momen ini.';
  if(!m.length){$('#topResult').innerHTML='<div class="caption-empty" style="padding:30px">Belum menemukan kandidat yang cukup kuat.</div>';$('#momentGrid').innerHTML='';return}

  // Penting: kartu hasil TIDAK lagi membuat video/canvas playback sendiri.
  // Semua playback dikendalikan oleh satu elemen <video> native di Clip Studio.
  // Ini mencegah banyak MediaStream/video tersembunyi membuat browser macet.
  const top=m[0];
  $('#topResult').innerHTML=`<div class="top-inner"><div class="top-video"><canvas id="topCanvas" width="540" height="960"></canvas><div class="render-badge">9:16 · AI CUT</div></div><div class="top-info"><div class="score">${top.score}<small>/100</small></div><span class="tag">${escapeHTML(top.category)}</span><h3>${escapeHTML(top.title)}</h3><p>${escapeHTML(captionFor(top))}</p><p><b>${fmt(top.start)} → ${fmt(top.start+top.duration)}</b> · <b>${Math.round(top.duration)} detik</b></p><p class="reason"><b>Kenapa dipilih:</b> ${reasonFor(top)}</p><div class="mini-actions"><button class="primary" data-select-top>▶ Play & Pilih</button><button class="secondary" data-top-clip>✂ Download Klip</button></div></div></div>`;

  $('#momentGrid').innerHTML=m.slice(1).map((x,i)=>`<article class="moment-card" data-card-index="${i}"><div class="thumb rendered-thumb"><canvas class="moment-canvas" width="360" height="640"></canvas><div class="rating">⭐ ${x.score}</div></div><div class="moment-body"><h3>${escapeHTML(x.title)}</h3><p>${fmt(x.start)} → ${fmt(x.start+x.duration)} · ${Math.round(x.duration)} detik · 9:16</p><p class="moment-reason">${escapeHTML(reasonFor(x))}</p><div class="card-caption">${escapeHTML(captionFor(x))}</div><div class="card-hashtags">${escapeHTML(hashtags(x))}</div><div class="card-status"></div><div class="moment-actions"><button type="button" class="small-btn" data-play="${i}">▶ Play</button><button type="button" class="small-btn" data-stop="${i}">■ Stop</button><button type="button" class="small-btn download-card" data-clip="${i}">↓ Download</button></div></div></article>`).join('');

  // Buat thumbnail statis saja. Tidak ada playback/MediaRecorder di kartu.
  drawStaticThumbnails(m);

  $('[data-select-top]').onclick=()=>selectMoment(top,true);
  $('[data-top-clip]').onclick=()=>{selectMoment(top,true);makeClip();};

  $('#momentGrid').querySelectorAll('[data-play]').forEach(btn=>btn.addEventListener('click',()=>{
    const idx=Number(btn.dataset.play)+1;
    selectMoment(m[idx],true);
    playSelectedMoment();
  }));
  $('#momentGrid').querySelectorAll('[data-stop]').forEach(btn=>btn.addEventListener('click',()=>stopSelectedMoment()));
  $('#momentGrid').querySelectorAll('[data-clip]').forEach(btn=>btn.addEventListener('click',async()=>{
    const idx=Number(btn.dataset.clip)+1;
    const mm=m[idx];
    selectMoment(mm,false);
    await makeClip();
  }));

  selectMoment(top,false);
}

async function drawStaticThumbnails(moments){
  const shared=getSharedSourcePreviewVideo();
  try{await ensureVideoReady(shared);if(!facecamRegion)try{facecamRegion=await detectFacecamRegion(shared)}catch{facecamRegion=null;} }catch{return}
  const items=moments.map((m,i)=>({m,i,canvas:i===0?document.getElementById('topCanvas'):document.querySelector(`[data-card-index="${i-1}"] .moment-canvas`)}));
  for(const item of items){
    if(!item.canvas)continue;
    try{await seek(shared,item.m.start);const ctx=item.canvas.getContext('2d',{alpha:false});drawVertical(ctx,shared,item.canvas.width,item.canvas.height);}catch{}
    await wait(8);
  }
}

const renderedClipCache = new Map();
function getSharedSourcePreviewVideo(){
  if(sharedSourcePreviewVideo && sharedSourcePreviewVideo.src===sourceURL)return sharedSourcePreviewVideo;
  sharedSourcePreviewVideo=document.createElement('video');
  sharedSourcePreviewVideo.src=sourceURL;
  sharedSourcePreviewVideo.preload='auto';
  sharedSourcePreviewVideo.muted=false;
  sharedSourcePreviewVideo.volume=1;
  sharedSourcePreviewVideo.playsInline=true;
  return sharedSourcePreviewVideo;
}
let sharedSourcePreviewVideo=null;

function setupNativeMomentPreview(m){
  stopSelectedMoment();
  if(previewVideo.__clipTimeHandler) previewVideo.removeEventListener('timeupdate',previewVideo.__clipTimeHandler);
  previewVideo.src=sourceURL;
  previewVideo.controls=true;
  previewVideo.playsInline=true;
  previewVideo.muted=false;
  previewVideo.volume=1;
  previewVideo.classList.add('vertical-preview');
  const start=clamp(m.start,0,Math.max(0,(previewVideo.duration||999999)-.05));
  const end=start+Math.min(120,Math.max(.5,m.duration||30));
  const onTime=()=>{
    if(previewVideo.currentTime>=end-.05){previewVideo.pause();previewVideo.currentTime=start;previewVideo.removeEventListener('timeupdate',onTime);}
  };
  previewVideo.addEventListener('loadedmetadata',()=>{try{previewVideo.currentTime=start}catch{}},{once:true});
  previewVideo.__clipTimeHandler=onTime;
  previewVideo.addEventListener('timeupdate',onTime);
  previewVideo.dataset.clipStart=String(start);
  previewVideo.dataset.clipEnd=String(end);
}
function playSelectedMoment(){
  if(!selectedMoment||!sourceURL)return;
  const start=Number(previewVideo.dataset.clipStart||selectedMoment.start);
  const end=Number(previewVideo.dataset.clipEnd||start+selectedMoment.duration);
  if(Math.abs(previewVideo.currentTime-start)>0.2 || previewVideo.currentTime>=end-.05)previewVideo.currentTime=start;
  const startPlayback=()=>previewVideo.play().catch(()=>toast('Browser menolak playback. Tekan Play lagi pada video.'));
  if(previewVideo.readyState>=2) startPlayback(); else previewVideo.addEventListener('loadeddata',startPlayback,{once:true});
}
function stopSelectedMoment(){try{previewVideo.pause()}catch{};}

function selectMoment(m,autoplay=false){
  selectedMoment={...m,duration:m.sourceDuration||m.duration};
  $('#previewOverlay').textContent=`${selectedMoment.title} · ⭐ ${selectedMoment.score}/100 · ${fmt(selectedMoment.start)} · ${Math.round(selectedMoment.duration)} detik · 9:16`;
  $('#selectedInfo').innerHTML=`<b>${escapeHTML(selectedMoment.title)}</b><br>⭐ ${selectedMoment.score}/100 · ${escapeHTML(selectedMoment.category)}<br>${fmt(selectedMoment.start)} → ${fmt(selectedMoment.start+selectedMoment.duration)} · <b>${Math.round(selectedMoment.duration)} detik</b><br><small>${escapeHTML(reasonFor(selectedMoment))}</small>`;
  $('#makeClipBtn').disabled=false;
  $('#captionCard').innerHTML=`<div class="caption-title">${escapeHTML(selectedMoment.title)} · ⭐ ${selectedMoment.score}/100</div><div class="caption-text">${escapeHTML(captionFor(selectedMoment))}</div><div class="hashtags">${hashtags(selectedMoment)}</div>`;
  setupNativeMomentPreview(selectedMoment);
  if(autoplay)playSelectedMoment();
}

document.querySelectorAll('#momentFilters button').forEach(btn=>btn.onclick=()=>{activeFilter=btn.dataset.filter;document.querySelectorAll('#momentFilters button').forEach(b=>b.classList.toggle('active',b===btn));if(state.allMoments.length)renderResults()});
$('#scanBtn').onclick=scanVideo;

// Preview utama memakai elemen video native. Tidak ada canvas playback atau video sementara.
previewVideo.addEventListener('loadedmetadata',()=>{
  if(selectedMoment){try{previewVideo.currentTime=selectedMoment.start}catch{}}
});

$('#makeClipBtn').onclick=makeClip;

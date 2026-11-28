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
  if(!m.length){$('#topResult').innerHTML='<div class="caption-empty" style="padding:30px">Belum menemukan kandidat yang cukup kuat.</div>';return}
  const top=m[0];$('#topResult').innerHTML=`<div class="top-inner"><div class="top-video"><canvas id="topCanvas" width="540" height="960"></canvas><div class="render-badge">9:16 · AI CUT</div></div><div class="top-info"><div class="score">${top.score}<small>/100</small></div><span class="tag">${escapeHTML(top.category)}</span><h3>${escapeHTML(top.title)}</h3><p>${escapeHTML(captionFor(top))}</p><p><b>${fmt(top.start)} → ${fmt(top.start+top.duration)}</b> · <b>${Math.round(top.duration)} detik</b></p><p class="reason"><b>Kenapa dipilih:</b> ${reasonFor(top)}</p><div class="mini-actions"><button class="primary" data-select-top>▶ Preview & Pilih</button><button class="secondary" data-top-clip>✂ Buat Klip</button></div></div></div>`;
  startRenderedMomentPreview(top,'topCanvas'); $('[data-select-top]').onclick=()=>selectMoment(top);$('[data-top-clip]').onclick=()=>{selectMoment(top);makeClip()};
  $('#momentGrid').innerHTML=m.slice(1).map((x,i)=>`<article class="moment-card" data-card-index="${i}"><div class="thumb rendered-thumb"><canvas class="moment-canvas" width=360 height=640></canvas><div class="rating">⭐ ${x.score}</div><div class="play-badge" data-play-card="${i}">▶</div></div><div class="moment-body"><h3>${escapeHTML(x.title)}</h3><p>${fmt(x.start)} → ${fmt(x.start+x.duration)} · ${Math.round(x.duration)} detik · 9:16</p><p class="moment-reason">${escapeHTML(reasonFor(x))}</p><div class="card-caption">${escapeHTML(captionFor(x))}</div><div class="card-hashtags">${escapeHTML(hashtags(x))}</div><div class="moment-actions"><button class="small-btn" data-i="${i}">▶ Play</button><button class="small-btn" data-stop="${i}">■ Stop</button><button class="small-btn download-card" data-clip="${i}">↓ Download</button></div></div></article>`).join('');
  m.slice(1).forEach((x,i)=>setupCardPreview(x,i));
  $('#momentGrid').querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>selectMoment(m[+b.dataset.i+1]));
  $('#momentGrid').querySelectorAll('[data-stop]').forEach(b=>b.onclick=()=>stopCardPreview(+b.dataset.stop));
  $('#momentGrid').querySelectorAll('[data-play-card]').forEach(b=>b.onclick=()=>toggleCardPreview(+b.dataset.playCard));
  $('#momentGrid').querySelectorAll('[data-clip]').forEach(b=>b.onclick=()=>{selectMoment(m[+b.dataset.clip+1]);makeClip()});
  selectMoment(top);
}
const cardPlayers = new Map();

function setupCardPreview(m,index){
  const card=document.querySelector(`[data-card-index="${index}"]`); if(!card)return;
  const canvas=card.querySelector('.moment-canvas');
  const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});
  const v=document.createElement('video');
  v.src=sourceURL; v.muted=true; v.playsInline=true; v.preload='metadata';
  cardPlayers.set(index,{v,canvas,ctx,playing:false,timer:null,raf:null,m,ready:false,stream:null,player:null,ac:null,audioDest:null});
  v.addEventListener('loadedmetadata',async()=>{
    const p=cardPlayers.get(index); if(!p)return;
    p.ready=true;
    try{await seek(v,m.start);drawVertical(ctx,v,canvas.width,canvas.height)}catch{}
  },{once:true});
}

async function ensureCardPlayerStream(p){
  if(p.player)return;
  const {v,canvas}=p;
  try{facecamRegion=await detectFacecamRegion(v)}catch{facecamRegion=null}
  const videoStream=canvas.captureStream(30);
  let audioDest=null,ac=null;
  try{
    ac=new (window.AudioContext||window.webkitAudioContext)();
    const src=ac.createMediaElementSource(v);
    audioDest=ac.createMediaStreamDestination();
    src.connect(audioDest);
    if(ac.state==='suspended')await ac.resume();
    audioDest.stream.getAudioTracks().forEach(t=>videoStream.addTrack(t));
  }catch(err){console.warn('Preview audio unavailable',err)}
  const player=document.createElement('video');
  player.playsInline=true; player.controls=false; player.autoplay=false; player.muted=false;
  player.className='card-preview-player';
  player.srcObject=videoStream;
  const thumb=canvas.parentElement;
  thumb.replaceChildren(player);
  p.player=player;p.stream=videoStream;p.ac=ac;p.audioDest=audioDest;
}

async function toggleCardPreview(index){
  const p=cardPlayers.get(index); if(!p)return;
  if(p.playing){stopCardPreview(index);return;}
  try{
    if(p.ac && p.ac.state==='suspended') await p.ac.resume();
    if(!p.ready)await new Promise(r=>{const done=()=>{p.ready=true;r()};p.v.readyState>=1?done():p.v.addEventListener('loadedmetadata',done,{once:true})});
    await ensureCardPlayerStream(p);
    p.playing=true;
    const end=Math.min(p.v.duration,p.m.start+p.m.duration);
    await seek(p.v,p.m.start);
    p.v.muted=true;
    await p.v.play();
    if(p.player)await p.player.play();
    const draw=()=>{
      if(!p.playing)return;
      drawVertical(p.ctx,p.v,p.canvas.width,p.canvas.height);
      if(p.v.currentTime>=end-.05){stopCardPreview(index);return;}
      p.raf=requestAnimationFrame(draw);
    };
    draw();
    const btn=document.querySelector(`[data-play-card="${index}"]`);if(btn)btn.textContent='❚❚';
  }catch(err){console.error(err);toast('Preview tidak dapat diputar di browser ini.');stopCardPreview(index)}
}

function stopCardPreview(index){
  const p=cardPlayers.get(index);if(!p)return;
  p.playing=false;
  if(p.raf)cancelAnimationFrame(p.raf);p.raf=null;
  if(p.timer)clearTimeout(p.timer);p.timer=null;
  try{p.v.pause();p.v.currentTime=p.m.start}catch{}
  try{if(p.player)p.player.pause()}catch{}
  try{if(p.ac)p.ac.suspend()}catch{}
  const card=document.querySelector(`[data-card-index="${index}"]`);
  if(card&&p.canvas){const thumb=card.querySelector('.thumb');if(thumb){thumb.replaceChildren(p.canvas);const rating=document.createElement('div');rating.className='rating';rating.textContent=`⭐ ${p.m.score}`;thumb.appendChild(rating);const badge=document.createElement('div');badge.className='play-badge';badge.dataset.playCard=index;badge.textContent='▶';thumb.appendChild(badge);badge.onclick=()=>toggleCardPreview(index);}}
  try{drawVertical(p.ctx,p.v,p.canvas.width,p.canvas.height)}catch{}
  const btn=document.querySelector(`[data-play-card="${index}"]`);if(btn)btn.textContent='▶';
}

function reasonFor(m){const s=m.signals||{};const parts=[];if(s.audioJump>.18)parts.push('lonjakan audio');if(s.event>.42)parts.push('indikasi kejadian mendadak');if(s.motion>.35)parts.push('aktivitas visual tinggi');if(s.reaction>.5)parts.push('reaksi/intensitas tinggi');if(s.visualJump>.15)parts.push('perubahan visual');if(s.build>.4)parts.push('ada build-up sebelum kejadian');return parts.length?parts.join(', ')+'.':'kombinasi sinyal visual dan audio paling kuat di sekitar timestamp ini.'}
function selectMoment(m){selectedMoment={...m,duration:m.sourceDuration||m.duration};$('#previewOverlay').textContent=`${selectedMoment.title} · ⭐ ${selectedMoment.score}/100 · ${fmt(selectedMoment.start)} · ${Math.round(selectedMoment.duration)} detik · 9:16`;$('#selectedInfo').innerHTML=`<b>${escapeHTML(selectedMoment.title)}</b><br>⭐ ${selectedMoment.score}/100 · ${escapeHTML(selectedMoment.category)}<br>${fmt(selectedMoment.start)} → ${fmt(selectedMoment.start+selectedMoment.duration)} · <b>${Math.round(selectedMoment.duration)} detik</b><br><small>${escapeHTML(reasonFor(selectedMoment))}</small>`;$('#makeClipBtn').disabled=false;$('#captionCard').innerHTML=`<div class="caption-title">${escapeHTML(selectedMoment.title)} · ⭐ ${selectedMoment.score}/100</div><div class="caption-text">${escapeHTML(captionFor(selectedMoment))}</div><div class="hashtags">${hashtags(selectedMoment)}</div>`;renderStudioPreview(selectedMoment)}
document.querySelectorAll('#momentFilters button').forEach(btn=>btn.onclick=()=>{activeFilter=btn.dataset.filter;document.querySelectorAll('#momentFilters button').forEach(b=>b.classList.toggle('active',b===btn));if(state.allMoments.length)renderResults()});
$('#scanBtn').onclick=scanVideo;

let previewRAF=null, previewVideoEl=null, previewPlaying=false;
function stopRenderedPreview(){
  if(previewRAF)cancelAnimationFrame(previewRAF);previewRAF=null;previewPlaying=false;
  if(previewVideoEl){try{previewVideoEl.pause();}catch{};previewVideoEl.src='';previewVideoEl=null;}
}
function drawFrameToCanvas(ctx,v,canvas){drawVertical(ctx,v,canvas.width,canvas.height);}
async function startRenderedMomentPreview(m,canvasId){
  const canvas=document.getElementById(canvasId);if(!canvas)return;
  const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});
  const v=document.createElement('video');v.src=sourceURL;v.muted=true;v.playsInline=true;v.preload='auto';
  await new Promise((res,rej)=>{v.onloadedmetadata=res;v.onerror=rej});
  try{facecamRegion=await detectFacecamRegion(v)}catch{facecamRegion=null}
  await seek(v,m.start);
  previewVideoEl=v;previewPlaying=true;
  const end=Math.min(v.duration,m.start+m.duration);
  const loop=()=>{if(!previewPlaying)return;drawFrameToCanvas(ctx,v,canvas);if(v.currentTime>=end-.05){v.currentTime=m.start;}previewRAF=requestAnimationFrame(loop)};
  loop();
  // Studio preview is intentionally NOT autoplayed. User controls it with the canvas click.
  canvas.onclick=async()=>{if(!previewPlaying)return;try{if(v.paused)await v.play();else v.pause()}catch{}};
}
function renderStudioPreview(m){
  stopRenderedPreview();
  const box=document.querySelector('.preview-box');
  box.innerHTML='<canvas id="studioCanvas" width="540" height="960" aria-label="Preview klip 9:16"></canvas><div class="preview-overlay" id="previewOverlay"></div><button class="studio-play" id="studioPlay" type="button">▶ Play</button>';
  $('#previewOverlay').textContent=`${m.title} · ⭐ ${m.score}/100 · ${fmt(m.start)} · ${Math.round(m.duration)} detik · 9:16`;
  startRenderedMomentPreview(m,'studioCanvas');
  $('#studioPlay').onclick=async()=>{if(!previewVideoEl)return;try{if(previewVideoEl.paused){await previewVideoEl.play();$('#studioPlay').textContent='❚❚ Pause'}else{previewVideoEl.pause();$('#studioPlay').textContent='▶ Play'}}catch{toast('Preview tidak dapat diputar.')}};
}

let facecamRegion=null;
function skinScore(ctx,x,y,w,h){const d=ctx.getImageData(x,y,w,h).data;let hit=0,total=d.length/4;for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2];const skin=r>80&&g>35&&b>20&&r>g*1.15&&g>b*1.05&&(r-g)>15; if(skin)hit++;}return hit/total}
async function detectFacecamRegion(v){
  const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});c.width=640;c.height=360;await seek(v,Math.min(1,Math.max(0,v.duration-.1)));x.drawImage(v,0,0,c.width,c.height);
  const regions=[{name:'tl',x:0,y:0,w:.38,h:.42},{name:'tr',x:.62,y:0,w:.38,h:.42},{name:'bl',x:0,y:.58,w:.38,h:.42},{name:'br',x:.62,y:.58,w:.38,h:.42}];let best=null;
  for(const r of regions){const score=skinScore(x,Math.round(r.x*c.width),Math.round(r.y*c.height),Math.round(r.w*c.width),Math.round(r.h*c.height));if(!best||score>best.score)best={...r,score}}
  // Heuristic only: it is deliberately conservative so ordinary gameplay is not duplicated as a fake facecam.
  return best&&best.score>.045?best:null;
}
function drawVertical(ctx,v,w,h){
  ctx.fillStyle='#05070b';ctx.fillRect(0,0,w,h);
  const vw=v.videoWidth||16,vh=v.videoHeight||9;
  const topH=Math.round(h*.70),bottomH=h-topH;
  const topPad=8,sidePad=8;
  // Gameplay dibuat memenuhi bagian atas 9:16. Jika facecam terdeteksi di sudut bawah sumber,
  // bagian tersebut dikeluarkan dari crop gameplay agar tidak muncul dua kali.
  let gx=0,gy=0,gw=vw,gh=vh;
  if(facecamRegion && facecamRegion.y>.45){
    const cropBottom=Math.min(vh,facecamRegion.y*vh+facecamRegion.h*vh*.15);
    gh=Math.max(vh*.55,cropBottom); // sisakan gameplay, kurangi area facecam bawah
  }
  const scale=Math.max((w-sidePad*2)/gw,(topH-topPad*2)/gh);
  const dw=gw*scale,dh=gh*scale;
  const sx=(dw>w-sidePad*2)?(dw-(w-sidePad*2))/2/scale:0;
  const sy=0;
  ctx.drawImage(v,gx+sx,gy+sy,gw-(sx*2),gh,sidePad,topPad,w-sidePad*2,topH-topPad*2);

  if(facecamRegion){
    const fx=facecamRegion.x*vw,fy=facecamRegion.y*vh,fw=facecamRegion.w*vw,fh=facecamRegion.h*vh;
    const targetW=w-sidePad*2,targetH=bottomH-12;
    const scaleF=Math.max(targetW/fw,targetH/fh);const sw=targetW/scaleF,sh=targetH/scaleF;
    const centerX=fx+fw/2,centerY=fy+fh/2;
    const cropX=clamp(centerX-sw/2,0,vw-sw),cropY=clamp(centerY-sh/2,0,vh-sh);
    ctx.drawImage(v,cropX,cropY,sw,sh,sidePad,topH+6,targetW,targetH);
  }else{
    // Fallback jika facecam tidak terdeteksi: tampilkan source penuh pada area bawah, tanpa klaim facecam.
    const scaleF=Math.max((w-sidePad*2)/vw,(bottomH-12)/vh);const dwF=vw*scaleF,dhF=vh*scaleF;
    ctx.drawImage(v,(dwF-(w-sidePad*2))/2/scaleF,Math.max(0,(dhF-(bottomH-12))/2/scaleF),vw,Math.min(vh,(bottomH-12)/scaleF),sidePad,topH+6,w-sidePad*2,bottomH-12);
  }
}

async function makeClip(){
  if(!selectedMoment||!sourceURL)return;
  const button=$('#makeClipBtn');button.disabled=true;
  const res=($('#resolutionSelect')?.value||'720x1280').split('x').map(Number);const outW=res[0],outH=res[1];
  $('#exportStatus').textContent=`Merender ${outW}×${outH}...`;
  if(generatedURL)URL.revokeObjectURL(generatedURL);
  let rec=null,drawTimer=null,ended=false,ac=null;
  try{
    const v=document.createElement('video');v.src=sourceURL;v.playsInline=true;v.preload='auto';v.muted=true;v.volume=1;v.playbackRate=1;
    await new Promise((res,rej)=>{v.onloadedmetadata=res;v.onerror=rej});
    try{facecamRegion=await detectFacecamRegion(v)}catch{facecamRegion=null}
    const canvas=document.createElement('canvas');canvas.width=outW;canvas.height=outH;
    const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});if(!ctx)throw new Error('Canvas renderer tidak tersedia.');

    // Video dari canvas; audio dari sumber video melalui AudioContext agar track kreator + game stabil.
    const stream=canvas.captureStream(30);
    let audioDest=null;
    try{
      ac=new (window.AudioContext||window.webkitAudioContext)();
      const src=ac.createMediaElementSource(v);audioDest=ac.createMediaStreamDestination();src.connect(audioDest);
      audioDest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
      if(ac.state==='suspended')await ac.resume();
    }catch(err){
      console.warn('WebAudio audio capture gagal, mencoba captureStream audio.',err);
      if(typeof v.captureStream==='function')v.captureStream().getAudioTracks().forEach(t=>stream.addTrack(t));
    }
    const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')?'video/webm;codecs=vp9,opus':(MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')?'video/webm;codecs=vp8,opus':'video/webm');
    rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:7_500_000,audioBitsPerSecond:192_000});
    const chunks=[];rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
    const recStopped=new Promise((resolve,reject)=>{rec.onstop=resolve;rec.onerror=e=>reject(e.error||new Error('MediaRecorder error'))});
    const start=clamp(selectedMoment.start,0,Math.max(0,v.duration-.05));
    const end=Math.min(v.duration,start+Math.min(120,Math.max(.5,selectedMoment.duration||selectedMoment.sourceDuration||30)));const total=Math.max(.1,end-start);
    await seek(v,start);drawVertical(ctx,v,outW,outH);

    const stop=()=>{if(ended)return;ended=true;if(drawTimer)clearInterval(drawTimer);drawTimer=null;try{v.pause()}catch{};if(rec&&rec.state!=='inactive')rec.stop()};
    rec.start(1000);await v.play();
    // 30 FPS timer keeps canvas capture steady without starving the main thread.
    drawTimer=setInterval(()=>{
      if(ended)return;drawVertical(ctx,v,outW,outH);
      const pct=clamp((v.currentTime-start)/total,0,1);$('#exportStatus').textContent=`Membuat ${outW}×${outH}... ${Math.round(pct*100)}%`;
      if(v.currentTime>=end-.04)stop();
    },33);

    // Hard safety margin: enough time for real-time rendering plus browser finalization.
    const safety=Math.max(15000,(total+15)*1000);
    await Promise.race([recStopped,new Promise((_,rej)=>setTimeout(()=>rej(new Error('Export timeout — render browser terlalu lambat')),safety))]);
    const blob=new Blob(chunks,{type:mime.split(';')[0]});generatedURL=URL.createObjectURL(blob);
    const filename=`AI-CLIP-${(selectedMoment.title||'clip').replace(/[^a-z0-9]+/gi,'-').toLowerCase()}-${outW}x${outH}.webm`;
    const a=$('#downloadBtn');a.href=generatedURL;a.download=filename;a.classList.remove('hidden','disabled');a.setAttribute('aria-disabled','false');
    $('#downloadNote').textContent=`Klip ${outW}×${outH} siap. Jika browser tidak memulai unduhan otomatis, gunakan tombol Download Ulang Klip.`;
    $('#exportStatus').textContent=`Klip selesai — ${outW}×${outH} 9:16 + audio asli.`;
    // Programmatic download is attempted; manual fallback remains visible.
    try{a.click()}catch{}
    toast(`Klip ${outW}×${outH} selesai.`);
  }catch(e){
    console.error(e);if(rec&&rec.state!=='inactive')try{rec.stop()}catch{};
    $('#exportStatus').textContent='Export gagal: '+(e.message||'browser tidak mendukung MediaRecorder.');toast('Export gagal.');
  }finally{button.disabled=false;if(drawTimer)clearInterval(drawTimer);if(ac)try{await ac.close()}catch{}}
}
$('#makeClipBtn').onclick=makeClip;

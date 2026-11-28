const $ = s => document.querySelector(s);
const videoInput = $('#videoInput'), dropZone = $('#dropZone'), workspace = $('#workspace');
const previewVideo = $('#previewVideo');
let sourceFile = null, sourceURL = null, selectedMoment = null, clipDuration = 30, scanBusy = false, generatedURL = null;

const state = { moments: [] };

function toast(msg){
  const el=$('#toast'); el.textContent=msg; el.classList.add('show');
  clearTimeout(window.__toast); window.__toast=setTimeout(()=>el.classList.remove('show'),2600);
}
function fmt(sec){
  sec=Math.max(0,Math.floor(sec||0)); const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;
  return h?`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function category(score, brightness, motion){
  if(score>=90) return motion>0.48?'MOMEN REAKSI':'MOMEN KUAT';
  if(motion>0.52) return 'REAKSI / SERU';
  if(brightness<0.25) return 'MOMEN INTENS';
  if(score>=82) return 'HOOK / MENARIK';
  return 'MOMEN MENARIK';
}
function captionFor(cat, score){
  const map={
    'MOMEN KUAT':'Bagian paling kuat dari video ini. Jangan sampai kelewatan 👀',
    'MOMEN REAKSI':'Reaksinya benar-benar bikin momen ini beda 😂🔥',
    'REAKSI / SERU':'Bagian seru yang paling enak dijadikan short clip 🔥',
    'MOMEN INTENS':'Suasananya langsung berubah. Ini bagian yang wajib ditonton sampai habis 👀',
    'HOOK / MENARIK':'Kalau mau bikin orang berhenti scroll, bagian ini punya hook yang kuat 🎯',
    'MOMEN MENARIK':'Satu bagian menarik yang cocok dijadikan konten pendek ✨'
  };
  return map[cat] || map['MOMEN MENARIK'];
}
function hashtags(cat){ return cat.includes('LUCU')||cat.includes('REAKSI') ? '#fyp #lucu #ngakak #funny #viral' : '#fyp #shorts #reels #viral #konten'; }

$('#chooseBtn').onclick=()=>videoInput.click();
$('#changeVideoBtn').onclick=()=>videoInput.click();
videoInput.onchange=e=>{ if(e.target.files[0]) loadVideo(e.target.files[0]); };

['dragenter','dragover'].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.add('drag')}));
['dragleave','drop'].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.remove('drag')}));
dropZone.addEventListener('drop',e=>{const f=e.dataTransfer.files[0]; if(f && f.type.startsWith('video/')) loadVideo(f);});

function loadVideo(file){
  sourceFile=file;
  if(sourceURL) URL.revokeObjectURL(sourceURL);
  sourceURL=URL.createObjectURL(file);
  $('#fileName').textContent=file.name;
  $('#sizeLabel').textContent=(file.size/1024/1024).toFixed(1)+' MB';
  workspace.classList.remove('hidden');
  dropZone.classList.add('hidden');
  const v=document.createElement('video');
  v.preload='metadata'; v.src=sourceURL;
  v.onloadedmetadata=()=>{
    $('#durationLabel').textContent=fmt(v.duration);
    $('#resolutionLabel').textContent=`${v.videoWidth}×${v.videoHeight}`;
    previewVideo.src=sourceURL;
    previewVideo.load();
  };
  $('#resultsSection').classList.add('hidden');
  state.moments=[]; selectedMoment=null;
  $('#makeClipBtn').disabled=true;
  $('#captionCard').innerHTML='<div class="caption-empty">Jalankan Smart Scan untuk menemukan momen.</div>';
  $('#scanTitle').textContent='Siap mencari momen';
  $('#scanMessage').textContent='Klik mulai untuk memindai video.';
  $('#scanPercent').textContent='0%'; $('#progressBar').style.width='0%';
  toast('Video siap dianalisis.');
  window.scrollTo({top:workspace.offsetTop-80,behavior:'smooth'});
}

$('#durationChoices').onclick=e=>{
  const b=e.target.closest('button[data-duration]'); if(!b)return;
  clipDuration=Number(b.dataset.duration);
  document.querySelectorAll('#durationChoices button').forEach(x=>x.classList.remove('active'));
  b.classList.add('active');
  if(selectedMoment) selectMoment(selectedMoment);
};

async function wait(ms){return new Promise(r=>setTimeout(r,ms));}

async function getVideoInfo(url){
  return new Promise((resolve,reject)=>{
    const v=document.createElement('video'); v.preload='metadata'; v.muted=true; v.src=url;
    v.onloadedmetadata=()=>resolve(v); v.onerror=reject;
  });
}

/* Fast browser-only visual scanner.
   It samples frames rather than decoding every second of a long video.
   This keeps the page responsive and avoids a 30+ minute full Whisper pass. */
async function scanVideo(){
  if(!sourceURL || scanBusy)return;
  scanBusy=true; $('#scanBtn').disabled=true; $('#scanBtn').textContent='⏳ Sedang menganalisis...';
  $('#scanTitle').textContent='AI Smart Scan berjalan';
  $('#resultsSection').classList.remove('hidden');
  $('#momentGrid').innerHTML='';
  $('#topResult').innerHTML='';
  const v=await getVideoInfo(sourceURL), duration=v.duration;
  const sampleStep=duration>3600?12:duration>1800?10:duration>600?8:6;
  const total=Math.max(1,Math.floor(duration/sampleStep));
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
  canvas.width=320; canvas.height=180;
  let previous=null, candidates=[];
  for(let i=0;i<total;i++){
    const t=Math.min(duration-0.1,i*sampleStep);
    await seek(v,t);
    ctx.drawImage(v,0,0,320,180);
    const data=ctx.getImageData(0,0,320,180).data;
    let sum=0, diff=0, edge=0;
    for(let p=0;p<data.length;p+=16){
      const r=data[p],g=data[p+1],b=data[p+2];
      const lum=(r+g+b)/765; sum+=lum;
      if(previous){diff+=Math.abs(lum-previous[p/16]||0)}
    }
    const pixels=data.length/4, brightness=sum/(pixels/16);
    const motion=previous?clamp(diff/(pixels/16)*3,0,1):0;
    // Score is a visual-interest ranking, not a claim of human semantic understanding.
    let score=55+motion*30+(1-Math.abs(brightness-.52))*12;
    if(i===0)score-=8;
    score=Math.round(clamp(score,55,96));
    candidates.push({time:t,score,brightness,motion});
    previous=[];
    for(let p=0;p<data.length;p+=16) previous.push((data[p]+data[p+1]+data[p+2])/765);
    const pct=Math.round((i+1)/total*88);
    updateProgress(pct,`Snelle frame scan: ${fmt(t)} / ${fmt(duration)}`);
    await wait(4);
  }
  // Local maxima + spacing: keep distinct moments.
  candidates.sort((a,b)=>b.score-a.score);
  const picked=[];
  for(const c of candidates){
    if(picked.every(x=>Math.abs(x.time-c.time)>Math.max(20,clipDuration*0.7))){
      const start=clamp(c.time-clipDuration/2,0,Math.max(0,duration-clipDuration));
      const cat=category(c.score,c.brightness,c.motion);
      picked.push({...c,start,duration:Math.min(clipDuration,duration),category:cat,title:`${cat} #${picked.length+1}`});
      if(picked.length>=8)break;
    }
  }
  picked.sort((a,b)=>b.score-a.score);
  state.moments=picked;
  updateProgress(100,'Analisis selesai. Momen terbaik siap ditampilkan.');
  await wait(250);
  renderResults();
  scanBusy=false; $('#scanBtn').disabled=false; $('#scanBtn').textContent='↻ Scan Lagi';
}
function updateProgress(pct,msg){
  $('#scanPercent').textContent=pct+'%'; $('#progressBar').style.width=pct+'%'; $('#scanMessage').textContent=msg;
}
function seek(v,t){
  return new Promise(resolve=>{
    const done=()=>{v.removeEventListener('seeked',done);resolve()};
    v.addEventListener('seeked',done,{once:true}); v.currentTime=t;
  });
}

function renderResults(){
  const m=state.moments;
  $('#resultCount').textContent=`${m.length} momen`;
  $('#resultSummary').textContent=`Top moment langsung ditampilkan. Durasi klip default ${clipDuration} detik.`;
  if(!m.length){$('#topResult').innerHTML='<div class="caption-empty" style="padding:30px">Belum menemukan kandidat.</div>';return}
  const top=m[0];
  $('#topResult').innerHTML=`
    <div class="top-inner">
      <div class="top-video"><video id="topVideo" controls muted playsinline></video></div>
      <div class="top-info">
        <div class="score">${top.score}<small>/100</small></div>
        <span class="tag">${top.category}</span>
        <h3>${top.title}</h3>
        <p>${captionFor(top.category,top.score)}</p>
        <p><b>${fmt(top.start)} → ${fmt(top.start+top.duration)}</b></p>
        <div class="mini-actions">
          <button class="primary" data-select-top>▶ Preview & Pilih</button>
          <button class="secondary" data-top-clip>✂ Buat Klip</button>
        </div>
      </div>
    </div>`;
  const topV=$('#topVideo'); topV.src=sourceURL; topV.currentTime=top.start;
  $('[data-select-top]').onclick=()=>selectMoment(top);
  $('[data-top-clip]').onclick=()=>{selectMoment(top); makeClip()};

  $('#momentGrid').innerHTML=m.slice(1).map((x,i)=>`
    <article class="moment-card">
      <div class="thumb"><video muted playsinline preload="metadata" src="${sourceURL}#t=${x.start},${x.start+Math.min(x.duration,4)}"></video><div class="rating">⭐ ${x.score}</div></div>
      <div class="moment-body">
        <h3>${x.title}</h3><p>${fmt(x.start)} · ${x.category}</p>
        <div class="moment-actions">
          <button class="small-btn" data-i="${i}">▶ Preview</button>
          <button class="small-btn" data-clip="${i}">✂ Buat Klip</button>
        </div>
      </div>
    </article>`).join('');
  $('#momentGrid').querySelectorAll('[data-i]').forEach(btn=>btn.onclick=()=>selectMoment(m[Number(btn.dataset.i)+1]));
  $('#momentGrid').querySelectorAll('[data-clip]').forEach(btn=>btn.onclick=()=>{selectMoment(m[Number(btn.dataset.clip)+1]);makeClip()});
  selectMoment(top);
}
function selectMoment(m){
  selectedMoment=m;
  previewVideo.src=sourceURL; previewVideo.load();
  previewVideo.onloadedmetadata=()=>{previewVideo.currentTime=m.start};
  $('#previewOverlay').textContent=`${m.title} · ⭐ ${m.score}/100 · ${fmt(m.start)}`;
  $('#selectedInfo').innerHTML=`<b>${m.title}</b><br>⭐ ${m.score}/100 · ${m.category}<br>${fmt(m.start)} → ${fmt(m.start+m.duration)}`;
  $('#makeClipBtn').disabled=false;
  $('#captionCard').innerHTML=`
    <div class="caption-title">${m.title} · ⭐ ${m.score}/100</div>
    <div class="caption-text">${captionFor(m.category,m.score)}</div>
    <div class="hashtags">${hashtags(m.category)}</div>`;
  previewVideo.play().catch(()=>{});
}
$('#scanBtn').onclick=scanVideo;

async function makeClip(){
  if(!selectedMoment || !sourceURL)return;
  $('#makeClipBtn').disabled=true; $('#exportStatus').textContent='Menyiapkan klip...';
  if(generatedURL)URL.revokeObjectURL(generatedURL);
  // Browser-native export: captures the selected segment with audio when supported.
  const v=document.createElement('video'); v.src=sourceURL; v.muted=false; v.volume=1; v.playsInline=true;
  await new Promise((res,rej)=>{v.onloadedmetadata=res;v.onerror=rej});
  const canvas=document.createElement('canvas'); canvas.width=540; canvas.height=960;
  const ctx=canvas.getContext('2d');
  const stream=canvas.captureStream(30);
  let audioTracks=[];
  try{
    const ac=new AudioContext(); const src=ac.createMediaElementSource(v); const dest=ac.createMediaStreamDestination();
    src.connect(dest); src.connect(ac.destination); audioTracks=dest.stream.getAudioTracks();
    audioTracks.forEach(t=>stream.addTrack(t));
  }catch(e){}
  const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')?'video/webm;codecs=vp9,opus':'video/webm';
  const rec=new MediaRecorder(stream,{mimeType:mime});
  const chunks=[]; rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  const start=selectedMoment.start, end=Math.min(v.duration,start+clipDuration);
  await seek(v,start);
  v.muted=false; v.play();
  let recording=true, raf;
  const draw=()=>{
    if(!recording)return;
    ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
    const ratio=Math.max(canvas.width/v.videoWidth,canvas.height/v.videoHeight);
    const dw=v.videoWidth*ratio,dh=v.videoHeight*ratio;
    ctx.drawImage(v,(canvas.width-dw)/2,(canvas.height-dh)/2,dw,dh);
    raf=requestAnimationFrame(draw);
  };
  rec.start(250); draw();
  $('#exportStatus').textContent='Merekam klip... 0%';
  const total=end-start; const started=performance.now();
  while(v.currentTime<end-0.05){
    const p=clamp((v.currentTime-start)/total,0,1);
    $('#exportStatus').textContent=`Merekam klip... ${Math.round(p*100)}%`;
    await wait(120);
  }
  recording=false; cancelAnimationFrame(raf); v.pause(); rec.stop();
  await new Promise(r=>rec.onstop=r);
  generatedURL=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}));
  $('#downloadBtn').href=generatedURL; $('#downloadBtn').download=`AI-CLIP-${selectedMoment.title.replace(/[^a-z0-9]+/gi,'-')}.webm`; $('#downloadBtn').classList.remove('hidden');
  $('#exportStatus').textContent='Klip siap. Tombol download langsung tersedia.';
  $('#makeClipBtn').disabled=false;
  toast('Klip selesai dibuat.');
}
$('#makeClipBtn').onclick=makeClip;

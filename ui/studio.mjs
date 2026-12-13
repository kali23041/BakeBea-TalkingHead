import {FaceLandmarker,FilesetResolver} from '/vision/vision_bundle.mjs';
import {WorkerPool,float32ToInt16} from '/speech/index.mjs';
import {portraitRenderer} from './portrait.mjs';

import {analyzePerson} from './layers.mjs';
import {speechMotion} from './rhythm.mjs';

const $=id=>document.getElementById(id);
const audio=$('audio'), canvas=$('portrait'), overlay=$('mesh'), seek=$('seek');
const painter=portraitRenderer(canvas);
const pool=WorkerPool.getInstance(1);
const base=location.origin+'/speech';
let rendered=false;
let files, detector, points, layers, track, busy=false, cancelled=false, imageURL;
const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const status=s=>{ $('status').textContent=s };
function controls(active){
  busy=active;
  for(const id of ['pickVoice','pickPhoto','landmarks','head','lip','background','personLayer','plateLayer']) $(id).disabled=active;
  $('gesture').disabled=active || !layers?.arms.length;
  $('personLayer').disabled=$('plateLayer').disabled=active || !layers;
  for(const id of ['play','export','seek','generate']) $(id).disabled=active || !track || !points;
}
async function task(fn){
  if(busy) return;
  audio.pause(); controls(true);
  try{await fn()}catch(e){console.error(e);status(e.message || String(e))}finally{controls(false)}
}
async function photo(url,name){
  const img=new Image(); img.src=url; await img.decode();
  const scale=Math.min(1,1920/Math.max(img.width,img.height));
  const source=document.createElement('canvas');
  source.width=Math.max(1,Math.round(img.width*scale)); source.height=Math.max(1,Math.round(img.height*scale));
  source.getContext('2d').drawImage(img,0,0,source.width,source.height);
  if(!detector){
    files=await FilesetResolver.forVisionTasks('/vision/wasm');
    detector=await FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:'/assets/face_landmarker.task'},runningMode:'IMAGE',numFaces:1,minFaceDetectionConfidence:.35});
  }
  const result=detector.detect(source).faceLandmarks[0];
  if(!result) throw Error('No face found in that image. Choose a clear, front-facing portrait.');
  status('Separating the person and locating visible joints…');
  const nextLayers=await analyzePerson(files,source,result,url==='/assets/portrait.jpg');
  invalidate();painter.set(source,result,nextLayers); points=result; layers=nextLayers;
  $('background').title=layers.inpainted?'Background reconstructed locally with LaMa':'Using edge-filled background';
  $('joints').textContent=layers.arms.length===0?'No visible wrist and elbow pair':
    layers.arms.length===1?'One visible arm tracked':'Two visible arms tracked';
  overlay.width=canvas.width; overlay.height=canvas.height;
  $('thumbnail').src=url; $('photoName').textContent=name;
  if(imageURL) URL.revokeObjectURL(imageURL);
  imageURL=url.startsWith('blob:')?url:null;
  $('format').textContent=canvas.width+' × '+canvas.height;
  draw(audio.currentTime||0); status('Face and lips detected · '+points.length+' landmarks');
}
async function voice(demo){
  const file=await studio.voice(demo);
  if(!file) return;
  track=null;
  audio.removeAttribute('src'); audio.load(); $('voiceName').textContent=file.name;
  status('Analyzing speech and aligning mouth shapes…');
  const bytes=file.bytes;
  const context=new OfflineAudioContext(1,1,16000);
  const decoded=await context.decodeAudioData(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const pcm=decoded.getChannelData(0);
  await pool.init({workerScriptUrl:base+'/worker.js',wasmPath:base+'/wasm/lip-sync-engine.wasm',dataPath:base+'/wasm/lip-sync-engine.data',jsPath:base+'/wasm/lip-sync-engine.js',recognizer:'phonetic',shareAssets:false});
  const result=await pool.analyze(float32ToInt16(pcm),{sampleRate:16000});
  const energy=[];
  for(let i=0;i<pcm.length;i+=640){
    let sum=0;
    for(let j=i;j<Math.min(i+640,pcm.length);j++) sum+=pcm[j]*pcm[j];
    energy.push(Math.min(1,Math.sqrt(sum/640)*5));
  }
  invalidate();
  track={cues:result.mouthCues,energy,rhythm:speechMotion(energy),duration:decoded.duration};
  seek.max=track.duration; $('length').textContent=fmt(track.duration);
  draw(0); status('Ready · Face and lips detected · Voice aligned');
}
const shapes={A:[0,.03,0],B:[.2,-.34,.92],C:[.6,-.26,.65],D:[1,-.05,.56],E:[.57,.71,.27],F:[.26,1,.06],G:[.16,-.1,1],H:[.42,-.16,.56],X:[0,0,0]};
function shapeAt(t){
  const cues=track?.cues||[];
  let lo=0,hi=cues.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(cues[mid].end<=t)lo=mid+1;else hi=mid}
  return shapes[t>=cues[lo]?.start?cues[lo].value:'X']||shapes.X;
}
function draw(t,exporting=false){
  if(!points) return;
  const a=shapeAt(t-.032), b=shapeAt(t), c=shapeAt(t+.032);
  const shape=b.map((v,i)=>(a[i]+2*v+c[i])*.25);
  shape[0]*=Number($('lip').value)/100; shape[1]*=Number($('lip').value)/100;
  const idx=Math.floor(t*25), e=track?.energy;
  const level=e?((e[idx-1]||0)+2*(e[idx]||0)+(e[idx+1]||0))/4:0;
  const rest={nod:0,beat:0,turn:0};
  const current=track?.rhythm[idx]||rest,next=track?.rhythm[idx+1]||current;
  const rhythm={};
  for(const key of Object.keys(rest)) rhythm[key]=current[key]+(next[key]-current[key])*(t*25-idx);
  painter.draw(t,shape,level,Number($('head').value)/100,Number($('gesture').value)/100,rhythm,Number($('background').value));
  if(exporting) return;
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,overlay.width,overlay.height);
  if($('landmarks').checked && audio.paused){
    audio.hidden=true;
    for(const con of [FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,FaceLandmarker.FACE_LANDMARKS_LIPS,FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE]){
      ctx.strokeStyle='#b5f5a7';ctx.lineWidth=Math.max(1,canvas.width/900);ctx.beginPath();
      for(const {start,end} of con){ctx.moveTo(points[start].x*canvas.width,points[start].y*canvas.height);ctx.lineTo(points[end].x*canvas.width,points[end].y*canvas.height)}ctx.stroke();
    }
  }
  seek.value=t; $('clock').textContent=fmt(t)+' / '+fmt(track?.duration||0);
  const wave=$('wave');wave.width=Math.max(1,Math.round(wave.clientWidth));wave.height=48;
  const g=wave.getContext('2d'), duration=track?.duration||1;
  for(let x=0;x<wave.width;x+=4){
    const y=2+20*(e?.[Math.floor(x/wave.width*e.length)]||0);
    g.fillStyle=x/wave.width<=t/duration?'#c5f7b8':'#7fba93';g.fillRect(x,24-y,2,y*2);
  }
  g.fillStyle='#eeffe7';g.fillRect(t/duration*(wave.width-2),0,2,48);
}
function animate(){if(!audio.paused){draw(audio.currentTime); requestAnimationFrame(animate)}}
audio.onplay=()=>{audio.hidden=false;$('landmarks').checked=false;$('play').textContent='Ⅱ';$('play').ariaLabel='Pause preview';animate()};
audio.onpause=()=>{$('play').textContent='▶';$('play').ariaLabel='Play preview';draw(audio.currentTime||0)};
function invalidate(){
  rendered=false;$('generate').hidden=false;audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;
}
$('play').onclick=async()=>{
  if(!rendered)return task(async()=>{await generate();if(rendered)await audio.play()});
  if(audio.paused)await audio.play().catch(e=>status(e.message));else audio.pause();
};
seek.oninput=()=>{const t=Number(seek.value);if(rendered)audio.currentTime=t;draw(t)};
$('landmarks').onchange=()=>{audio.hidden=!rendered||$('landmarks').checked;draw(audio.currentTime)};
$('background').onchange=()=>{invalidate();draw(0)};
for(const [id,key] of [['personLayer','person'],['plateLayer','plate']]){
  $(id).onclick=()=>task(async()=>{
    const blob=await new Promise(resolve=>layers[key].toBlob(resolve,'image/png'));
    const path=await studio.saveLayer(key,new Uint8Array(await blob.arrayBuffer()));
    if(path)status('Saved '+path);
  });
}
for(const id of ['head','lip','gesture']) $(id).oninput=()=>{$(id+'Value').textContent=$(id).value+'%';invalidate();draw(0)};
$('pickPhoto').onclick=()=>$('file').click();
$('file').onchange=()=>task(async()=>{
  const file=$('file').files[0]; if(!file)return;
  $('file').value='';const url=URL.createObjectURL(file);
  try{await photo(url,file.name)}catch(e){URL.revokeObjectURL(url);throw e}
});
$('pickVoice').onclick=()=>task(()=>voice(false));
async function pixels(c,type='image/png'){
  const blob=await new Promise(resolve=>c.toBlob(resolve,type,.95));
  return new Uint8Array(await blob.arrayBuffer());
}
function faceMask(){
  const mask=document.createElement('canvas');
  mask.width=canvas.width;mask.height=canvas.height;
  const g=mask.getContext('2d');
  g.fillStyle='black';g.fillRect(0,0,mask.width,mask.height);
  const width=Math.hypot((points[454].x-points[234].x)*mask.width,(points[454].y-points[234].y)*mask.height);
  g.translate(points[1].x*mask.width,(points[10].y+points[152].y)*.5*mask.height);
  g.scale(width*1.2,width*1.52);
  const fade=g.createRadialGradient(0,0,.65,0,0,1);
  fade.addColorStop(0,'white');fade.addColorStop(1,'black');g.fillStyle=fade;
  g.fillRect(-1,-1,2,2);
  return mask;
}
$('cancel').onclick=async()=>{cancelled=true;await studio.cancel()};
async function showRendered(url){
  await new Promise((resolve,reject)=>{
    audio.onloadeddata=resolve;audio.onerror=()=>reject(Error('Unable to open the rendered preview.'));
    audio.src=url;audio.load();
  });
  rendered=true;$('generate').hidden=true;audio.hidden=false;$('landmarks').checked=false;
}
async function generate(){
  if(rendered)return;
  painter.draw(0,[0,0,0],0,0,0,{nod:0,beat:0,turn:0},Number($('background').value));
  await studio.begin({still:await pixels(Number($('background').value)===0?layers.source:canvas),mask:await pixels(faceMask()),width:canvas.width,height:canvas.height,
    head:Number($('head').value)*.015,lip:Number($('lip').value)/100});
  cancelled=false;$('cancel').hidden=false;
  const frames=Math.ceil(track.duration*25);
  try{
    for(let i=0;i<frames;i++){
      if(cancelled)throw Error('Render cancelled');
      draw(i/25,true);await studio.frame(await pixels(canvas,'image/jpeg'));
      status('Animating the body · '+Math.round((i+1)/frames*100)+'%');
    }
    status('Generating facial motion on this Mac…');
    const url=await studio.finish();
    await showRendered(url);
    status('Neural preview ready');
  }catch(e){await studio.cancel();if(cancelled){status('Render cancelled');return}throw e}
  finally{$('cancel').hidden=true;draw(audio.currentTime||0)}
}
$('generate').onclick=()=>task(async()=>{await generate();if(rendered)await audio.play()});
$('export').onclick=()=>task(async()=>{
  await generate();if(!rendered)return;
  const path=await studio.saveVideo();if(path)status('Saved '+path);
});
new ResizeObserver(()=>draw(audio.currentTime||0)).observe($('wave'));
task(async()=>{
  await photo('/assets/portrait.jpg','Studio portrait');await voice(true);
  const url=await studio.samplePreview();
  if(url){await showRendered(url);status('Neural sample ready · Press play')}
});

const { app, BrowserWindow, dialog, ipcMain, protocol, net, session } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const run = require('node:util').promisify(execFile);
const ffmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(fs.existsSync) || 'ffmpeg';
let sample;
const origin = 'studio://local';
let win, voice, workDir, job;
protocol.registerSchemesAsPrivileged([{ scheme:'studio', privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true} }]);

async function prepareVoice(file) {
  const wave = path.join(workDir, randomUUID() + '.wav');
  await run(ffmpeg, ['-nostdin','-loglevel','error','-i',file,'-map','0:a:0','-ac','1','-ar','16000','-c:a','pcm_s16le',wave]);
  const previous = voice;
  voice = { file, wave };
  if (previous) await fsp.rm(previous.wave, {force:true});
  return { bytes:await fsp.readFile(wave), name:file === sample ? 'Studio sample' : path.basename(file) };
}

ipcMain.handle('voice', async (_, demo) => {
  if (job) throw Error('Export in progress');
  if (demo) return prepareVoice(sample);
  const pick = await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Audio recordings',extensions:['mp3','m4a','wav','aiff','aif','ogg','flac','opus','mp4','aac','webm']},{name:'All files',extensions:['*']}]});
  if (!pick.canceled) return prepareVoice(pick.filePaths[0]);
});
ipcMain.handle('save-layer',async (_,layer,bytes)=>{
  const names={person:'Person cutout.png',plate:'Background.png'};
  if(!Object.hasOwn(names,layer)) throw Error('Unknown layer');
  const {canceled,filePath}=await dialog.showSaveDialog(win,{defaultPath:names[layer],filters:[{name:'PNG image',extensions:['png']}]});
  if(canceled) return;
  const temp=path.join(path.dirname(filePath),'.bakebea-'+randomUUID()+'.png');
  try{
    await fsp.writeFile(temp,bytes);await fsp.rename(temp,filePath);
  }finally{await fsp.rm(temp,{force:true})}
  return filePath;
});
const engineDir=path.join(app.getPath('home'),'Library','Application Support','BakeBea','engine');
let latest;
ipcMain.handle('person-mask',async (_,bytes)=>{
  const dir=await fsp.mkdtemp(path.join(workDir,'mask-'));
  try{
    const photo=path.join(dir,'photo.png'),mask=path.join(dir,'mask.png');
    await fsp.writeFile(photo,bytes);
    await run(path.join(engineDir,'person-mask'),[photo,mask]);
    return await fsp.readFile(mask);
  }catch(error){console.warn('Using MediaPipe person mask:',error.message);return null}
  finally{await fsp.rm(dir,{recursive:true,force:true})}
});

ipcMain.handle('backdrop',async (_,source,cutout)=>{
  const dir=await fsp.mkdtemp(path.join(workDir,'plate-'));
  try{
    await Promise.all([fsp.writeFile(path.join(dir,'source.png'),source),fsp.writeFile(path.join(dir,'cutout.png'),cutout),
      fsp.copyFile(path.join(__dirname,'engine/backdrop.py'),path.join(dir,'backdrop.py'))]);
    await run(path.join(engineDir,'venv/bin/python'),['backdrop.py','source.png','cutout.png','background.png',path.join(engineDir,'LaMa.mlpackage')],{cwd:dir});
    return await fsp.readFile(path.join(dir,'background.png'));
  }catch(error){console.warn('Using edge-filled backdrop:',error.message);return null}
  finally{await fsp.rm(dir,{recursive:true,force:true})}
});

function launch(active,cmd,args,env=process.env){
  const proc=spawn(cmd,args,{cwd:active.dir,env,detached:true,stdio:['pipe','ignore','pipe']});
  active.proc=proc;
  let message='';
  proc.stderr.on('data',data=>{message=(message+data).slice(-4000)});
  proc.stdin.on('error',()=>{});
  active.done=new Promise(resolve=>{
    proc.once('error',e=>resolve(e.message));
    proc.once('close',code=>resolve(code===0?'':message.trim().split('\n').slice(-3).join(' ') || 'Rendering stopped.'));
  });
}
ipcMain.handle('begin',async (_,options)=>{
  if(job||!voice) throw Error('Choose a voice and finish the current render first.');
  const dir=await fsp.mkdtemp(path.join(workDir,'render-'));
  const active={dir,source:voice.file,wave:voice.wave,head:Math.min(1.5,Math.max(0,options.head)),lip:Math.min(1.5,Math.max(0,options.lip)),width:options.width,height:options.height};
  job=active;
  try{
    await fsp.writeFile(path.join(dir,'source.png'),options.still);
    await fsp.writeFile(path.join(dir,'face-mask.png'),options.mask);
    await fsp.copyFile(path.join(__dirname,'engine/render.py'),path.join(dir,'render.py'));
    launch(active,ffmpeg,['-v','error','-f','image2pipe','-framerate','25','-vcodec','mjpeg','-i','pipe:0','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-crf','15','-preset','veryfast','-pix_fmt','yuv420p','body.mp4']);
  }catch(e){await cancel();throw e}
});
ipcMain.handle('frame',async (_,bytes)=>{
  const active=job;
  if(!active) throw Error('Render ended');
  await new Promise((resolve,reject)=>active.proc.stdin.write(Buffer.from(bytes),err=>err?reject(err):resolve()));
});
ipcMain.handle('finish',async ()=>{
  const active=job;
  if(!active)throw Error('Render ended');
  const check=async()=>{
    const message=await active.done;
    if(job!==active)throw Error('Render cancelled');
    if(message)throw Error(message);
  };
  try{
    active.proc.stdin.end();await check();
    const env={...process.env,AMPIXA_TH_WEIGHTS:path.join(engineDir,'weights'),HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',PYTHONUNBUFFERED:'1'};
    launch(active,path.join(engineDir,'venv/bin/python'),['render.py','source.png',active.wave,'face.mp4',String(active.head),String(active.lip)],env);
    await check();
    const w=Math.ceil(active.width/2)*2,h=Math.ceil(active.height/2)*2;
    const graph='[1:v]scale='+w+':'+h+',setsar=1,format=rgba[face];[2:v]scale='+w+':'+h+',format=gray[m];[face][m]alphamerge[head];[0:v][head]overlay=shortest=1,format=yuv420p[v]';
    launch(active,ffmpeg,['-v','error','-i','body.mp4','-i','face.mp4','-loop','1','-framerate','25','-i','face-mask.png','-i',active.source,'-filter_complex',graph,'-map','[v]','-map','3:a:0','-c:v','libx264','-crf','17','-preset','veryfast','-c:a','aac','-b:a','192k','-shortest','-movflags','+faststart','result.mp4']);
    await check();
    const name=randomUUID()+'.mp4';
    await fsp.rename(path.join(active.dir,'result.mp4'),path.join(workDir,name));
    if(latest)await fsp.rm(path.join(workDir,latest),{force:true});
    latest=name;
    return origin+'/preview/'+name;
  }finally{
    if(job===active)job=null;
    await fsp.rm(active.dir,{recursive:true,force:true});
  }
});
ipcMain.handle('sample-preview',async ()=>{
  if(latest || job) return null;
  const name=randomUUID()+'.mp4';
  await fsp.copyFile(path.join(__dirname,'assets/sample-preview.mp4'),path.join(workDir,name));
  latest=name;
  return origin+'/preview/'+name;
});
ipcMain.handle('save-video',async ()=>{
  if(!latest)throw Error('Generate a preview first.');
  const choice=await dialog.showSaveDialog(win,{defaultPath:'Talking portrait.mp4',filters:[{name:'MP4 video',extensions:['mp4']}]});
  if(choice.canceled)return;
  const temp=path.join(path.dirname(choice.filePath),'.bakebea-'+randomUUID()+'.mp4');
  try{
    await fsp.copyFile(path.join(workDir,latest),temp);await fsp.rename(temp,choice.filePath);
  }finally{await fsp.rm(temp,{force:true})}
  return choice.filePath;
});
async function cancel(){
  const active=job;
  if(!active)return;
  job=null;
  if(active.proc?.pid){
    try{process.kill(-active.proc.pid,'SIGKILL')}catch(e){if(e.code!=='ESRCH')throw e}
    await active.done;
  }
  await fsp.rm(active.dir,{recursive:true,force:true});
}
ipcMain.handle('cancel',cancel);
app.whenReady().then(async ()=>{
  workDir=await fsp.mkdtemp(path.join(app.getPath('temp'),'bakebea-'));
  sample=path.join(workDir,'studio-sample.m4a');
  await fsp.copyFile(path.join(__dirname,'assets/studio-sample.m4a'),sample);
  const roots={ui:'ui',assets:'assets',vision:'node_modules/@mediapipe/tasks-vision',speech:'node_modules/lip-sync-engine/dist'};
  protocol.handle('studio',req=>{
    const url = new URL(req.url);
    const [,key,...parts]=decodeURIComponent(url.pathname).split('/');
    if(url.hostname==='local' && key==='preview' && parts.length===1 && parts[0]===latest){
      return net.fetch(pathToFileURL(path.join(workDir,latest)).href,{headers:req.headers});
    }
    if(url.hostname!=='local' || !(Object.hasOwn(roots,key)) || parts.includes('..')) return new Response(null,{status:404});
    return net.fetch(pathToFileURL(path.join(__dirname,roots[key],...parts)).href);
  });
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
  win=new BrowserWindow({title:'BakeBea Studio',width:1320,height:875,minWidth:890,minHeight:680,backgroundColor:'#151719',titleBarStyle:'hiddenInset',trafficLightPosition:{x:18,y:20},webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,backgroundThrottling:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  await win.loadURL(origin+'/ui/index.html');
});
app.on('window-all-closed',async ()=>{await cancel(); if(workDir) await fsp.rm(workDir,{recursive:true,force:true}); app.quit()});

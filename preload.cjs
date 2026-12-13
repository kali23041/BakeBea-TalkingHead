const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('studio',{
  voice: demo=>ipcRenderer.invoke('voice',demo===true),
  saveLayer:(layer,bytes)=>ipcRenderer.invoke('save-layer',layer,bytes),
  begin: options=>ipcRenderer.invoke('begin',options),
  backdrop:(image,cutout)=>ipcRenderer.invoke('backdrop',image,cutout),
  personMask: bytes=>ipcRenderer.invoke('person-mask',bytes),
  samplePreview: ()=>ipcRenderer.invoke('sample-preview'),
  saveVideo: ()=>ipcRenderer.invoke('save-video'),
  frame: bytes=>ipcRenderer.invoke('frame',bytes),
  finish: ()=>ipcRenderer.invoke('finish'),
  cancel: ()=>ipcRenderer.invoke('cancel')
});

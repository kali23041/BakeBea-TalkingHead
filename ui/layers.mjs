import {HandLandmarker, ImageSegmenter, PoseLandmarker} from '/vision/vision_bundle.mjs';

let models;
async function loadModels(files){
  const options=name=>({baseOptions:{modelAssetPath:'/assets/'+name},runningMode:'IMAGE'});
  const segmenter=await ImageSegmenter.createFromOptions(files,{
    ...options('selfie_multiclass.tflite'),outputConfidenceMasks:true,outputCategoryMask:false
  });
  const pose=await PoseLandmarker.createFromOptions(files,options('pose_landmarker.task'));
  const hands=await HandLandmarker.createFromOptions(files,{
    ...options('hand_landmarker.task'),numHands:2,minHandDetectionConfidence:.32
  });
  return {segmenter,pose,hands};
}

function surface(width,height){
  const c=document.createElement('canvas');
  c.width=width;c.height=height;return c;
}

// Fill the occluded plate from surrounding background samples at progressively
// larger scales. Fine levels retain the original detail outside the silhouette.
function fillPlate(image,matte){
  const {width,height,data}=image;
  const plate=surface(width,height),ctx=plate.getContext('2d');
  const base=ctx.createImageData(width,height);
  base.data.set(data);
  for(let i=0;i<matte.length;i++) base.data[4*i+3]=matte[i]<.025?255:0;
  ctx.putImageData(base,0,0);
  const levels=[plate];
  while(levels.at(-1).width>1 || levels.at(-1).height>1){
    const src=levels.at(-1),small=surface(Math.ceil(src.width/2),Math.ceil(src.height/2));
    small.getContext('2d').drawImage(src,0,0,small.width,small.height);
    levels.push(small);
  }
  for(let i=levels.length-2;i>=0;i--){
    const layer=levels[i],g=layer.getContext('2d');
    g.globalCompositeOperation='destination-over';
    g.drawImage(levels[i+1],0,0,layer.width,layer.height);
    g.globalCompositeOperation='source-over';
  }
  ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#454640';ctx.fillRect(0,0,width,height);
  ctx.globalCompositeOperation='source-over';
  return plate;
}

function split(image,masks,appleMask){
  const mask=masks[0], accessories=masks[5].getAsFloat32Array();
  const width=image.width,height=image.height;
  const confidence=mask.getAsFloat32Array();
  const maskCanvas=surface(mask.width,mask.height),m=maskCanvas.getContext('2d');
  const pixels=m.createImageData(mask.width,mask.height);
  for(let i=0;i<confidence.length;i++){
    const personProbability=1-confidence[i]-accessories[i];
    const a=Math.max(0,Math.min(1,(personProbability-.12)/.76));
    pixels.data[i*4+3]=Math.round(255*a*a*(3-2*a));
  }
  m.putImageData(pixels,0,0);
  const person=surface(width,height),ctx=person.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(maskCanvas,0,0,width,height);
  if(appleMask){
    const native=surface(width,height),g=native.getContext('2d');
    g.drawImage(appleMask,0,0,width,height);
    const nativeData=g.getImageData(0,0,width,height), original=ctx.getImageData(0,0,width,height);
    for(let i=0;i<nativeData.data.length;i+=4){
      original.data[i+3]=Math.min(original.data[i+3],Math.max(0,Math.min(255,(nativeData.data[i]-20)*1.30)));
    }
    ctx.putImageData(original,0,0);
  }
  const alpha=ctx.getImageData(0,0,width,height).data;
  const matte=new Float32Array(width*height);
  for(let i=0;i<matte.length;i++) matte[i]=alpha[i*4+3]/255;
  const original=image.getContext('2d').getImageData(0,0,width,height);
  const plate=fillPlate(original,matte);
  const bg=plate.getContext('2d').getImageData(0,0,width,height).data;
  for(let i=0;i<matte.length;i++){
    const a=matte[i],p=i*4;
    // Undo the background contribution on partially covered edge pixels.
    for(let k=0;k<3;k++){
      const color=original.data[p+k];
      original.data[p+k]=color+Math.max(-22,Math.min(22,(color-bg[p+k])*(1-a)/Math.max(.04,a)));
    }
    original.data[p+3]=255*a;
  }
  ctx.putImageData(original,0,0);
  return {person,plate};
}

function blurredPlate(plate){
  const {width,height}=plate;
  const blur=surface(width,height),g=blur.getContext('2d'),r=Math.max(3,Math.round(width*.012));
  g.filter='blur('+r+'px)';g.drawImage(plate,-2*r,-2*r,width+4*r,height+4*r);
  return blur;
}

export async function analyzePerson(files,image,face,sample=false){
  models ??= loadModels(files).catch(e=>{models=null;throw e});
  const {segmenter,pose,hands}=await models;
  let layers;
  if(sample){
    const load=async path=>{
      const img=new Image();img.src=path;await img.decode();
      const c=surface(image.width,image.height);c.getContext('2d').drawImage(img,0,0);return c;
    };
    layers={person:await load('/assets/sample-cutout.png'),plate:await load('/assets/sample-backdrop.png'),inpainted:true};
  }else{
    const blob=await new Promise(resolve=>image.toBlob(resolve,'image/png'));
    const sourceBytes=new Uint8Array(await blob.arrayBuffer());
    const maskData=await studio.personMask(sourceBytes);
    const appleMask=maskData?await createImageBitmap(new Blob([maskData],{type:'image/png'})):null;
    try{segmenter.segment(image,result=>{layers=split(image,result.confidenceMasks,appleMask)})}
    finally{appleMask?.close()}
    const cutout=await new Promise(resolve=>layers.person.toBlob(resolve,'image/png'));
    const backdrop=await studio.backdrop(sourceBytes,new Uint8Array(await cutout.arrayBuffer()));
    if(backdrop){
      const bitmap=await createImageBitmap(new Blob([backdrop],{type:'image/png'}));
      layers.plate.getContext('2d').drawImage(bitmap,0,0);
      bitmap.close();
    }
    layers.inpainted=Boolean(backdrop);
  }
  layers.blur=blurredPlate(layers.plate);
  layers.source=image;
  const body=pose.detect(image).landmarks.find(p=>Math.hypot(p[0].x-face[1].x,(p[0].y-face[1].y)*image.height/image.width)<.16);
  const palms=hands.detect(image).landmarks;
  const point=p=>[p.x*image.width,p.y*image.height];
  const visible=p=>p && p.visibility>.4 && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1;
  const arms=[];
  for(const side of [0,1]){
    if(!body) break;
    const elbow=body[13+side],joint=body[15+side];
    if(!visible(elbow)||!visible(joint))continue;
    const wrist=point(joint);
    const distance=h=>Math.hypot(...point(h[0]).map((v,i)=>v-wrist[i]));
    const hand=palms.filter(h=>distance(h)<image.width*.13).sort((a,b)=>distance(a)-distance(b))[0];
    const palm=hand?point(hand[9]):point(body[19+side]);
    arms.push({elbow:point(elbow),wrist:hand?point(hand[0]):wrist,palm,hand});
  }
  return {...layers,arms};
}

// All deformation distances are measured in source pixels and scaled to the detected face.
const fragment = `precision highp float;
uniform sampler2D photo, plate, softPlate;
uniform vec2 elbow[2], wrist[2], palm[2], neck;
uniform float armAngle[2], lift, yaw, backgroundMode;
uniform vec2 size, center, mouth, axis, eyeL, eyeR, drift;
uniform float faceWidth, lipWidth, gap, jaw, roundness, blink, tilt, brow, teeth;
vec2 rotate(vec2 v,float a){return mat2(cos(a),sin(a),-sin(a),cos(a))*v;}
void main(){
  vec2 p=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  vec2 screen=p;
  vec2 down=vec2(-axis.y,axis.x);
  // Keep the hips planted and carry the shoulders and head together when breathing.
  float torso=1.-smoothstep(faceWidth*.65,faceWidth*3.5,dot(p-neck,down));
  p-=down*lift*torso;
  for(int i=0;i<2;i++){
    vec2 bone=wrist[i]-elbow[i];
    float along=clamp(dot(p-elbow[i],bone)/max(dot(bone,bone),1.),0.,1.);
    float radius=faceWidth*.39;
    float forearm=1.-smoothstep(radius*.55,radius*1.55,distance(p,elbow[i]+along*bone));
    float hand=1.-smoothstep(radius*.64,radius*1.75,distance(p,palm[i]));
    float weight=max(forearm,hand);
    p=wrist[i]+rotate(p-wrist[i],-armAngle[i]*.45*hand);
    p=elbow[i]+rotate(p-elbow[i],-armAngle[i]*weight);
  }
  float head=1.-smoothstep(-.12*faceWidth,.28*faceWidth,dot(p-neck,down));
  head*=1.-smoothstep(.73*faceWidth,1.45*faceWidth,abs(dot(p-center,axis)));
  p=neck+rotate(p-neck-drift*head,-tilt*head);
  vec2 local=(p-center)/faceWidth;
  p-=axis*yaw*faceWidth*exp(-dot(local,local)*4.)*head;
  for(int i=0;i<2;i++){
    vec2 e=i==0?eyeL:eyeR;
    vec2 d=p-e;
    float x=dot(d,axis)/faceWidth, y=dot(d,down)/faceWidth;
    float lid=exp(-x*x/.004-y*y/.00085);
    p-=down*blink*faceWidth*.045*lid;
    p+=down*brow*faceWidth*.018*exp(-x*x/.008-pow(abs((y+.11)/.07),2.));
  }
  vec2 d=p-mouth;
  float x=dot(d,axis)/lipWidth, y=dot(d,down)/lipWidth;
  float zone=exp(-x*x*2.7-y*y*4.);
  x*=1.+roundness*.23*zone;
  float arc=max(0.,1.-4.*x*x);
  float open=jaw*.21*arc;
  float seam=.025*(1.-arc);
  float top=seam-gap*.5-open*.26, bottom=seam+gap*.5+open*.74;
  float sampleY=y;
  if(y<top) sampleY+=open*.26*exp(-pow(abs(y-top)*4.,2.));
  else if(y>bottom) sampleY-=open*.74*exp(-pow((y-bottom)*2.4,2.));
  else sampleY=mix(seam-gap*.5,seam+gap*.5,clamp((y-top)/max(.0001,bottom-top),0.,1.));
  vec2 source=mouth+lipWidth*(axis*x+down*sampleY);
  vec4 fg=texture2D(photo,source/size);
  vec3 c=fg.rgb;
  float edge=min(y-top,bottom-y)*lipWidth;
  float inside=smoothstep(0.,1.1,edge)*smoothstep(.01,.08,open)*smoothstep(0.,.12,arc);
  float depth=clamp((y-top)/max(.001,bottom-top),0.,1.);
  vec3 inner=mix(vec3(.095,.042,.046),vec3(.21,.083,.083),smoothstep(.58,1.,depth));
  inner=mix(inner,vec3(.71,.65,.59),teeth*.82*(1.-smoothstep(.17,.32,depth))*arc);
  vec3 bg=texture2D(plate,screen/size).rgb;
  if(backgroundMode>.5) bg=texture2D(softPlate,screen/size).rgb;
  if(backgroundMode>1.5) bg=vec3(.16,.21,.20);
  gl_FragColor=vec4(mix(bg,mix(c,inner,inside),fg.a),1.);
}`;
export function portraitRenderer(canvas){
  const gl=canvas.getContext('webgl',{alpha:false,preserveDrawingBuffer:true});
  if(!gl) throw Error('WebGL is unavailable. Restart the app with graphics acceleration enabled.');
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,'attribute vec2 position; void main(){gl_Position=vec4(position,0.,1.);}'],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source); gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program); gl.useProgram(program);
  const vertex=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const pos=gl.getAttribLocation(program,'position');
  gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  const textures=['photo','plate','softPlate'].map((name,i)=>{
    const texture=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D,texture);
    for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
    for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program,name),i);
    return texture;
  });
  const loc=Object.fromEntries('backgroundMode elbow[0] wrist[0] palm[0] armAngle[0] lift yaw neck size center mouth axis eyeL eyeR drift faceWidth lipWidth gap jaw roundness blink tilt brow teeth'.split(' ').map(name=>[name,gl.getUniformLocation(program,name)]));
  let width=1, arms=[];
  return {
    set(image,points,layers){
      canvas.width=image.width; canvas.height=image.height;
      gl.viewport(0,0,canvas.width,canvas.height);
      for(const [i,layer] of [layers.person,layers.plate,layers.blur].entries()){
        gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D,textures[i]);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,layer);
      }
      arms=layers.arms;
      for(const key of ['elbow','wrist','palm']){
        gl.uniform2fv(loc[key+'[0]'],[0,1].flatMap(i=>arms[i]?.[key]||[-10000,-10000]));
      }
      const pt=i=>[points[i].x*canvas.width,points[i].y*canvas.height];
      const avg=(i,j)=>pt(i).map((v,k)=>(v+pt(j)[k])/2);
      const delta=(i,j)=>pt(i).map((v,k)=>pt(j)[k]-v);
      const lips=delta(61,291), w=Math.hypot(...lips);
      width=Math.hypot(...delta(234,454));
      const chin=pt(152);
      const vectors={neck:[chin[0],chin[1]+width*.19],size:[canvas.width,canvas.height],center:avg(10,152),mouth:avg(13,14),axis:lips.map(v=>v/w),eyeL:avg(33,133),eyeR:avg(362,263)};
      for(const [k,v] of Object.entries(vectors)) gl.uniform2fv(loc[k],v);
      gl.uniform1f(loc.faceWidth,width); gl.uniform1f(loc.lipWidth,w);
      gl.uniform1f(loc.gap,Math.min(.25,Math.hypot(...delta(13,14))/w));
    },
    draw(t,shape,level,motion,gestures,rhythm,background){
      const [jaw,roundness,teeth]=shape;
      const blinkAt=Math.min(Math.abs((t+1.2)%3.87-2),Math.abs((t+.2)%7.17-3));
      const {nod,beat,turn}=rhythm;
      const sway=Math.sin(t*.94)*.55+Math.sin(t*1.63)*.32;
      gl.uniform2f(loc.drift,width*motion*(.021*sway+.025*turn),width*motion*.042*nod);
      gl.uniform1fv(loc['armAngle[0]'],[0,1].map(i=>{
        const arm=arms[i];
        if(!arm) return 0;
        const direction=arm.wrist[0]>=arm.elbow[0]?-1:1;
        return gestures*direction*(beat*.145+turn*.043)*(i===0?1:.79);
      }));
      const values={jaw,roundness,teeth,backgroundMode:background,lift:width*.012*motion*Math.sin(t*1.54),
        yaw:motion*(.034*turn+.012*sway),tilt:motion*(.03*sway+.046*turn+.016*nod),
        blink:Math.exp(-Math.pow(blinkAt/.087,2))*motion,brow:(.4*level+.6*Math.max(0,nod))*motion};
      for(const [k,v] of Object.entries(values)) gl.uniform1f(loc[k],v);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
  };
}

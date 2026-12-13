// Detect spaced vocal accents, then give each accent a preparation, stroke and release.
// Precomputing the curves keeps seeking, preview and export frame-identical.
export function speechMotion(energy){
  const frames=energy.map(()=>({nod:0,beat:0,turn:0}));
  let last=-30,count=0;
  for(let i=2;i<energy.length-1;i++){
    const v=energy[i];
    if(i-last<11 || v<.13 || v<energy[i+1] || v<energy[i-1]) continue;
    const preceding=Math.min(...energy.slice(Math.max(0,i-10),i));
    const strength=Math.min(1,2.3*(v-preceding));
    if(strength<.17)continue;
    last=i;
    const direction=Math.cos(++count*2.39996);
    for(let j=Math.max(0,i-8);j<Math.min(frames.length,i+20);j++){
      const t=(j-i)/25;
      const bell=(center,width)=>Math.exp(-(((t-center)/width)**2));
      frames[j].nod+=strength*(bell(.09,.14)-.42*bell(-.14,.13)-.22*bell(.38,.2));
      frames[j].beat+=strength*(bell(.02,.23)-.30*bell(.39,.20));
      frames[j].turn+=strength*direction*bell(.12,.34);
    }
  }
  return frames;
}

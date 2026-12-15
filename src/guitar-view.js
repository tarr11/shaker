// Decorative neck, fretboard and headstock for the string + board bench.
// None of this is simulated: the nut is a fixed support in the physics.
import {BOARD_REST_Y} from './bridge-view.js';
import {BRIDGE_U,HOLE_U,HOLE_RADIUS} from './plate-modes.js';

const NUT_X=-2.3,SCALE=3;               // world units: nut position and scale length
const NUT_Y=-.06;                       // fretboard surface just under the string at the nut

// Faces of a hexahedron given its 8 corners: [bottom 4 ..., top 4 ...], each ring
// ordered (x0,z-),(x1,z-),(x1,z+),(x0,z+).
function hexFaces(v,colors){
  const f=[[0,1,2,3],[4,5,6,7],[0,1,5,4],[3,2,6,7],[0,3,7,4],[1,2,6,5]];
  return f.map((idx,i)=>({p:idx.map(j=>v[j]),color:colors[i]}));
}
function slab(x0,x1,top0,top1,thick,half0,half1,colors){
  const ring=(y0,y1)=>[[x0,y0,-half0],[x1,y1,-half1],[x1,y1,half1],[x0,y0,half0]];
  return hexFaces([...ring(top0-thick,top1-thick),...ring(top0,top1)],colors);
}

export function drawGuitarNeck(scene,cfg){
  const ctx=scene.ctx,project=p=>scene.project(p);
  // The saddle sits at BRIDGE_U of the body length, under the string's end (x = .7).
  const scale=3/cfg.length,bodyX=.7-BRIDGE_U*cfg.plateLength*scale;   // neck end of the body
  // The fretboard runs onto the top and stops just short of the sound hole.
  const overBody=Math.max(0,(HOLE_U*cfg.plateLength-HOLE_RADIUS-.006)*scale);
  const joinY=BOARD_REST_Y+.04,slope=(joinY-NUT_Y)/(bodyX-NUT_X);
  const yAt=x=>NUT_Y+(x-NUT_X)*slope,halfAt=x=>.1+(x-NUT_X)/(bodyX-NUT_X)*.03;
  const neck=['#5e3820','#3a2418','#6f4428','#6f4428','#5a361f','#5a361f'];
  const head=['#4c2d19','#2f1d13','#5e3820','#5e3820','#4c2d19','#4c2d19'];
  const faces=[
    // Neck shaft under the fretboard.
    ...slab(NUT_X,bodyX,yAt(NUT_X)-.025,yAt(bodyX)-.025,.13,halfAt(NUT_X)*.95,halfAt(bodyX)*.95,neck),
    // Fretboard (rosewood) and headstock angled back from the nut.
    ...slab(NUT_X,bodyX+overBody,yAt(NUT_X),yAt(bodyX)+overBody*slope,.025,halfAt(NUT_X),halfAt(bodyX),['#2a1a10','#3a2418','#2a1a10','#2a1a10','#2a1a10','#2a1a10']),
    ...slab(NUT_X-.78,NUT_X,NUT_Y-.2,NUT_Y-.02,.05,.13,.105,head),
  ];
  faces.sort((a,b)=>b.p.reduce((s,p)=>s+project(p)[2],0)-a.p.reduce((s,p)=>s+project(p)[2],0));
  for(const face of faces){
    ctx.fillStyle=face.color;ctx.strokeStyle='#d9b88a30';ctx.lineWidth=1;ctx.beginPath();
    face.p.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.closePath();ctx.fill();ctx.stroke();
  }
  // Frets at equal-temperament positions along the actual scale length.
  const lastX=bodyX+overBody;
  for(let n=1;n<=24;n++){
    const x=NUT_X+SCALE*(1-2**(-n/12));if(x>lastX)break;
    const y=yAt(x)+.002,h=halfAt(Math.min(x,bodyX));scene.line([[x,y,-h],[x,y,h]],'#d8d1bf',2);
  }
  for(const n of [3,5,7,9,12,15,17]){
    const mid=NUT_X+SCALE*(1-(2**(-(n-1)/12)+2**(-n/12))/2);if(mid>lastX)continue;
    const offsets=n===12?[-.05,.05]:[0];
    for(const z of offsets){const q=project([mid,yAt(mid)+.003,z]);ctx.fillStyle='#e8e0cc';ctx.beginPath();ctx.arc(q[0],q[1],2.5,0,2*Math.PI);ctx.fill();}
  }
  // Bone nut where the string's fixed support is.
  const nut=slab(NUT_X-.02,NUT_X+.02,.0,.0,.07,.105,.105,['#e9e2cf','#f2ecdc','#d9d2bf','#d9d2bf','#cfc8b4','#cfc8b4']);
  nut.sort((a,b)=>b.p.reduce((s,p)=>s+project(p)[2],0)-a.p.reduce((s,p)=>s+project(p)[2],0));
  for(const face of nut){ctx.fillStyle=face.color;ctx.beginPath();face.p.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.closePath();ctx.fill();}
}

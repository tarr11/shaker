import {BRIDGE_U} from './plate-modes.js';
// A schematic of the existing massless spring coupling, not new solver geometry.
// Both endpoints always use the same displacement gain.
export const BOARD_REST_Y=-.12;
// World x of the body centre. The string ends at x = .7 over the saddle, which
// sits at BRIDGE_U of the body length on the guitar (the centre on the rectangle).
// World z of the body centre line: the high E sits stringOffset to the treble side.
export function bodyCenterZ(cfg){return cfg.board==='guitar'?-(cfg.stringOffset??0)*3/cfg.length:0;}
export function bodyCenterX(cfg){return .7+(cfg.board==='guitar'?(.5-BRIDGE_U)*cfg.plateLength*3/cfg.length:0);}
export function bridgeGeometry(stringMotion,boardMotion,gain=400){
  const anchor=[.7,stringMotion*gain,0],mount=[.7,BOARD_REST_Y+boardMotion*gain,0];
  return {anchor,mount,baseTop:mount[1]+.04,saddleBottom:anchor[1]-.035};
}
function line(ctx,project,points,color,width=2){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();points.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.stroke();}
export function drawBox(ctx,project,center,size,colors){
  const vertices=[];for(const z of [-1,1])for(const y of [-1,1])for(const x of [-1,1])vertices.push(center.map((v,i)=>v+[x,y,z][i]*size[i]/2));
  const faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]].map((indices,i)=>({p:indices.map(j=>vertices[j]),color:colors[i%colors.length]}));
  faces.sort((a,b)=>b.p.reduce((s,p)=>s+project(p)[2],0)-a.p.reduce((s,p)=>s+project(p)[2],0));
  for(const face of faces){ctx.fillStyle=face.color;ctx.strokeStyle='#eadbb580';ctx.lineWidth=1;ctx.beginPath();face.p.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.closePath();ctx.fill();ctx.stroke();}
}
export function drawBridge(ctx,project,geometry,force,{detail=false}={}){
  const {anchor,mount,baseTop,saddleBottom}=geometry;
  // Classical tie-block bridge, to scale (world units are 4.6 per metre):
  // a 28 × 180 mm rosewood foot glued to the top, the tie block behind it.
  drawBox(ctx,project,[.73,mount[1]+.02,0],[.13,.04,.83],['#3b2216','#5a3422','#4a2b1c']);
  drawBox(ctx,project,[.81,mount[1]+.035,0],[.07,.07,.42],['#3b2216','#5a3422','#4a2b1c']);
  const color=Math.abs(force)<1e-8?'#b4c3c7':force>0?'#f2c078':'#7fd9e4';
  for(const z of [-.18,.18]){
    const coil=Array.from({length:25},(_,i)=>[.7+(i===0||i===24?0:Math.sin(i*Math.PI/2)*.055),baseTop+(saddleBottom-baseTop)*i/24,z]);
    line(ctx,project,coil,color,detail?3:2);
  }
  // Bone saddle carrying the string end; the springs between it and the foot are the bridge spring.
  drawBox(ctx,project,[.7,anchor[1],0],[.03,.07,.38],['#e9e2cf','#f2ecdc','#d9d2bf']);
  const eye=Array.from({length:25},(_,i)=>[anchor[0]-.081,anchor[1]+.024*Math.sin(i*Math.PI/12),.024*Math.cos(i*Math.PI/12)]);
  line(ctx,project,eye,'#ffe4aa',detail?3:2);
  if(detail){
    line(ctx,project,[[.05,anchor[1]-.02,0],anchor],'#82eee1',4);
    const sign=Math.sign(force);
    if(sign)for(const [x,y,direction] of [[1.02,mount[1],sign],[.38,anchor[1],-sign]]){
      const end=[x,y+direction*.22,.15];line(ctx,project,[[x,y,.15],end],color,2);
      line(ctx,project,[[x-.04,end[1]-direction*.07,.15],end,[x+.04,end[1]-direction*.07,.15]],color,2);
    }
  }
}
export function detailGain(result,stringMotion,boardMotion,boost=100){
  if(result&&!result.bridgeDisplayRange){
    let relative=0,absolute=0;const k=result.cfg.bridgeStiffness;
    if(k>0)for(let i=0;i<result.bridgeForce.length;i++){const jump=result.bridgeForce[i]/k,board=result.boardDisplacement[i];relative=Math.max(relative,Math.abs(jump));absolute=Math.max(absolute,Math.abs(board),Math.abs(board+jump));}
    result.bridgeDisplayRange={relative,absolute};
  }
  const range=result?.bridgeDisplayRange||{relative:Math.abs(stringMotion-boardMotion),absolute:Math.max(Math.abs(stringMotion),Math.abs(boardMotion))};
  const maximum=Math.min(12000,.12/Math.max(range.relative,1e-12),.25/Math.max(range.absolute,1e-12));
  return Math.min(maximum,400+(maximum-400)*(boost-1)/99);
}
export function drawBridgeDetail(scene,canvas,stringMotion,boardMotion,force,result){
  const rect=canvas.getBoundingClientRect(),w=Math.round(rect.width),h=Math.round(rect.height);if(!w||!h)return;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const ctx=canvas.getContext('2d');ctx.fillStyle='#13232a';ctx.fillRect(0,0,w,h);
  const gain=detailGain(result,stringMotion,boardMotion,scene.bridgeDetailBoost??100),geometry=bridgeGeometry(stringMotion,boardMotion,gain);
  const project=p=>{const x=p[0]-.7,y=p[1]+.15,z=p[2],c=Math.cos(scene.yaw),s=Math.sin(scene.yaw),cp=Math.cos(scene.pitch),sp=Math.sin(scene.pitch),u=c*x+s*z,v=-s*x+c*z,yy=cp*y-sp*v,zz=sp*y+cp*v,k=Math.min(w,h)*4.3/(6+zz);return [w/2+u*k,h*.5-yy*k,zz];};
  drawBox(ctx,project,[.7,geometry.mount[1]-.025,0],[1.05,.05,.88],['#685238','#7d6644','#927b50']);
  drawBridge(ctx,project,geometry,force,{detail:true});
  ctx.font='12px sans-serif';ctx.fillStyle='#9eb6bc';ctx.fillText('STRING ANCHOR',12,20);ctx.fillText('MOUNTED ON SOUNDBOARD',12,h-13);
  Object.assign(canvas.dataset,{stringMotion:String(stringMotion),boardMotion:String(boardMotion),force:String(force),gain:String(gain)});
  if(scene.bridgeForceOutput)scene.bridgeForceOutput.textContent=Math.abs(force)<1e-8?'No bridge force':`${Math.abs(force).toPrecision(3)} N ${force>0?'pulling the board up':'pushing the board down'} · equal opposite force on string`;
  if(scene.bridgeScaleOutput)scene.bridgeScaleOutput.textContent=`Motion ×${Math.round(gain/(3/(result?.cfg.length||scene.setup.length)))} on both sides · spring symbol shows the model’s compliance`;
}

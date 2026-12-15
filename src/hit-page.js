// The prop bench: hit a simulated object anywhere, change its material and size, hear the result.
import {MATERIALS} from './props.js';
import {retune,strike,nearestNode} from './impact.js';

const OBJECTS=['mug','bottle','pipe','crate'];
const STRIKERS={
  knuckle:{label:'Knuckle',material:'knuckle',radius:.012,mass:.06},
  rod:{label:'Steel rod',material:'steel',radius:.004,mass:.02},
  mallet:{label:'Rubber mallet',material:'rubber',radius:.025,mass:.15},
  floor:{label:'Drop on concrete',material:'concrete',radius:.01,mass:Infinity},
};
// What each material looks like on the bench (surface colour only; it has no effect on the sound).
const LOOK={steel:[118,130,140],aluminium:[176,184,190],glass:[126,176,168],ceramic:[226,222,210],concrete:[150,150,144],pine:[214,176,120],oak:[150,104,62],plastic:[66,120,190],rubber:[52,54,56],diamond:[190,222,240]};
// One-tap combinations: object, material, size, striker, speed (m/s) and where it is hit (metres, at real size).
const SPOT={mug:{side:[.039,0,.045],rim:[.04,0,.095],base:[.038,0,0]},bottle:{side:[.037,0,.09],neck:[.0135,0,.27],base:[.036,0,0]},pipe:{end:[.0225,0,.03],middle:[.0225,0,.5],base:[.0225,0,0]},crate:{top:[.25,.175,.3],side:[.5,.08,.07],base:[0,0,0]}};
const P=(label,name,material,scale,striker,speed,spot)=>({label,name,material,scale,striker,speed,spot});
const PRESETS=[
  ['As they are',[P('Mug, steel rod on the rim','mug','ceramic',1,'rod',1,'rim'),P('Mug, knuckle','mug','ceramic',1,'knuckle',1,'side'),P('Mug, dropped','mug','ceramic',1,'floor',2,'base'),
    P('Bottle, steel rod','bottle','glass',1,'rod',1,'side'),P('Bottle, knuckle on the neck','bottle','glass',1,'knuckle',1,'neck'),
    P('Pipe, steel rod','pipe','steel',1,'rod',1.5,'end'),P('Pipe, dropped','pipe','steel',1,'floor',2.5,'base'),
    P('Crate, knuckle','crate','pine',1,'knuckle',1.5,'top'),P('Crate, mallet','crate','pine',1,'mallet',2.5,'side'),P('Crate, dropped','crate','pine',1,'floor',2,'base')]],
  ['Changed, but could exist',[P('Steel mug, rod','mug','steel',1,'rod',1,'rim'),P('Plastic mug, knuckle','mug','plastic',1,'knuckle',1,'side'),P('Plastic bottle, dropped','bottle','plastic',1,'floor',2,'base'),
    P('Aluminium pipe, rod','pipe','aluminium',1,'rod',1.5,'end'),P('Short steel pipe (25 cm), rod','pipe','steel',.25,'rod',1,'end'),P('Plastic pipe, dropped','pipe','plastic',1,'floor',2.5,'base'),
    P('Oak crate, knuckle','crate','oak',1,'knuckle',1.5,'top'),P('Double-size pine crate, mallet','crate','pine',2,'mallet',2.5,'top'),P('Steel crate, rod','crate','steel',1,'rod',1.5,'side')]],
  ['Could not exist',[P('Diamond mug, rod','mug','diamond',1,'rod',1,'rim'),P('Mug 4× size, mallet','mug','ceramic',4,'mallet',2.5,'side'),P('Rubber mug, knuckle','mug','rubber',1,'knuckle',1.5,'side'),
    P('Concrete bottle, rod','bottle','concrete',1,'rod',1.5,'side'),P('Steel bottle 4× size, mallet','bottle','steel',4,'mallet',3,'side'),
    P('Glass pipe, rod','pipe','glass',1,'rod',1,'middle'),P('Diamond pipe, dropped','pipe','diamond',1,'floor',2,'base'),
    P('Glass crate, rod','crate','glass',1,'rod',1.5,'top'),P('Quarter-size glass crate, rod','crate','glass',.25,'rod',1,'top'),P('Diamond crate, dropped','crate','diamond',1,'floor',1.5,'base')]],
];
const $=id=>document.getElementById(id);
const state={name:'mug',striker:'knuckle',material:null,scale:1,yaw:.7,pitch:.35};
const bases={};let obj=null,bound=1,marks=[];

async function load(name){
  if(bases[name])return bases[name];
  const res=await fetch(`props/${name}.json`);if(!res.ok)throw new Error(`Could not load the ${name} (${res.status}).`);
  const head=await res.json(),bin=atob(head.data),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);delete head.data;
  const buf=bytes.buffer,nn=head.nodes,ne=head.facets,N=head.hz.length;let o=0;
  const nodes=new Float32Array(buf,o,3*nn);o+=12*nn;const quads=new Int32Array(buf,o,4*ne);o+=16*ne;const scales=new Float32Array(buf,o,N);o+=4*N;const packed=new Int16Array(buf,o,N*3*nn);
  const modes=head.hz.map((hz,n)=>{const shape=new Float32Array(3*nn),s=scales[n];for(let i=0;i<3*nn;i++)shape[i]=packed[n*3*nn+i]*s;return {hz,shape};});
  return bases[name]={head,mesh:{nodes,quads},material:MATERIALS[head.material],modes,centre:head.centre,mass:head.mass};
}

const busy=on=>{$('busy').hidden=!on;};
const later=fn=>new Promise(r=>requestAnimationFrame(()=>setTimeout(()=>r(fn()),0)));

// Build the current version from its solved original (needs that original to be loaded). Recent versions are kept.
const built=new Map();
function build(){
  const key=`${state.name}|${state.material}|${state.scale.toFixed(3)}`;obj=built.get(key);
  if(!obj){obj=retune(bases[state.name],{material:MATERIALS[state.material],scale:state.scale});built.set(key,obj);if(built.size>6)built.delete(built.keys().next().value);}
  const n=obj.mesh.nodes;bound=0;for(let i=0;i<n.length;i+=3)bound=Math.max(bound,Math.hypot(n[i]-obj.centre[0],n[i+1]-obj.centre[1],n[i+2]-obj.centre[2]));
  marks=[];lastHit='';describe();draw();
}
async function rebuild(){
  busy(true);
  try{const base=await load(state.name);state.material??=base.head.material;await later(build);}
  catch(e){$('facts').textContent=e.message;}
  busy(false);
}

const length=m=>m>=1?`${m.toFixed(2)} m`:m>=.1?`${(m*100).toFixed(0)} cm`:`${(m*100).toFixed(1)} cm`;
const weight=kg=>kg>=1?`${kg.toFixed(kg<10?1:0)} kg`:`${(kg*1000).toFixed(0)} g`;
const pitch=hz=>hz>=1000?`${(hz/1000).toFixed(hz<10000?1:0)} kHz`:`${hz.toFixed(0)} Hz`;
let lastHit='';
function describe(){
  const n=obj.mesh.nodes,lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(let i=0;i<n.length;i++){lo[i%3]=Math.min(lo[i%3],n[i]);hi[i%3]=Math.max(hi[i%3],n[i]);}
  const longest=Math.max(hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2]),m=obj.modes;
  let html=`<b>${state.material[0].toUpperCase()+state.material.slice(1)} ${state.name}</b>, ${length(longest)} at its longest, ${weight(obj.mass)}. `;
  html+=m.length?`${m.length} resonances from ${pitch(m[0].hz)} to ${pitch(m.at(-1).hz)}.`:'No resonances in the range of hearing.';
  if(m.length&&m.at(-1).hz<6000)html+=` <span class="warn">Only resonances up to ${pitch(m.at(-1).hz)} were solved for this version, so it sounds duller than it should.</span>`;
  if(lastHit)html+=`<br>${lastHit}`;
  $('facts').innerHTML=html;
}

// ---- view ----
const canvas=$('view'),ctx=canvas.getContext('2d');
function axes(){const cy=Math.cos(state.yaw),sy=Math.sin(state.yaw),cp=Math.cos(state.pitch),sp=Math.sin(state.pitch);
  return {right:[-sy,cy,0],up:[-cy*sp,-sy*sp,cp],fwd:[cy*cp,sy*cp,sp]};}          // fwd points from the object to the eye
let projected=null;
function draw(){
  const dpr=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);if(!obj)return;
  const {right,up,fwd}=axes(),c=obj.centre,n=obj.mesh.nodes,q=obj.mesh.quads,nn=n.length/3,k=.44*Math.min(w,h)/bound;
  const X=new Float32Array(nn),Y=new Float32Array(nn);
  for(let i=0;i<nn;i++){const a=n[3*i]-c[0],b=n[3*i+1]-c[1],d=n[3*i+2]-c[2];X[i]=w/2+k*(a*right[0]+b*right[1]+d*right[2]);Y[i]=h/2-k*(a*up[0]+b*up[1]+d*up[2]);}
  const fr=obj.frames,order=fr.map((f,e)=>e),depth=fr.map(f=>(f.centre[0]-c[0])*fwd[0]+(f.centre[1]-c[1])*fwd[1]+(f.centre[2]-c[2])*fwd[2]);
  order.sort((a,b)=>depth[a]-depth[b]);
  const col=LOOK[state.material]??[160,160,160],light=[.35*right[0]+.55*up[0]+.75*fwd[0],.35*right[1]+.55*up[1]+.75*fwd[1],.35*right[2]+.55*up[2]+.75*fwd[2]];
  ctx.lineWidth=.6;ctx.lineJoin='round';
  for(const e of order){const f=fr[e],facing=f.normal[0]*fwd[0]+f.normal[1]*fwd[1]+f.normal[2]*fwd[2],s=facing>=0?1:-1;
    const lit=Math.max(0,s*(f.normal[0]*light[0]+f.normal[1]*light[1]+f.normal[2]*light[2])),sh=(facing>=0?.42:.22)+(facing>=0?.62:.3)*lit;
    const rgb=`rgb(${Math.min(255,col[0]*sh)|0},${Math.min(255,col[1]*sh)|0},${Math.min(255,col[2]*sh)|0})`;
    ctx.beginPath();ctx.moveTo(X[q[4*e]],Y[q[4*e]]);for(let a=1;a<4;a++)ctx.lineTo(X[q[4*e+a]],Y[q[4*e+a]]);ctx.closePath();ctx.fillStyle=rgb;ctx.strokeStyle=rgb;ctx.fill();ctx.stroke();}
  projected={X,Y,order,fwd};
  const now=performance.now(),accent=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();marks=marks.filter(m=>now-m.t<700);
  for(const m of marks){const a=(now-m.t)/700;ctx.beginPath();ctx.arc(X[m.node],Y[m.node],4+26*a,0,2*Math.PI);ctx.strokeStyle=accent;ctx.globalAlpha=1-a;ctx.lineWidth=2.5;ctx.stroke();ctx.globalAlpha=1;}
  if(marks.length)requestAnimationFrame(draw);
}
// The facet nearest the eye under a point on the screen, and its corner closest to that point.
function pick(x,y){
  if(!projected)return null;const {X,Y,order,fwd}=projected,q=obj.mesh.quads;
  for(let o=order.length-1;o>=0;o--){const e=order[o];let inside=true,sign=0;
    for(let a=0;a<4;a++){const i=q[4*e+a],j=q[4*e+(a+1)%4],cr=(X[j]-X[i])*(y-Y[i])-(Y[j]-Y[i])*(x-X[i]);if(cr!==0){if(sign===0)sign=Math.sign(cr);else if(Math.sign(cr)!==sign){inside=false;break;}}}
    if(!inside)continue;
    let node=q[4*e],best=Infinity;for(let a=0;a<4;a++){const i=q[4*e+a],d=(X[i]-x)**2+(Y[i]-y)**2;if(d<best){best=d;node=i;}}
    const f=obj.frames[e],outside=f.normal[0]*fwd[0]+f.normal[1]*fwd[1]+f.normal[2]*fwd[2]>=0;
    return {node,outside};}
  return null;
}

// ---- sound ----
const speedOf=v=>.15*Math.pow(6/.15,v);          // slider 0…1 → 0.15…6 m/s
const sliderOf=v=>Math.log(v/.15)/Math.log(6/.15);
function hit(p){
  const {fwd}=axes(),s=p.outside?-1:1,nm=obj.normals,d=[s*nm[3*p.node],s*nm[3*p.node+1],s*nm[3*p.node+2]];
  const dist=1+bound,listener=[obj.centre[0]+dist*fwd[0],obj.centre[1]+dist*fwd[1],obj.centre[2]+dist*fwd[2]];
  // Long enough for the slowest audible resonance to fall by 60 dB.
  let seconds=.4;const loss=obj.material.loss;for(const m of obj.modes){if(m.hz<30)continue;seconds=Math.max(seconds,6.9/(loss*Math.PI*m.hz+m.radiationDecay));}seconds=Math.min(8,seconds+.05);
  const striker=STRIKERS[state.striker],speed=speedOf(+$('speed').value),t0=performance.now();
  const r=strike(obj,{node:p.node,direction:d,striker,speed,listener,seconds});
  let peak=0;for(const v of r.audio)if(Math.abs(v)>peak)peak=Math.abs(v);
  // Full scale is 0.4 Pa (86 dB) at the top listening level. Anything louder is turned down to fit, and the readout says by how much.
  const full=.4/(+$('level').value),over=peak>full?20*Math.log10(peak/full):0,gain=1/Math.max(full,peak);
  // Played as a sound file through an <audio> element: on a phone that still plays with the ringer switched to silent.
  const n=r.audio.length,wav=new DataView(new ArrayBuffer(44+2*n)),text=(o,t)=>{for(let i=0;i<t.length;i++)wav.setUint8(o+i,t.charCodeAt(i));};
  text(0,'RIFF');wav.setUint32(4,36+2*n,true);text(8,'WAVEfmt ');wav.setUint32(16,16,true);wav.setUint16(20,1,true);wav.setUint16(22,1,true);wav.setUint32(24,48000,true);wav.setUint32(28,96000,true);wav.setUint16(32,2,true);wav.setUint16(34,16,true);text(36,'data');wav.setUint32(40,2*n,true);
  for(let i=0;i<n;i++)wav.setInt16(44+2*i,Math.round(32767*Math.max(-1,Math.min(1,r.audio[i]*gain))),true);
  const url=URL.createObjectURL(new Blob([wav.buffer],{type:'audio/wav'})),el=new Audio(url);el.addEventListener('ended',()=>URL.revokeObjectURL(url));
  el.play().catch(e=>{lastHit=`<span class="warn">The browser refused to play the sound (${e.message}).</span>`;describe();});
  const spl=peak>0?20*Math.log10(peak/2e-5):0;
  lastHit=`Last hit: in contact for ${r.contactMs<1?r.contactMs.toFixed(2):r.contactMs.toFixed(1)} ms, peak ${spl.toFixed(0)} dB at ${dist.toFixed(1)} m`+(over>.5?`, turned down ${over.toFixed(0)} dB to fit`:'')+`. Calculated in ${(performance.now()-t0).toFixed(0)} ms.`;
  describe();marks.push({node:p.node,t:performance.now()});draw();
}

// ---- controls ----
function choices(el,items,get,set){
  el.innerHTML='';for(const [key,label] of items){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.key=key;b.addEventListener('click',()=>{set(key);mark();});el.append(b);}
  const mark=()=>{for(const b of el.children)b.setAttribute('aria-pressed',String(b.dataset.key===get()));};mark();return mark;
}
const cap=s=>s[0].toUpperCase()+s.slice(1);
let preset=null;
const clearPreset=()=>{preset=null;markPresets();};
const markObject=choices($('objects'),OBJECTS.map(k=>[k,cap(k)]),()=>state.name,k=>{state.name=k;state.material=null;state.scale=1;clearPreset();sync();rebuild();});
choices($('strikers'),Object.entries(STRIKERS).map(([k,s])=>[k,s.label]),()=>state.striker,k=>{state.striker=k;clearPreset();sync();});
const markMaterial=choices($('materials'),Object.keys(LOOK).map(k=>[k,cap(k)]),()=>state.material,k=>{state.material=k;clearPreset();rebuild();});
function sync(){
  const v=speedOf(+$('speed').value);$('speedOut').textContent=`${v.toFixed(v<1?2:1)} m/s`+(state.striker==='floor'?`, a fall of ${length(v*v/19.62)}`:'');
  $('size').value=Math.log(state.scale)/Math.log(4);$('sizeOut').textContent=`${state.scale<1?state.scale.toFixed(2):state.scale.toFixed(1)}× real size`;
  markMaterial();markObject();
  $('note').textContent=state.striker==='floor'?'A drop is one impact at the spot you tap. The floor itself is silent, and there is no bounce or rattle yet.':'Only the object you hit makes sound: the thing hitting it is silent apart from its click.';
}
$('speed').addEventListener('input',sync);
$('size').addEventListener('input',()=>{clearPreset();state.scale=Math.pow(4,+$('size').value);sync();});
$('size').addEventListener('change',rebuild);
$('reset').addEventListener('click',()=>{clearPreset();state.material=bases[state.name]?.head.material??null;state.scale=1;sync();rebuild();});

const stage=$('stage');let down=null;
stage.addEventListener('pointerdown',e=>{stage.setPointerCapture(e.pointerId);down={x:e.clientX,y:e.clientY,yaw:state.yaw,pitch:state.pitch,moved:false};});
stage.addEventListener('pointermove',e=>{if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;if(!down.moved&&Math.hypot(dx,dy)<8)return;down.moved=true;
  state.yaw=down.yaw-dx*.01;state.pitch=Math.max(-1.5,Math.min(1.5,down.pitch+dy*.01));draw();});
let dragged=false;
stage.addEventListener('pointerup',()=>{dragged=!!down?.moved;down=null;});
stage.addEventListener('click',e=>{if(dragged||!obj)return;const r=canvas.getBoundingClientRect(),p=pick(e.clientX-r.left,e.clientY-r.top);if(p)hit(p);});
stage.addEventListener('pointercancel',()=>{down=null;});
new ResizeObserver(draw).observe(stage);

// Presets: one tap sets everything and plays the hit. Everything is done inside the tap so the browser allows the sound.
function markPresets(){for(const b of document.querySelectorAll('#presets button'))b.setAttribute('aria-pressed',String(b.preset===preset));}
for(const [title,list] of PRESETS){
  const h=document.createElement('h2');h.textContent=title;const box=document.createElement('div');box.className='choices';
  for(const p of list){const b=document.createElement('button');b.type='button';b.textContent=p.label;b.preset=p;b.disabled=true;
    b.addEventListener('click',()=>{
      const same=preset===p;preset=p;Object.assign(state,{name:p.name,material:p.material,scale:p.scale,striker:p.striker});$('speed').value=sliderOf(p.speed);sync();markPresets();
      if(!same)build();
      hit({node:nearestNode(obj,SPOT[p.name][p.spot].map(v=>v*p.scale)),outside:true});
    });box.append(b);}
  $('presets').append(h,box);
}
Promise.all(OBJECTS.map(load)).then(()=>{for(const b of document.querySelectorAll('#presets button'))b.disabled=false;state.material=bases[state.name].head.material;sync();build();}).catch(e=>{$('facts').textContent=e.message;});

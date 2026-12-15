// Render the listening set: each prop struck with a knuckle, tapped with a steel rod and dropped on concrete.
// usage: node render.mjs <out dir> [prop …]   (options via env: MATERIAL=diamond SCALE=3 TAG=name)
import fs from 'fs';import {PROPS} from '../../src/props.js';import {buildObject,strike} from '../../src/impact.js';
const out=process.argv[2],which=process.argv.slice(3),R=48000;fs.mkdirSync(out,{recursive:true});
const POINTS={mug:[[.04,0,.095],[.039,0,.045],[.038,0,0]],bottle:[[.037,0,.09],[.0135,0,.27],[.036,0,0]],pipe:[[.0225,0,.03],[.0225,0,.5],[.0225,0,0]],
  crate:[[.25,.175,.3],[.5,.08,.07],[0,0,0]],box:[[.2,.15,.25],[.4,.07,.06],[0,0,0]]};
const RING={mug:.7,bottle:1.0,pipe:2.6,crate:.6,box:.5};
const STRIKERS={knuckle:{material:'knuckle',radius:.012,mass:.06},rod:{material:'steel',radius:.004,mass:.02},floor:{material:'concrete',radius:.01,mass:Infinity}};
export function wav(file,y,gain){const n=y.length,b=Buffer.alloc(44+2*n);b.write('RIFF',0);b.writeUInt32LE(36+2*n,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(R,24);b.writeUInt32LE(2*R,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(2*n,40);
  for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,y[i]*gain))*32767),44+2*i);fs.writeFileSync(file,b);}
const spl=p=>20*Math.log10(p/2e-5+1e-30);
for(const k of which.length?which:Object.keys(PROPS)){
  const t0=Date.now(),scale=+(process.env.SCALE||1),obj=buildObject({...PROPS[k],material:process.env.MATERIAL||PROPS[k].material,maxHz:PROPS[k].maxHz/Math.min(1,scale),...JSON.parse(process.env.PROP||'{}')},{scale,material:JSON.parse(process.env.MAT||'{}')}),pts=POINTS[k].map(p=>p.map(v=>v*scale)),sec=RING[k]*(process.env.RING?+process.env.RING:1);
  const parts=[],log=[];
  const hit=(name,striker,point,speed)=>{const r=strike(obj,{point,striker,speed,seconds:sec});let pk=0;for(const v of r.audio)pk=Math.max(pk,Math.abs(v));parts.push(r.audio);log.push(`${name} ${speed} m/s: contact ${r.contactMs.toFixed(2)} ms, peak force ${r.peakForce.toFixed(0)} N, ${spl(pk).toFixed(0)} dB SPL peak at 1 m`);};
  for(const [sname,pt] of [['knuckle',0],['knuckle',1],['rod',0],['rod',1]])for(const v of [.3,.8,2])hit(`${sname} at ${pt?'B':'A'}`,STRIKERS[sname],pts[pt],v);
  for(const v of [1.4,2.4])hit('dropped on concrete',STRIKERS.floor,pts[2],v);
  const y=new Float32Array(parts.reduce((a,p)=>a+p.length,0));let o=0,pk=0;for(const p of parts){y.set(p,o);o+=p.length;}for(const v of y)pk=Math.max(pk,Math.abs(v));
  const name=k+(process.env.TAG?'-'+process.env.TAG:'');wav(`${out}/${name}.wav`,y,.85/pk);fs.writeFileSync(`${out}/${name}.raw`,Buffer.from(y.buffer));
  console.log(`== ${name}: ${obj.modes.length} modes, ${(obj.mass*1000).toFixed(0)} g, ${((Date.now()-t0)/1000).toFixed(0)} s`);for(const l of log)console.log('   '+l);
}

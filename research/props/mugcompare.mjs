// Build the RealImpact ceramic mug from its scan as a thin shell (no handle), solve it, and compare its
// resonances with the measured ones.   usage: node mugcompare.mjs
import fs from 'fs';import {revolveMesh,MATERIALS} from '../../src/props.js';import {buildObject} from '../../src/impact.js';
const dir=new URL('../../data/realimpact/64_CeramicMug/',import.meta.url).pathname,meas=JSON.parse(fs.readFileSync(dir+'measured.json'));
const V=[];for(const l of fs.readFileSync(dir+'preprocessed/transformed.obj','utf8').split('\n'))if(l.startsWith('v '))V.push(l.split(/\s+/).slice(1,4).map(Number));
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1];};
// Away from the handle (which is on the −x side): inner and outer wall radius at each height.
const side=V.filter(v=>v[0]>.005),zTop=Math.max(...V.map(v=>v[2]));
// Floor: the inside bottom and the underside, near the axis.
const mid=V.filter(v=>Math.hypot(v[0],v[1])<.015).map(v=>v[2]).sort((a,b)=>a-b);let gap=0,cut=0;for(let i=1;i<mid.length;i++)if(mid[i]-mid[i-1]>gap){gap=mid[i]-mid[i-1];cut=(mid[i]+mid[i-1])/2;}
const under=med(mid.filter(z=>z<cut)),floor=med(mid.filter(z=>z>cut));
console.log(`floor: underside at ${(under*1000).toFixed(1)} mm, inside at ${(floor*1000).toFixed(1)} mm → base ${((floor-under)*1000).toFixed(1)} mm thick; top at ${(zTop*1000).toFixed(1)} mm`);
const prof=[],S=20;
for(let s=0;s<S;s++){const za=floor+(zTop-floor)*s/S,zb=floor+(zTop-floor)*(s+1)/S,r=side.filter(v=>v[2]>=za&&v[2]<zb).map(v=>Math.hypot(v[0],v[1])).sort((a,b)=>a-b);if(r.length<10)continue;
  let g=0,c=0;for(let i=1;i<r.length;i++)if(r[i]-r[i-1]>g){g=r[i]-r[i-1];c=(r[i]+r[i-1])/2;}
  const inner=med(r.filter(x=>x<c)),outer=med(r.filter(x=>x>c));prof.push({z:(za+zb)/2,inner,outer,gap:g});}
for(const p of prof)console.log(`  z ${(p.z*1000).toFixed(0)} mm: inner ${(p.inner*1000).toFixed(1)}, outer ${(p.outer*1000).toFixed(1)}, wall ${((p.outer-p.inner)*1000).toFixed(1)} mm (gap ${(p.gap*1000).toFixed(1)})`);
const good=prof.filter(p=>p.gap>.002&&p.outer-p.inner<.012),tBase=floor-under;
const wall=med(good.map(p=>p.outer-p.inner));
// Mid-surface profile from the floor's mid-plane up to the rim.
const profile=[[ (good[0].inner+good[0].outer)/2,(floor+under)/2,good[0].outer-good[0].inner],...good.map(p=>[(p.inner+p.outer)/2,p.z,p.outer-p.inner]),[(good.at(-1).inner+good.at(-1).outer)/2,zTop,good.at(-1).outer-good.at(-1).inner]];
const prop={label:'RealImpact mug',material:'ceramic',mesh:()=>revolveMesh({profile,around:32,thickness:wall,capBottom:tBase}),maxHz:1e9,count:60};
const obj=buildObject(prop,{irregularity:0});
console.log(`shell: wall about ${(wall*1000).toFixed(1)} mm, mass ${(obj.mass*1000).toFixed(0)} g at ${MATERIALS.ceramic.density} kg/m³, ${obj.modes.length} modes`);
// Measured resonances, merged across the five hit points.
const all=meas.hits.flatMap(h=>h.peaks).sort((a,b)=>a.hz-b.hz),M=[];for(const p of all){const l=M.at(-1);if(l&&p.hz/l.hz<1.004){if(p.db>l.db)Object.assign(l,p);}else M.push({...p});}
// One free number: the speed √(young/density), set so the lowest pair matches the measured 2120/2283 Hz pair.
const k=((2120+2283)/2)/((obj.modes[0].hz+obj.modes[1].hz)/2),c0=Math.sqrt(MATERIALS.ceramic.young/MATERIALS.ceramic.density);
console.log(`scale ${k.toFixed(3)} → √(young/density) = ${(c0*k).toFixed(0)} m/s (was ${c0.toFixed(0)}); young ≈ ${(MATERIALS.ceramic.young*k*k/1e9).toFixed(0)} GPa at the same density`);
const sim=obj.modes.map(m=>m.hz*k).filter(f=>f<20000);
console.log('measured (Hz):  '+M.filter(p=>p.hz<16000).map(p=>p.hz.toFixed(0)).join(' '));
console.log('simulated (Hz): '+sim.filter(f=>f<16000).map(f=>f.toFixed(0)).join(' '));
// Loss factor implied by each measured decay: loss = 2.2/(T60·f).
const eta=M.filter(p=>p.t60).map(p=>2.2/(p.t60*p.hz));console.log(`measured loss factor: median ${med(eta).toFixed(5)}, range ${Math.min(...eta).toFixed(5)}–${Math.max(...eta).toFixed(5)} over ${eta.length} resonances (ours: ${MATERIALS.ceramic.loss})`);
fs.writeFileSync(dir+'profile.json',JSON.stringify({profile,tBase,wall,k}));

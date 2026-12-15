// Solve a RealImpact object as a solid, straight from its scan, and compare resonances with the measured ones.
// usage: node solidcompare.mjs <object dir> <cube size mm> [modes]      (run realimpact.mjs first for measured.json)
import fs from 'fs';import {voxelise,solidModes} from '../../src/solid-fem.js';import {MATERIALS} from '../../src/props.js';
const dir=process.argv[2].replace(/\/?$/,'/'),h=+process.argv[3]/1000,count=+(process.argv[4]??50),mat=MATERIALS[process.env.MATERIAL??'ceramic'];
const V=[],tris=[];for(const l of fs.readFileSync(dir+'preprocessed/transformed.obj','utf8').split('\n')){if(l.startsWith('v '))V.push(l.split(/\s+/).slice(1,4).map(Number));
  else if(l.startsWith('f ')){const f=l.split(/\s+/).slice(1).map(t=>parseInt(t)-1);for(let i=1;i+1<f.length;i++)tris.push(...V[f[0]],...V[f[i]],...V[f[i+1]]);}}
let t0=Date.now();const vox=voxelise(Float64Array.from(tris),h),vol=vox.fill.reduce((a,b)=>a+b,0)*h**3;
console.log(`${tris.length/9} triangles → ${vox.fill.length} cubes of ${h*1000} mm, volume ${(vol*1e6).toFixed(0)} cm³ (${(vol*mat.density*1000).toFixed(0)} g at ${mat.density} kg/m³), ${Date.now()-t0} ms`);
t0=Date.now();const sol=solidModes(vox,mat,{count});console.log(`${sol.dof} unknowns, band ${sol.bandwidth}, ${sol.modes.length} modes in ${((Date.now()-t0)/1000).toFixed(0)} s`);
const meas=JSON.parse(fs.readFileSync(dir+'measured.json')),all=meas.hits.flatMap(x=>x.peaks).sort((a,b)=>a.hz-b.hz),M=[];for(const p of all){const l=M.at(-1);if(l&&p.hz/l.hz<1.004){if(p.db>l.db)Object.assign(l,p);}else M.push({...p});}
// One free number, the speed √(young/density): chosen so the lowest two modes match the lowest two measured.
const k=(M[0].hz+M[1].hz)/(sol.modes[0].hz+sol.modes[1].hz),c0=Math.sqrt(mat.young/mat.density);
console.log(`speed scale ${k.toFixed(3)}: √(young/density) ${(c0*k).toFixed(0)} m/s, young ≈ ${(mat.young*k*k/1e9).toFixed(1)} GPa at ${mat.density} kg/m³`);
const sim=sol.modes.map(m=>m.hz*k);
console.log('measured:  '+M.filter(p=>p.hz<13000).map(p=>p.hz.toFixed(0)).join(' '));
console.log('simulated: '+sim.filter(f=>f<13000).map(f=>f.toFixed(0)).join(' '));
// Each measured resonance against the nearest simulated one.
const err=M.filter(p=>p.hz<13000).map(p=>{const f=sim.reduce((a,b)=>Math.abs(b-p.hz)<Math.abs(a-p.hz)?b:a);return 100*(f/p.hz-1);});
console.log('nearest-match error %: '+err.map(e=>e.toFixed(1)).join(' ')+`  | mean |error| ${(err.reduce((a,b)=>a+Math.abs(b),0)/err.length).toFixed(2)}%, simulated modes below 13 kHz: ${sim.filter(f=>f<13000).length}, measured: ${err.length}`);
fs.writeFileSync(dir+`solid-${process.argv[3]}mm.json`,JSON.stringify({h,k,hz:sol.modes.map(m=>m.hz)}));

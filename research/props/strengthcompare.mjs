// How strongly each resonance sounds at each hit point: simulation against the RealImpact recordings.
// The recordings are sound per unit of hammer force, in undocumented units, so one overall level offset is free.
// usage: node strengthcompare.mjs <object dir> <cube size mm> [modes] [loss]
import fs from 'fs';import {voxelise,solidModes} from '../../src/solid-fem.js';import {MATERIALS} from '../../src/props.js';import {assemble,radiation,nearestNode} from '../../src/impact.js';
import {npyLoad} from './npy.mjs';import {fft} from './realimpact-lib.mjs';
const dir=process.argv[2].replace(/\/?$/,'/'),h=+process.argv[3]/1000,count=+(process.argv[4]??45),loss=+(process.argv[5]??.001),mat={...MATERIALS[process.env.MATERIAL??'ceramic']},R=48000,N=1<<17;
const V=[],tris=[];for(const l of fs.readFileSync(dir+'preprocessed/transformed.obj','utf8').split('\n')){if(l.startsWith('v '))V.push(l.split(/\s+/).slice(1,4).map(Number));
  else if(l.startsWith('f ')){const f=l.split(/\s+/).slice(1).map(t=>parseInt(t)-1);for(let i=1;i+1<f.length;i++)tris.push(...V[f[0]],...V[f[i]],...V[f[i+1]]);}}
const sol=solidModes(voxelise(Float64Array.from(tris),h),mat,{count});
const meas=JSON.parse(fs.readFileSync(dir+'measured.json')),all=meas.hits.flatMap(x=>x.peaks).sort((a,b)=>a.hz-b.hz);
const k=(all[0].hz+all.find(p=>p.hz>all[0].hz*1.02).hz)/(sol.modes[0].hz+sol.modes[1].hz);mat.young*=k*k;mat.loss=loss;
const centre=[0,0,0];let mass=0;for(let i=0;i<sol.nodeMass.length;i++){mass+=sol.nodeMass[i];for(let c=0;c<3;c++)centre[c]+=sol.nodeMass[i]*sol.nodes[3*i+c];}
const obj=assemble({mesh:{nodes:sol.nodes,quads:sol.faces},material:mat,modes:sol.modes.map(m=>({hz:m.hz*k,shape:m.shape})),centre:centre.map(v=>v/mass),mass});
console.log(`${obj.modes.length} modes, ${obj.modes[0].hz.toFixed(0)}–${obj.modes.at(-1).hz.toFixed(0)} Hz, mass ${(mass*1000).toFixed(0)} g, speed scale ${k.toFixed(3)}, loss ${loss}`);
const vid=npyLoad(dir+'preprocessed/vertexID.npy').rows.map(r=>r[0]),lxyz=npyLoad(dir+'preprocessed/listenerXYZ.npy').rows;
const rows=[];
for(const hit of meas.hits){
  const idx=vid.map((v,i)=>v===hit.vertexID?i:-1).filter(i=>i>=0).filter((_,q)=>q%6===0),node=nearestNode(obj,hit.xyz);
  // Hammer direction: along the scanned surface's normal at the hit point.
  let best=Infinity,nrm=null;for(let t=0;t<tris.length;t+=9){const c=[0,1,2].map(a=>(tris[t+a]+tris[t+3+a]+tris[t+6+a])/3),d=Math.hypot(c[0]-hit.xyz[0],c[1]-hit.xyz[1],c[2]-hit.xyz[2]);if(d<best){best=d;const u=[0,1,2].map(a=>tris[t+3+a]-tris[t+a]),v=[0,1,2].map(a=>tris[t+6+a]-tris[t+a]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n);nrm=n.map(x=>x/l);}}
  // Average power spectrum of the simulated response to a unit knock, over the same 100 microphones, analysed the same way.
  const P=new Float64Array(N/2);
  for(const i of idx){const {re,im}=radiation(obj,lxyz[i]),x=new Float64Array(N),imag=new Float64Array(N);
    obj.modes.forEach((m,n)=>{const w=2*Math.PI*m.hz,al=mat.loss*w/2+m.radiationDecay,phi=m.shape[3*node]*nrm[0]+m.shape[3*node+1]*nrm[1]+m.shape[3*node+2]*nrm[2];if(m.hz>.48*R)return;
      // q = φ/ω·e^(−αt)·sin ωt  →  p = re·q̈ − im·ω·q̇ ≈ −φω·e^(−αt)·(re·sin ωt + im·cos ωt)
      const e=Math.exp(-al/R),c=Math.cos(w/R),s=Math.sin(w/R);let cr=1,ci=0,env=phi*w;const lim=Math.min(N,Math.ceil(16/al*R));
      for(let t=0;t<lim;t++){x[t]-=env*(re[n]*ci+im[n]*cr);const nr=cr*c-ci*s;ci=cr*s+ci*c;cr=nr;env*=e;}});
    for(let t=0;t<N;t++)x[t]*=.5-.5*Math.cos(2*Math.PI*(t+N)/(2*N));fft(x,imag);for(let b=0;b<N/2;b++)P[b]+=(x[b]*x[b]+imag[b]*imag[b])/idx.length;}
  // Match each measured resonance to the strongest simulated peak within 1.5% of its pitch.
  for(const p of hit.peaks){if(p.hz>13000)continue;const b0=Math.round(p.hz*.985*N/R),b1=Math.round(p.hz*1.015*N/R);let pk=0,at=b0;for(let b=b0;b<=b1;b++)if(P[b]>pk){pk=P[b];at=b;}
    rows.push({hit:meas.hits.indexOf(hit),hz:p.hz,simHz:at*R/N,meas:p.db,sim:10*Math.log10(pk+1e-300)});}
}
const off=rows.reduce((a,r)=>a+r.meas-r.sim,0)/rows.length;let ss=0;for(const r of rows){r.diff=r.sim+off-r.meas;ss+=r.diff**2;}
for(let hI=0;hI<meas.hits.length;hI++){const rs=rows.filter(r=>r.hit===hI);console.log(`hit ${hI+1} at ${meas.hits[hI].xyz.map(v=>(v*100).toFixed(1)).join(', ')} cm:`);
  console.log('   '+rs.map(r=>`${r.hz.toFixed(0)} Hz ${r.diff>=0?'+':''}${r.diff.toFixed(0)}`).join(' | '));}
console.log(`level offset ${off.toFixed(1)} dB; strength error: ${Math.sqrt(ss/rows.length).toFixed(1)} dB rms over ${rows.length} resonance-hit pairs (spread of the measured strengths themselves: ${(()=>{const m=rows.reduce((a,r)=>a+r.meas,0)/rows.length;return Math.sqrt(rows.reduce((a,r)=>a+(r.meas-m)**2,0)/rows.length).toFixed(1);})()} dB)`);

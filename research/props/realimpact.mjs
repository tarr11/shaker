// Measure a RealImpact object's recordings: resonance pitches, their decay rates and relative strengths per hit
// point, and the shape of the scanned mesh.   usage: node realimpact.mjs <object dir> [out.json]
import fs from 'fs';import {npyOpen,npyLoad} from './npy.mjs';import {fft} from './realimpact-lib.mjs';
const dir=process.argv[2].replace(/\/?$/,'/')+'preprocessed/',R=48000;
const audio=npyOpen(dir+'deconvolved_0db.npy'),vid=npyLoad(dir+'vertexID.npy').rows.map(r=>r[0]),vxyz=npyLoad(dir+'vertexXYZ.npy').rows,lxyz=npyLoad(dir+'listenerXYZ.npy').rows;
const hits=[...new Set(vid)],N=1<<17,out={hits:[]};
for(const h of hits){
  const idx=vid.map((v,i)=>v===h?i:-1).filter(i=>i>=0),use=idx.filter((_,k)=>k%6===0),P=new Float64Array(N/2);
  // Average power spectrum over 100 microphone positions, and the energy over time in each resonance.
  const recs=use.map(i=>Float64Array.from(audio.row(i).subarray(0,N)));
  for(const x of recs){const re=Float64Array.from(x),im=new Float64Array(N);for(let i=0;i<N;i++)re[i]*=.5-.5*Math.cos(2*Math.PI*(i+N)/(2*N));   // falling half-Hann
    fft(re,im);for(let k=0;k<N/2;k++)P[k]+=(re[k]*re[k]+im[k]*im[k])/recs.length;}
  // Peaks: local maxima standing 12 dB above the median of their neighbourhood, 200 Hz – 20 kHz.
  const hz=k=>k*R/N,peaks=[];
  for(let k=Math.round(200*N/R);k<Math.round(20000*N/R);k++){if(P[k]<=P[k-1]||P[k]<P[k+1])continue;let top=true;for(let j=k-12;j<=k+12;j++)if(P[j]>P[k])top=false;if(!top)continue;
    const nb=Array.from(P.subarray(k-300,k+300)).sort((a,b)=>a-b)[300];if(P[k]>16*nb)peaks.push({hz:hz(k),db:10*Math.log10(P[k])});}
  peaks.sort((a,b)=>b.db-a.db);const top=peaks.slice(0,40).sort((a,b)=>a.hz-b.hz);
  // Decay of each: energy in a narrow band around it, in 20 ms steps, straight-line fit in dB down to 35 dB below the start.
  for(const p of top){const w=2*Math.PI*p.hz/R,W=2048,hop=960,env=[];
    for(let s=0;s+W<=N;s+=hop){let e=0;for(const x of recs.slice(0,20)){let a=0,b=0;for(let i=0;i<W;i++){const g=.5-.5*Math.cos(2*Math.PI*i/W),v=x[s+i]*g;a+=v*Math.cos(w*i);b+=v*Math.sin(w*i);}e+=a*a+b*b;}env.push(10*Math.log10(e+1e-30));}
    let n=1;while(n<env.length&&env[n]>env[0]-35)n++;if(n<4){p.t60=null;continue;}
    let sx=0,sy=0,sxx=0,sxy=0;for(let i=0;i<n;i++){const t=i*hop/R;sx+=t;sy+=env[i];sxx+=t*t;sxy+=t*env[i];}const slope=(n*sxy-sx*sy)/(n*sxx-sx*sx);p.t60=-60/slope;}
  out.hits.push({vertexID:h,xyz:vxyz[idx[0]],peaks:top});
  console.log(`hit at ${vxyz[idx[0]].map(v=>(v*100).toFixed(1)).join(', ')} cm: ${top.length} resonances`);
  console.log('  '+[...top].sort((a,b)=>b.db-a.db).slice(0,14).sort((a,b)=>a.hz-b.hz).map(p=>`${p.hz.toFixed(0)} Hz ${p.db.toFixed(0)} dB T60 ${p.t60?p.t60.toFixed(2):'?'}`).join(' | '));
}
// The scan: radius of the surface about the vertical axis at each height.
const V=[];for(const l of fs.readFileSync(dir+'transformed.obj','utf8').split('\n'))if(l.startsWith('v '))V.push(l.split(/\s+/).slice(1,4).map(Number));
const zs=V.map(v=>v[2]),z0=Math.min(...zs),z1=Math.max(...zs);console.log(`scan: ${V.length} points, height ${((z1-z0)*100).toFixed(1)} cm`);
out.scan={z0,z1,slices:[]};
for(let s=0;s<12;s++){const za=z0+(z1-z0)*s/12,zb=z0+(z1-z0)*(s+1)/12,pts=V.filter(v=>v[2]>=za&&v[2]<zb);if(pts.length<20)continue;
  const ys=pts.map(p=>p[1]).sort((a,b)=>a-b),cy=(ys[0]+ys.at(-1))/2,xs=pts.filter(p=>Math.abs(p[1]-cy)<.01).map(p=>p[0]),cx=Math.max(...xs)-(ys.at(-1)-ys[0])/2;
  const r=pts.map(p=>Math.hypot(p[0]-cx,p[1]-cy)).sort((a,b)=>a-b),q=f=>r[Math.floor(f*(r.length-1))];
  out.scan.slices.push({z:(za+zb)/2,cx,cy,r:[.02,.1,.25,.5,.75,.9,.98].map(q)});
  console.log(`  z ${(za*100).toFixed(1)}–${(zb*100).toFixed(1)} cm: ${pts.length} pts, centre ${(cx*100).toFixed(1)}, ${(cy*100).toFixed(1)}; radius percentiles 2/10/25/50/75/90/98: ${[.02,.1,.25,.5,.75,.9,.98].map(f=>(q(f)*1000).toFixed(1)).join(' ')} mm`);}
if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(out));

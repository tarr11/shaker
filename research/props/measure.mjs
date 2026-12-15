// Describe each hit in a rendered set: peak level, how long it lasts, where its energy sits.
import fs from 'fs';const R=48000,dir=process.argv[2],RING={mug:.7,bottle:1.0,pipe:2.6,crate:.6,box:.5};
for(const k of process.argv.slice(3)){const b=fs.readFileSync(`${dir}/${k}.raw`),y=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)),n=Math.round(RING[k.split('-')[0]]*(+process.env.RING||1)*R),names=['knuckle A','knuckle B','rod A','rod B'].flatMap(s=>[.3,.8,2].map(v=>`${s} ${v}`)).concat(['drop 1.4','drop 2.4']);
  console.log('==',k);
  for(let h=0;h*n<y.length;h++){if(h%3===1&&h<12)continue;const x=y.subarray(h*n,(h+1)*n);let pk=0,e=0;for(const v of x){pk=Math.max(pk,Math.abs(v));e+=v*v;}
    // time for the running level (10 ms frames) to fall 30 dB below its maximum
    const fr=[];for(let s=0;s+480<=x.length;s+=480){let q=0;for(let i=s;i<s+480;i++)q+=x[i]*x[i];fr.push(q);}const mx=Math.max(...fr),i0=fr.indexOf(mx);let i30=fr.findIndex((v,i)=>i>i0&&v<mx*1e-3);if(i30<0)i30=fr.length;
    // band energies by 4096-point DFT of the first 85 ms (Goertzel per third-octave centre is enough here)
    // octave-band energies of the whole hit
    const M=1<<Math.ceil(Math.log2(x.length)),re=new Float64Array(M),im=new Float64Array(M);for(let i=0;i<x.length;i++)re[i]=x[i];
    for(let i=0,j=0;i<M;i++){if(i<j){const t=re[i];re[i]=re[j];re[j]=t;}let m=M>>1;while(m>=1&&j>=m){j-=m;m>>=1;}j+=m;}
    for(let L=2;L<=M;L<<=1){const ang=-2*Math.PI/L;for(let i=0;i<M;i+=L)for(let q=0;q<L/2;q++){const c=Math.cos(ang*q),sn=Math.sin(ang*q),ur=re[i+q],ui=im[i+q],vr=re[i+q+L/2]*c-im[i+q+L/2]*sn,vi=re[i+q+L/2]*sn+im[i+q+L/2]*c;re[i+q]=ur+vr;im[i+q]=ui+vi;re[i+q+L/2]=ur-vr;im[i+q+L/2]=ui-vi;}}
    const bands=[125,250,500,1000,2000,4000,8000,16000],be=bands.map(fc=>{let s=0;for(let q=Math.ceil(fc/Math.SQRT2*M/R);q<fc*Math.SQRT2*M/R&&q<M/2;q++)s+=re[q]*re[q]+im[q]*im[q];return s;}),bm=Math.max(...be);
    console.log('  '+(names[h]||'').padEnd(14),`peak ${(20*Math.log10(pk/2e-5)).toFixed(0)} dB, falls 30 dB in ${((i30-i0)*10).toString().padStart(4)} ms | 125…16k Hz:`,be.map(v=>(10*Math.log10(v/bm+1e-12)).toFixed(0).padStart(4)).join(''));}}

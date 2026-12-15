// Articulatory voice: two-mass vocal folds (Steinecke–Herzel form of
// Ishizaka–Flanagan) driving a Kelly–Lochbaum tube (the vocal tract) that
// radiates from the lips. The tract pressure acts back on the folds and the
// flow, so source and tract interact. SI units throughout.
//
// Tract: N sections of length c/fs, pressure waves f (toward lips) and b
// (toward glottis), scattering at area changes, a small per-section loss
// standing in for wall and viscous losses. Lips: parallel R–L radiation load of
// a piston in a baffle (Flanagan). Glottis: quasi-steady Bernoulli flow
// through the narrowest of the two fold openings, solved together with the
// tube's input impedance.

export const GASES={air:{density:1.14,speed:350},sf6:{density:6.17,speed:136},helium:{density:.18,speed:1000}};

// Vowel area functions, glottis → lips, cm², as control points spread along
// the tract and interpolated. Fitted to male formants (Peterson & Barney 1952)
// with fitVowel in test/voice.test.js and scratch scripts; see VOWEL_TARGETS.
export const VOWELS={
  a:[1.26,0.89,0.55,0.61,1.12,2.42,5.40,8.45,5.92,4.11],
  i:[0.81,1.55,6.24,10.94,5.45,2.47,0.98,0.58,1.09,3.04],
  u:[12.00,4.09,1.26,1.13,2.05,2.43,3.04,4.21,0.88,0.36],
  e:[0.73,0.99,2.02,3.43,3.69,2.66,1.94,2.04,3.02,4.68],
  o:[2.67,1.03,0.41,0.52,1.03,2.03,6.09,11.84,3.69,1.63],
};
export const VOWEL_TARGETS={a:[730,1090,2440],i:[270,2290,3010],u:[300,870,2240],e:[530,1840,2480],o:[570,840,2410]};

export const VOICES={
  // Adult male: tract 17.5 cm, body-cover folds (Story & Titze 1995).
  adult:{tractLength:.175,foldScale:1,foldSize:1,pressure:500,gas:'air'},
  // Smaller bodies: shorter tracts and geometrically smaller folds.
  woman:{tractLength:.145,foldScale:1.1,foldSize:.68,pressure:500,gas:'air'},
  child:{tractLength:.115,foldScale:1.1,foldSize:.5,pressure:500,gas:'air'},
  // Impossible: a person three times human size in every dimension
  // (tractWidth scales the throat's diameter, so areas ×9).
  giant:{tractLength:.525,tractWidth:3,foldScale:1,foldSize:3,pressure:500,gas:'air'},
  // An adult breathing heavy gas (SF6) or helium: same anatomy, other air.
  sf6:{tractLength:.175,foldScale:1,foldSize:1,pressure:500,gas:'sf6'},
  helium:{tractLength:.175,foldScale:1,foldSize:1,pressure:500,gas:'helium'},
};

export function areaFunction(points,n){
  const out=new Float64Array(n);
  for(let i=0;i<n;i++){const t=(i+.5)/n*(points.length-1),k=Math.min(points.length-2,Math.floor(t)),w=t-k;out[i]=(points[k]*(1-w)+points[k+1]*w)*1e-4;}
  return out;
}

// Linear vowel response |U_lips/U_glottis| from a chain-matrix of lossy tube
// sections, for fitting and checking formants.
export function tractResponse(areas,length,freqs,gas=GASES.air){
  const {density:rho,speed:c}=gas,n=areas.length,dx=length/n;
  return freqs.map(f=>{
    const w=2*Math.PI*f,k=w/c,alpha=.0008*Math.sqrt(f)/1; // small loss
    // complex helpers
    let A=[1,0],B=[0,0],C=[0,0],D=[1,0];
    const mul=(x,y)=>[x[0]*y[0]-x[1]*y[1],x[0]*y[1]+x[1]*y[0]],add=(x,y)=>[x[0]+y[0],x[1]+y[1]];
    for(let i=0;i<n;i++){
      const Z=rho*c/areas[i],kl=[k*dx,-alpha*dx*k];
      // cos and sin of complex kl
      const ch=[Math.cos(kl[0])*Math.cosh(kl[1]),-Math.sin(kl[0])*Math.sinh(kl[1])],sh=[Math.sin(kl[0])*Math.cosh(kl[1]),Math.cos(kl[0])*Math.sinh(kl[1])];
      const m11=ch,m12=mul([0,Z],sh),m21=mul([0,1/Z],sh),m22=ch;
      [A,B,C,D]=[add(mul(A,m11),mul(B,m21)),add(mul(A,m12),mul(B,m22)),add(mul(C,m11),mul(D,m21)),add(mul(C,m12),mul(D,m22))];
    }
    const a=areas[n-1],rad=Math.sqrt(a/Math.PI),R=128*rho*c/(9*Math.PI**2*a),L=8*rho*rad/(3*Math.PI*a);
    const jwL=[0,w*L],den=[R,w*L],Zr=(()=>{const num=mul([R,0],jwL),d2=den[0]**2+den[1]**2;return [(num[0]*den[0]+num[1]*den[1])/d2,(num[1]*den[0]-num[0]*den[1])/d2];})();
    const H=add(mul(C,Zr),D);return 1/Math.hypot(H[0],H[1]);
  });
}
export function formants(areas,length,gas=GASES.air,maxHz=4000){
  const fs=[];for(let f=50;f<maxHz;f+=5)fs.push(f);
  const r=tractResponse(areas,length,fs,gas),out=[];
  for(let i=1;i<r.length-1;i++)if(r[i]>r[i-1]&&r[i]>=r[i+1])out.push(fs[i]);
  return out;
}

// Render a voice.
//
// Folds: body-cover model (Story & Titze 1995): two cover masses (lower 1,
// upper 2) riding on a body mass that is sprung to the wall. The glottis is
// triangular (Birkholz, Kröger & Neuschaefer-Rube 2011): the rest half-gap
// grows linearly from front (gapFront) to back (gapBack), so the folds close
// like a zip rather than slamming, and can vibrate without ever fully
// closing. A posterior chink leaks air all the time.
//
// Options: voice preset, vowel (key, 10 control areas in cm², or [from,to]),
// seconds, foldScale (pitch: stiffness ×q, mass ÷q), pressure (Pa),
// tractLength, gas, fold {…overrides of FOLD}, f0Contour / pressureContour
// (arrays at 100 Hz: a pitch the singer tracks by adjusting fold tension, as
// by ear; lung pressure in Pa). Returns {audio (Pa at 30 cm), flow, f0, cycles}.
export const FOLD={m1:1e-5,m2:1e-5,mb:5e-5,k1:5,k2:3.5,kc:2,kb:100,z1:.1,z2:.6,zb:.1,length:.014,t1:.0015,t2:.0015,
  gapFront:0,gapBack:4e-4,chink:0,eta:1e6,closedPush:.5,contactDamping:1};
export function renderVoice(o={}){
  const voice={...VOICES.adult,...VOICES[o.voice],...o},gas=GASES[voice.gas]??voice.gas,{density:rho,speed:c}=gas;
  const fs=96000,dt=1/fs,out=o.sampleRate??48000,seconds=o.seconds??1.5;
  // Frequency-dependent wall and viscous loss: a one-pole lowpass on each
  // section's waves (coefficient g). It also delays each pass by g/(1-g)
  // samples, so the section count is reduced to keep the formants in place.
  // g = 0.12 gives F1–F4 bandwidths ≈ 50/75/135/260 Hz for /a/, as measured.
  const g=voice.highLoss??.12,N=Math.max(8,Math.round(voice.tractLength*fs/c/(1+g/(1-g))));
  const vowels=Array.isArray(voice.vowel)&&typeof voice.vowel[0]!=='number'?voice.vowel:[voice.vowel??'a',voice.vowel??'a'];
  const wide=voice.tractWidth??1,A0=areaFunction(VOWELS[vowels[0]]??vowels[0],N).map(a=>a*wide*wide),A1=areaFunction(VOWELS[vowels[1]]??vowels[1],N).map(a=>a*wide*wide);
  const area=new Float64Array(N),r=new Float64Array(N);
  const setShape=w=>{for(let i=0;i<N;i++)area[i]=A0[i]*(1-w)+A1[i]*w;for(let i=0;i<N-1;i++)r[i]=(area[i]-area[i+1])/(area[i]+area[i+1]);};
  setShape(0);
  // foldSize s scales the folds geometrically: lengths ×s, masses ×s³,
  // stiffness ×s (same tissue), so pitch ∝ 1/s at the same lung pressure.
  const F={...FOLD,...voice.fold},sz=voice.foldSize??1;
  if(sz!==1){for(const k of ['length','t1','t2','gapFront','gapBack'])F[k]*=sz;for(const k of ['m1','m2','mb'])F[k]*=sz**3;for(const k of ['k1','k2','kc','kb'])F[k]*=sz;F.chink*=sz*sz;F.eta/=sz*sz;}
  const q=voice.foldScale,m1=F.m1/q,m2=F.m2/q,mb=F.mb/q,k1=F.k1*q,k2=F.k2*q,kc=F.kc*q,kb=F.kb*q,len=F.length;
  const d1=2*F.z1*Math.sqrt(m1*k1),d2=2*F.z2*Math.sqrt(m2*k2),db=2*F.zb*Math.sqrt(mb*kb),cd1=2*F.contactDamping*Math.sqrt(m1*k1),cd2=2*F.contactDamping*Math.sqrt(m2*k2);
  // A small initial opening of the lower edge starts the oscillation.
  let x1=1e-4*sz,v1=0,x2=0,v2=0,xb=0,vb=0;
  let f=new Float64Array(N),b=new Float64Array(N),nf=new Float64Array(N),nb=new Float64Array(N);
  const loss=1-(voice.wallLoss??.0012),aL=()=>area[N-1];
  let iL=0,prevU=0,lipU=0;const pf=new Float64Array(N),pb=new Float64Array(N);
  // Windpipe below the folds (optional, subLength > 0): a uniform tube from
  // the glottis down to the lungs, where the airway fans out into a much
  // larger total area, so pressure waves return inverted and weakened
  // (subReflect) and dulled (the same wall loss as the throat, applied once
  // per round trip). It resonates near c/4L ≈ 600 Hz; when the folds never
  // close, that resonance shapes the low harmonics.
  const subM=voice.subLength>0?Math.max(1,Math.round(voice.subLength*fs/c)):0,subBuf=new Float64Array(2*subM||1),Zs=subM?rho*c/(voice.subArea??2.5e-4):0,subR=voice.subReflect??-.7,subG=voice.subLoss??.3;let subI=0,subLp=0;
  // Breath: turbulence where the jet leaves the glottis. Noise pressure
  // ∝ Re² − Re_c² above a critical Reynolds number (Flanagan; Sinder), with
  // Re = 2U/(len·ν) for a slit. Its level (voice.breath) and its spectrum, two
  // lowpass poles at breathCutoff, are fitted to the between-harmonic noise in
  // sustained vowels: about −58, −70 and −74 dB re the fundamental at 1–2,
  // 2–4 and 4–7 kHz.
  const nu=1.5e-5,ReC=1200,noiseGain=2e-6*(voice.breath??.04),nk=1-Math.exp(-2*Math.PI*(voice.breathCutoff??1200)/fs);let n1=0,n2=0;
  // Natural irregularity, fitted to sustained vowels: no regular
  // vibrato, but a random pitch wander over ≈1–5 Hz of about ±1%, plus random
  // cycle-to-cycle changes, ≈1% in period (jitter) and ≈3% in amplitude
  // (shimmer). Wander: an Ornstein–Uhlenbeck process on fold tension.
  const rng=(s=>()=>(s=(s*1664525+1013904223)>>>0)/2**32)(voice.seed??7);
  const gauss=()=>Math.sqrt(-2*Math.log(rng()+1e-12))*Math.cos(2*Math.PI*rng());
  const tau=1/(2*Math.PI*3),wanderK=2*(voice.wander??.008),jitterK=2*(voice.jitter??.006),shimmerP=voice.shimmer??.03;
  let wander=0,cycleK=0,cycleP=0,slewK=0,slewP=0,control=voice.tension??1,swingLo=0,swingHi=0;
  const total=Math.round(seconds*fs),audio=new Float32Array(Math.round(seconds*out)),flowOut=new Float32Array(audio.length);
  const ramp=.08,at=(arr,t)=>{const u=Math.min(arr.length-1.001,Math.max(0,t*100)),k=Math.floor(u);return arr[k]+(arr[k+1]-arr[k])*(u-k);};
  const cycles=[];let lastV=0,lastMin=-1,closedSteps=0;
  // Mean opening, mean penetration and open fraction along a triangular gap.
  const tri=(h0,h1)=>{if(h0>=0&&h1>=0)return [(h0+h1)/2,0,1];if(h0<=0&&h1<=0)return [0,(h0+h1)/2,0];const lo=Math.min(h0,h1),hi=Math.max(h0,h1),fo=hi/(hi-lo);return [hi*fo/2,lo*(1-fo)/2,fo];};
  for(let n=0;n<total;n++){
    const t=n*dt;
    if(vowels[0]!==vowels[1]&&n%96===0){const w=Math.min(1,Math.max(0,(t-seconds*.35)/(seconds*.3)));setShape(w*w*(3-2*w));}
    wander+=-wander*dt/tau+wanderK*Math.sqrt(2*dt/tau)*gauss();
    // Optional regular vibrato (a singer's choice, off by default).
    // Per-cycle changes arrive smoothly (3 ms), as muscle and lung pressure cannot step.
    slewK+=(cycleK-slewK)*dt/.003;slewP+=(cycleP-slewP)*dt/.003;
    const tense=control*(1+wander+slewK+2*(voice.vibrato??0)*Math.sin(2*Math.PI*5.2*t)*Math.min(1,t/.4));
    const Ps=(voice.pressureContour?at(voice.pressureContour,t):voice.pressure*Math.min(1,t/ramp,Math.max(0,(seconds-t)/.25)))*(1+slewP);
    // Glottal geometry.
    const [o1,pen1,fo1]=tri(F.gapFront+x1,F.gapBack+x1),[o2,pen2,fo2]=tri(F.gapFront+x2,F.gapBack+x2);
    const a1=2*len*o1,a2=2*len*o2,am=Math.min(a1,a2),ag=am+F.chink;
    // Flow through the narrowest opening, with tract back-pressure.
    const Z=rho*c/area[0],bin=b[0],sin=subM?subBuf[subI]:0,Zt=Z+Zs;let U=0;
    if(ag>0){const kk=rho/(2*ag*ag),D=Ps+2*sin-2*bin;U=D>=0?(-Zt+Math.sqrt(Zt*Zt+4*kk*D))/(2*kk):-(-Zt+Math.sqrt(Zt*Zt-4*kk*D))/(2*kk);}
    const pin=2*bin+Z*U,psub=Ps+2*sin-Zs*U;
    if(subM){subLp+=(1-subG)*(subR*(sin-Zs*U)-subLp);subBuf[subI]=subLp;subI=(subI+1)%(2*subM);}
    // Pressures on the cover: Bernoulli up to the narrowest point, where the
    // jet separates; downstream of it the tract's input pressure.
    const P1=a1>0?(a2>0?psub-(psub-pin)*(am/a1)**2:psub):psub,P2=pin;
    const e1=x1-xb,e2=x2-xb;
    const S1=tense*k1*e1*(1+F.eta*e1*e1)+d1*(v1-vb),S2=tense*k2*e2*(1+F.eta*e2*e2)+d2*(v2-vb);
    const F1=len*F.t1*(fo1*P1+(1-fo1)*F.closedPush*psub)-S1-tense*kc*(x1-x2)-3*k1*pen1-cd1*(1-fo1)*v1;
    const F2=len*F.t2*fo2*P2-S2-tense*kc*(x2-x1)-3*k2*pen2-cd2*(1-fo2)*v2;
    const Fb=S1+S2-tense*kb*xb*(1+F.eta*xb*xb)-db*vb;
    v1+=dt*F1/m1;v2+=dt*F2/m2;vb+=dt*Fb/mb;x1+=dt*v1;x2+=dt*v2;xb+=dt*vb;
    // Tract.
    const Re=2*Math.abs(U)/(len*nu),raw=Re>ReC?noiseGain*(Re*Re-ReC*ReC)*(rng()-.5)*2:0;n1+=nk*(raw-n1);n2+=nk*(n1-n2);const turb=n2*4;
    nf[0]=(bin+Z*U+.5*turb)*loss;
    for(let i=0;i<N-1;i++){const fi=f[i],bi=b[i+1],ri=r[i];nf[i+1]=((1+ri)*fi-ri*bi)*loss;nb[i]=(ri*fi+(1-ri)*bi)*loss;}
    {const ZL=rho*c/aL(),a=aL(),rad=Math.sqrt(a/Math.PI),R=128*rho*c/(9*Math.PI**2*a),L=8*rho*rad/(3*Math.PI*a);
     const fin=f[N-1],p=(2*fin/ZL-iL)/(1/R+dt/L+1/ZL);iL+=dt*p/L;nb[N-1]=(p-fin)*loss;lipU=(fin-(p-fin))/ZL;}
    for(let i=0;i<N;i++){nf[i]=(1-g)*nf[i]+g*pf[i];pf[i]=nf[i];nb[i]=(1-g)*nb[i]+g*pb[i];pb[i]=nb[i];}
    [f,nf]=[nf,f];[b,nb]=[nb,b];
    // Radiated pressure at 30 cm: baffled monopole ρ/(2πr)·dU/dt.
    const prad=rho/(2*Math.PI*.3)*(lipU-prevU)/dt;prevU=lipU;
    const j=Math.floor(n*out/fs);if(j<audio.length){audio[j]+=prad*out/fs;flowOut[j]+=U*out/fs;}
    if(am<=0)closedSteps++;
    // A cycle starts when the lower edge turns from closing to opening.
    if(lastV<0&&v1>=0&&(lastMin<0||t-lastMin>.0015)){
      if(lastMin>=0){const f0=1/(t-lastMin),swing=swingHi-swingLo;cycles.push({t,f0,swing});
        // The singer steers pitch toward the target by fold tension (pitch ∝ √tension),
        // but only while the folds are really vibrating near the intended note.
        if(voice.f0Contour){const want=at(voice.f0Contour,t),t0=voice.tension??1;if(want>0&&swing>3e-5&&Math.abs(Math.log(f0/want))<.35)control=Math.min(2.5*t0,Math.max(.4*t0,control*Math.exp(.5*Math.log(want/f0))));}}
      lastMin=t;swingLo=swingHi=x1;cycleK=jitterK*gauss();cycleP=shimmerP*gauss();}
    lastV=v1;if(x1<swingLo)swingLo=x1;if(x1>swingHi)swingHi=x1;
  }
  const steady=cycles.filter(k=>k.t>.3),f0=steady.length>2?(steady.length-1)/(steady.at(-1).t-steady[0].t):0;
  return {audio,flow:flowOut,f0,cycles,tension:control,closedFraction:closedSteps/total,sections:N,sampleRate:out};
}

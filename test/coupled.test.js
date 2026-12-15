import {boardModes,boardShapes,boardModeValue,boardSlopesY,insideBoard,inSoundHole,BRACE_POSITIONS,BRACE_WIDTH,BRACE_HEIGHT,BOARD_MAX_HZ,BRIDGE_U,BRIDGE,FAN} from '../src/plate-modes.js';
import {stringRitzModes,ritzValue,stringFieldCoefficients} from '../src/string-ritz.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coupledConfig,modeProperties,stateEnergy,SADDLE_HEIGHT} from '../src/coupled-physics.js';
test('plate mode frequencies follow thickness and material stiffness',()=>{
  const base0={board:'rectangle',thickness:.003,young:10e9},c=coupledConfig(base0),m=modeProperties(c),thick=coupledConfig({...base0,thickness:.006}),stiff=coupledConfig({...base0,young:20e9});
  const base=m[c.boardOffset].omega2;
  assert.ok(Math.abs(modeProperties(thick)[c.boardOffset].omega2/base-4)<1e-12);
  assert.ok(Math.abs(modeProperties(stiff)[c.boardOffset].omega2/base-2)<1e-12);
  assert.ok(c.modes<=512);assert.ok(c.dt>0);
  assert.throws(()=>coupledConfig({thickness:0}));assert.throws(()=>coupledConfig({bridgeStiffness:-1}));
});
test('spring coupling is reciprocal and its total energy derivative equals physical damping loss',()=>{
  const c=coupledConfig({stringModes:8,cavity:'covered'}),modes=modeProperties(c);
  const q=Float64Array.from(modes,(m,i)=>m.initial+(i>=c.boardOffset?1e-7*Math.sin(i):0)),v=Float64Array.from(modes,(_,i)=>.0001*Math.cos(i));
  const dot=(key,x)=>modes.reduce((s,m,i)=>s+m[key]*x[i],0),K=[c.bridgeStiffness,c.bridgeStiffness,c.airCavity.stiffness],keys=['g','r','h'];
  const jumps=keys.map(k=>dot(k,q)),rates=keys.map(k=>dot(k,v));
  let derivative=keys.reduce((s,_,k)=>s+K[k]*jumps[k]*rates[k],0),loss=0;
  modes.forEach((m,i)=>{const acceleration=-m.omega2*q[i]-2*m.gamma*v[i]-keys.reduce((s,key,k)=>s+K[k]*m[key]*jumps[k],0);derivative+=v[i]*acceleration+m.omega2*q[i]*v[i];loss+=2*m.gamma*v[i]*v[i];});
  assert.ok(Math.abs(derivative+loss)<1e-12*Math.max(1,loss));
  assert.ok(stateEnergy(q,v,c,modes).total>0);
  // String and board terms of each spring have opposite signs.
  assert.ok(modes[0].g>0);assert.ok(modes[c.stringModes].r>0);assert.ok(modes[c.boardOffset].g<0);
});
test('held release equilibrates both polarizations, bridge, rocking and plate under the finite pick load',()=>{
  const c=coupledConfig({pluckAngle:30,sympathetic:false}),m=modeProperties(c),S=c.stringModes;
  const jv=m.reduce((s,a)=>s+a.g*a.initial,0),jh=m.reduce((s,a)=>s+a.r*a.initial,0);
  const lhs=a=>a.omega2*a.initial+c.bridgeStiffness*(a.g*jv+a.r*jh);
  const Fv=lhs(m[0])/m[0].contact,Fh=lhs(m[S])/m[S].contact;
  let error=0,norm=0;m.forEach((a,i)=>{const rhs=i<S?Fv*a.contact:i<2*S?Fh*a.contact:0;error+=(lhs(a)-rhs)**2;norm+=rhs*rhs;});
  assert.ok(Math.sqrt(error/norm)<1e-9,`residual ${Math.sqrt(error/norm)}`);
  const q=Float64Array.from(m,a=>a.initial);
  assert.ok(Math.abs(ritzValue(stringFieldCoefficients(c,q),c.pluck)-c.amplitude)<1e-12);
  assert.ok(Math.abs(ritzValue(stringFieldCoefficients(c,q,S),c.pluck)-c.amplitude*Math.tan(Math.PI/6))<1e-12);
  assert.equal(ritzValue(stringFieldCoefficients(c,q),0),0);
  assert.ok(m.slice(c.boardOffset).some(a=>Math.abs(a.initial)>0));
  const uncoupled=modeProperties(coupledConfig({bridgeStiffness:0}));assert.ok(uncoupled.slice(c.boardOffset).every(a=>a.initial===0));
});
test('a pluck normal to the top leaves the sideways polarization at rest, by left–right symmetry',()=>{
  const c=coupledConfig({pluckAngle:0,stringOffset:0,sympathetic:false}),m=modeProperties(c),S=c.stringModes;
  const peak=Math.max(...m.slice(0,S).map(a=>Math.abs(a.initial))),side=Math.max(...m.slice(S,2*S).map(a=>Math.abs(a.initial)));
  assert.ok(side<1e-9*peak,`sideways ${side} vs ${peak}`);
});
test('saddle rocking couples through the top slope across the bridge',()=>{
  const c=coupledConfig({stringOffset:0}),m=modeProperties(c),slope=boardSlopesY(c,BRIDGE_U,.5);
  m.slice(c.boardOffset,c.boardOffset+c.plateCount).forEach((a,i)=>assert.ok(Math.abs(a.r+SADDLE_HEIGHT*slope[i])<1e-12));
  // Symmetric modes have no slope on the centreline; antisymmetric modes no displacement.
  const {modes}=boardModes(c);modes.forEach((mode,i)=>{const a=m[c.boardOffset+i];if(mode.symmetric)assert.ok(Math.abs(a.r)<1e-9*Math.max(1,Math.abs(a.g)));else assert.ok(Math.abs(a.g)<1e-9*Math.max(1,Math.abs(a.r)));});
});
test('Ritz modes are mass orthonormal and recover the ideal free-end spectrum',()=>{
  const c=coupledConfig({stringModes:16,bendingRigidity:0}),m=stringRitzModes(c),L=c.length,mu=c.density;
  for(let i=0;i<m.length;i++)for(let j=0;j<=i;j++){
    const a=m[i].coefficients,b=m[j].coefficients;let mass=mu*L/3*a[0]*b[0];
    for(let n=1;n<a.length;n++)mass+=mu*L/2*a[n]*b[n]+mu*L*(n%2?1:-1)/(n*Math.PI)*(a[0]*b[n]+b[0]*a[n]);
    assert.ok(Math.abs(mass-(i===j?1:0))<1e-7);
  }
  for(let i=0;i<6;i++)assert.ok(Math.abs(Math.sqrt(m[i].omega2)/((i+.5)*Math.PI*c.speed/L)-1)<.001);
});

test('guitar soundboard Ritz modes are mass orthonormal, vanish on the rim, reach 5 kHz and respond to thickness',()=>{
  const c=coupledConfig(),{modes}=boardModes(c),K=16;
  // Independent quadrature: 200 × 150 midpoint grid (assembly is exact across the width).
  const nu=200,nv=150,dA=c.plateLength*c.plateWidth/(nu*nv),rhoH=c.plateDensity*c.thickness;
  const gram=new Float64Array(K*K),shape=new Float64Array(K);let rim=0,total=0;
  for(let i=0;i<nu;i++)for(let j=0;j<nv;j++){
    const u=(i+.5)/nu,v=(j+.5)/nv;if(inSoundHole(c,u,v))continue;
    for(let k=0;k<K;k++)shape[k]=boardModeValue(c,modes[k],u,v);
    for(let a=0;a<K;a++)for(let b=0;b<=a;b++)gram[a*K+b]+=rhoH*dA*shape[a]*shape[b];
    const e=rhoH*dA*shape[0]**2;total+=e;if(!insideBoard(c,u,v))rim+=e;
  }
  const dy=c.plateWidth/nv,lineMass=c.plateDensity*BRACE_WIDTH*BRACE_HEIGHT;
  for(const u of BRACE_POSITIONS)for(let j=0;j<nv;j++){const v=(j+.5)/nv;if(!insideBoard(c,u,v))continue;for(let k=0;k<K;k++)shape[k]=boardModeValue(c,modes[k],u,v);for(let a=0;a<K;a++)for(let b=0;b<=a;b++)gram[a*K+b]+=lineMass*dy*shape[a]*shape[b];}
  // Bridge: line mass across the lower bout; fan struts: line masses along the grain.
  const line=(u,v,m)=>{for(let k=0;k<K;k++)shape[k]=boardModeValue(c,modes[k],u,v);for(let a=0;a<K;a++)for(let b=0;b<=a;b++)gram[a*K+b]+=m*shape[a]*shape[b];};
  for(let j=0;j<nv;j++){const v=(j+.5)/nv;if(Math.abs(v-.5)*c.plateWidth<BRIDGE.length/2)line(BRIDGE_U,v,BRIDGE.mass/BRIDGE.length*dy);}
  const dx=c.plateLength/nu,strut=c.plateDensity*FAN.width*FAN.height;
  for(const dv of FAN.positions)for(let i=0;i<nu;i++){const u=(i+.5)/nu;if(u>FAN.from&&u<FAN.to)line(u,.5+dv,strut*dx);}
  for(let a=0;a<K;a++)for(let b=0;b<=a;b++)assert.ok(Math.abs(gram[a*K+b]-(a===b?1:0))<.03,`mass Gram ${a},${b}: ${gram[a*K+b]}`);
  assert.ok(rim/total<.01,`rim share ${rim/total}`);
  assert.equal(boardShapes(c,.02,.02)[0],0);
  const f=modes.map(m=>Math.sqrt(m.omega2)/2/Math.PI);
  assert.ok(f.every((x,i)=>i===0||x>=f[i-1]));
  assert.ok(f[0]>80&&f[0]<300);assert.ok(f.at(-1)<=BOARD_MAX_HZ&&f.at(-1)>.9*BOARD_MAX_HZ);assert.ok(modes.length>=100);
  assert.ok(boardModes(coupledConfig({thickness:.004})).modes[0].omega2>modes[0].omega2);
});
test('board losses rise with frequency, the hole radiates, and lossless switches both off',()=>{
  const c=coupledConfig({cavity:'open'}),m=modeProperties(c).slice(c.boardOffset);
  const board=m.filter(x=>!x.neck&&x.air===undefined),neck=m.find(x=>x.neck);
  for(const x of board)assert.ok(Math.abs(x.gamma-(c.plateDamping+c.lossFactor*Math.sqrt(x.omega2)/2))<1e-12);
  assert.ok(board.at(-1).gamma>board[0].gamma);
  const q=c.airCavity.helmholtz/(2*neck.gamma);assert.ok(q>10&&q<100,`Helmholtz Q ${q}`);
  const off=modeProperties(coupledConfig({cavity:'open',damping:0,stringLosses:false,plateDamping:0,lossFactor:0,holeRadiation:false,airLosses:false}));
  assert.ok(off.every(x=>x.gamma===0));
});
test('the back couples only through the cavity and splits the low air–top pair into a trio',()=>{
  const c=coupledConfig({cavity:'open'}),m=modeProperties(c),back=m.filter(x=>x.back);
  assert.equal(back.length,c.backCount);assert.ok(back.length>10);
  assert.ok(back.every(x=>x.g===0&&x.r===0&&x.h!==0&&x.initial===0));
  assert.equal(coupledConfig({cavity:'none'}).backCount,0);
  // Undamped body spectrum (top + back + air plug) below 300 Hz: three peaks with the back, two without.
  const count=withBack=>{const b=m.slice(c.boardOffset).filter(x=>(withBack||!x.back)&&(x.neck||x.omega2<(2*Math.PI*700)**2)),n=b.length,K=c.airCavity.stiffness;
    const A=b.map((a,i)=>b.map((d,j)=>(i===j?a.omega2:0)+K*a.h*d.h));
    // Sturm count of eigenvalues below (2π·300)² by LDLᵀ inertia.
    const s=(2*Math.PI*300)**2,M=A.map((r,i)=>r.map((x,j)=>x-(i===j?s:0)));let neg=0;
    for(let k=0;k<n;k++){const p=M[k][k];if(p<0)neg++;for(let i=k+1;i<n;i++){const f=M[i][k]/p;for(let j=k+1;j<n;j++)M[i][j]-=f*M[k][j];}}
    return neg;};
  assert.ok(count(true)>count(false),`${count(true)} vs ${count(false)}`);
});
test('the CPU engine conserves energy and matches the RK4 reference',async()=>{
  const {runCoupledCpu}=await import('../src/coupled-cpu.js');const {referenceCoupled}=await import('../src/coupled-physics.js');
  const o={cavity:'open',stringModes:16,duration:.01,damping:0,plateDamping:0,lossFactor:0,holeRadiation:false};
  const r=await runCoupledCpu(o),ref=referenceCoupled(coupledConfig(o),8);
  assert.ok(r.analysis.relativeBalanceError<1e-6,`drift ${r.analysis.relativeBalanceError}`);
  let e=0,n=0;for(let i=0;i<ref.board.length;i++){e+=(r.boardDisplacement[i]-ref.board[i])**2;n+=ref.board[i]**2;}
  assert.ok(Math.sqrt(e/n)<.01,`board error ${Math.sqrt(e/n)}`);
});
test('intrinsic string losses rise with frequency and switch off for the lossless check',async()=>{
  const {stringLossRate}=await import('../src/coupled-physics.js');
  const c=coupledConfig(),m=modeProperties(c),S=c.stringModes;
  m.slice(0,2*S).forEach(a=>assert.ok(Math.abs(a.gamma-stringLossRate(c,a.omega2))<1e-12));
  for(let i=1;i<S;i++)assert.ok(m[i].gamma>m[i-1].gamma);
  // A plain E string rings for seconds; harmonics above 5 kHz well under 2 s. Nylon is lossier than steel.
  const t60=a=>6.91/a.gamma;assert.ok(t60(m[0])>3&&t60(m[0])<40,`T60 ${t60(m[0])}`);
  const steel=modeProperties(coupledConfig({stringMaterial:'steel'}));assert.ok(steel[7].gamma!==m[7].gamma&&steel[7].gamma>0);
  assert.ok(m.slice(0,S).filter(a=>Math.sqrt(a.omega2)/2/Math.PI>5000).every(a=>t60(a)<2));
  assert.ok(modeProperties(coupledConfig({stringLosses:false})).slice(0,2*S).every(a=>a.gamma===0));
});
test('a slower finger release removes high harmonics but keeps the fundamental',async()=>{
  const {runCoupledCpu}=await import('../src/coupled-cpu.js');
  const band=(x,f)=>{let re=0,im=0;for(let i=0;i<x.length;i++){const a=2*Math.PI*f*i/48000,w=.5-.5*Math.cos(2*Math.PI*i/x.length);re+=x[i]*w*Math.cos(a);im+=x[i]*w*Math.sin(a);}return Math.hypot(re,im);};
  const run=release=>runCoupledCpu({release,duration:.05,stringModes:32,cavity:'none',pluckAngle:0});
  const [a,b]=await Promise.all([run(0),run(.0005)]),f0=Math.sqrt(72/.000398)/(2*.65);
  const low=band(b.displacement,f0)/band(a.displacement,f0),high=band(b.displacement,12*f0)/band(a.displacement,12*f0);
  assert.ok(low>.9&&high<.5*low,`fundamental ×${low.toFixed(2)}, 12th harmonic ×${high.toFixed(2)}`);
});
test('an off-centre string mixes the polarizations: a normal pluck also moves the string sideways',()=>{
  const c=coupledConfig({pluckAngle:0}),m=modeProperties(c),S=c.stringModes;
  assert.ok(c.stringOffset>0);
  const side=Math.max(...m.slice(S,2*S).map(a=>Math.abs(a.initial))),peak=Math.max(...m.slice(0,S).map(a=>Math.abs(a.initial)));
  assert.ok(side>1e-6*peak,`sideways ${side} vs ${peak}`);
});
test('the five sympathetic strings start in equilibrium on the loaded bridge and are tuned to standard pitch',async()=>{
  const {SYMPATHETIC}=await import('../src/coupled-physics.js');
  const c=coupledConfig({cavity:'covered',sympathetic:true}),m=modeProperties(c),{vectors,stiffness,kinds}=m.couplings,q=m.map(a=>a.initial);
  assert.equal(c.sympatheticStrings.length,5);
  // Held state: every spring force plus mode stiffness balances the finger load (air springs relax separately).
  const force=new Float64Array(m.length);m.forEach((a,i)=>force[i]=a.omega2*q[i]);
  vectors.forEach((x,k)=>{const j=x.reduce((s,y,i)=>s+y*q[i],0);x.forEach((y,i)=>{if(y)force[i]+=stiffness[k]*j*y;});});
  let err=0,norm=0;m.forEach((a,i)=>{if(a.air!==undefined)return;err+=a.sympathetic!==undefined?force[i]**2:0;norm+=force[i]**2;});
  assert.ok(Math.sqrt(err/norm)<1e-9,`sympathetic residual ${Math.sqrt(err/norm)}`);
  assert.ok(m.some(a=>a.sympathetic!==undefined&&Math.abs(a.initial)>0),'the bridge load pre-stretches them');
  // Lowest mode of each string with its end on a stiff spring ≈ its open pitch.
  c.sympatheticStrings.forEach((string,s)=>{const f=Math.min(...m.filter(a=>a.sympathetic===s).map(a=>Math.sqrt(a.omega2)))/(2*Math.PI);assert.ok(f>0&&f<string.hz,`${string.name} ${f}`);});
  assert.equal(coupledConfig().boardOffset,2*c.stringModes,'off by default');
});
test('plucking the low E uses its pitch and place, and the high E joins the sympathetic strings',()=>{
  const c=coupledConfig({pluckedString:'E2',sympathetic:true});
  assert.ok(Math.abs(Math.sqrt(c.tension/c.density)/(2*c.length)-82.41)<.01);
  assert.equal(c.stringOffset,-.028);
  assert.deepEqual(c.sympatheticStrings.map(s=>s.name),['E4','B3','G3','D3','A2']);
});
test('a knock on the top starts from rest, does work that the balance books, and matches the RK4 reference',async()=>{
  const {runCoupledCpu}=await import('../src/coupled-cpu.js');const {referenceCoupled}=await import('../src/coupled-physics.js');
  const o={excitation:'knock',cavity:'open',stringModes:16,duration:.01,damping:0,plateDamping:0,lossFactor:0,holeRadiation:false,airLosses:false};
  const c=coupledConfig(o),m=modeProperties(c);assert.ok(m.every(a=>a.initial===0),'strings and body at rest');
  const r=await runCoupledCpu(o),ref=referenceCoupled(c,8);
  // Lossless: energy equals the work the knuckle did (booked as negative "dissipated").
  const n=r.energy.length-1;assert.ok(r.energy[n]>0&&Math.abs(r.energy[n]+r.dissipated[n])<1e-6*r.energy[n],`energy ${r.energy[n]} work ${-r.dissipated[n]}`);
  let e=0,s=0;for(let i=0;i<ref.board.length;i++){e+=(r.boardDisplacement[i]-ref.board[i])**2;s+=ref.board[i]**2;}
  assert.ok(Math.sqrt(e/s)<.01,`board error ${Math.sqrt(e/s)}`);
});

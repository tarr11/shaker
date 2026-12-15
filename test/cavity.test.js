import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coupledConfig,modeProperties,referenceCoupled,stateEnergy} from '../src/coupled-physics.js';
import {AIR_DENSITY,HOLE_RADIUS} from '../src/cavity-model.js';
import {HOLE_MIC_DISTANCE,createPressureVolume,microphonePosition,recordBoardPressure} from '../src/board-radiation.js';

test('open cavity equalizes static pressure, and open and covered plucks produce different responses',()=>{
  const settings={duration:.025,stringModes:8,plateModes:2,damping:0,plateDamping:0};
  const open=coupledConfig({...settings,cavity:'open'});
  const covered=coupledConfig({...settings,cavity:'covered'});
  const openModes=modeProperties(open),coveredModes=modeProperties(covered);
  const volume=modes=>modes.reduce((sum,m)=>sum+m.h*m.initial,0);
  assert.ok(Math.abs(volume(openModes))<1e-15);
  assert.ok(Math.abs(volume(coveredModes))>1e-12);
  assert.equal(openModes.length,coveredModes.length+1);
  for(const [cfg,modes] of [[open,openModes],[covered,coveredModes]]){
    assert.ok(stateEnergy(modes.map(m=>m.initial),modes.map(()=>0),cfg,modes).total>0);
  }
  const a=referenceCoupled(open,16),b=referenceCoupled(covered,16);
  assert.ok(a.holeFlow.some(p=>Math.abs(p)>1e-6));
  assert.ok(b.holeFlow.every(p=>p===0));
  assert.ok(b.cavityPressure.some(p=>Math.abs(p)>.01));
  assert.ok(a.board.some((p,i)=>Math.abs(p-b.board[i])>1e-8));
});

test('only the open aperture contributes pressure from a hole acceleration',()=>{
  const cfg=coupledConfig({duration:.01,stringModes:8,plateModes:2,cavity:'open'});
  const result={cfg,plateAcceleration:new Float32Array(cfg.samples*cfg.plateCount),holeAcceleration:new Float32Array(cfg.samples).fill(.02)};
  const open=recordBoardPressure(result,.25);
  const covered=recordBoardPressure({...result,cfg:{...cfg,airCavity:{open:false}}},.25);
  assert.ok(open.firstSample>35);
  assert.ok(open.peak>.001);
  assert.equal(covered.firstSample,-1);
  assert.equal(covered.peak,0);
});

test('mic at the hole matches the on-axis pressure integral of a uniformly accelerating disk',()=>{
  const cfg=coupledConfig({duration:.01,stringModes:8,plateModes:2,cavity:'open'});
  const flowAcceleration=.02;
  const r={cfg,plateAcceleration:new Float32Array(cfg.samples*cfg.plateCount),holeAcceleration:new Float32Array(cfg.samples).fill(flowAcceleration)};
  const h=HOLE_MIC_DISTANCE;
  const mic=recordBoardPressure(r,h);
  const expected=AIR_DENSITY*flowAcceleration*(Math.hypot(h,HOLE_RADIUS)-h)/(Math.PI*HOLE_RADIUS**2);
  assert.ok(Math.abs(mic.pressure.at(-1)/expected-1)<.004);
  assert.ok(mic.firstSample<10);
  const volume=createPressureVolume(r);
  const receiver=microphonePosition(cfg,h);
  const samplePoint=volume.points.findIndex(point=>point.every((x,i)=>x===receiver[i]));
  assert.ok(samplePoint>=0);
  for(const sample of [0,mic.firstSample,100,350]){
    assert.ok(Math.abs(volume.frame(sample)[samplePoint]-mic.pressure[sample])<1e-7);
  }
  const covered=recordBoardPressure({...r,cfg:{...cfg,airCavity:{open:false}}},h);
  // The top surrounds the hole, so its nearest edge is no farther than the opening.
  assert.ok(covered.predictedArrival>=mic.predictedArrival);
  assert.equal(covered.firstSample,-1);
});
test('air standing waves: Neumann modes of the outline, normalized, coupled to the walls by ∫ψφ dA',async()=>{
  const {airModes}=await import('../src/air-modes.js');
  const {outlineHalfWidth,boardModeValue,boardModes,backPanel}=await import('../src/plate-modes.js');
  const c=coupledConfig({cavity:'open'}),air=airModes(c),{basisU:Na,basisV:Nb}=air;
  const psi=(m,u,v)=>{let s=0;for(let a=0;a<Na;a++)for(let b=0;b<Nb;b++)s+=m.coef[a*Nb+b]*Math.cos(a*Math.PI*u)*Math.cos(b*Math.PI*v);return s;};
  // Independent midpoint grid over the outline (hole included: air fills it).
  const N=300,pts=[];for(let i=0;i<N;i++)for(let j=0;j<N;j++){const u=(i+.5)/N,v=(j+.5)/N;if(Math.abs(2*v-1)<outlineHalfWidth(u))pts.push([u,v]);}
  const mean=(f)=>pts.reduce((s,[u,v])=>s+f(u,v),0)/pts.length;
  const [m0,m1]=air.modes;
  assert.ok(Math.abs(mean((u,v)=>psi(m0,u,v)**2)-1)<.02,'mean square 1');
  assert.ok(Math.abs(mean((u,v)=>psi(m0,u,v)*psi(m1,u,v)))<.02,'orthogonal');
  assert.ok(Math.abs(mean((u,v)=>psi(m0,u,v)))<.02,'no net volume: the uniform part is the lumped spring');
  // First mode is lengthwise, ≈ c/2L for a 0.48 m body, lowered by the narrow waist.
  const f0=Math.sqrt(m0.omega2)/(2*Math.PI);assert.ok(f0>330&&f0<420,`first air mode ${f0}`);
  // Wall coupling of the largest top mode against direct quadrature (unpruned entry).
  const big=m0.top.reduce((b,x,i)=>Math.abs(x)>Math.abs(m0.top[b])?i:b,0),mode=boardModes(c).modes[big];
  const A=c.plateLength*c.plateWidth,{inSoundHole}=await import('../src/plate-modes.js');
  const direct=pts.reduce((s,[u,v])=>s+(inSoundHole(c,u,v)?0:psi(m0,u,v)*boardModeValue(c,mode,u,v)),0)*A/(N*N);
  assert.ok(Math.abs(direct-m0.top[big])<.02*Math.abs(direct),`coupling ${m0.top[big]} vs ${direct}`);
});
test('air standing waves leave the held state relaxed and can be switched off',()=>{
  const c=coupledConfig({cavity:'open'}),m=modeProperties(c),{vectors}=m.couplings;
  assert.ok(c.airCount>=6,'air modes up to 1.5 kHz');
  for(const x of vectors.filter((_,k)=>m.couplings.kinds[k]==='cavity').slice(1)){const j=x.reduce((s,y,i)=>s+y*m[i].initial,0),scale=Math.hypot(...x.slice(c.boardOffset,c.airOffset))*Math.hypot(...m.slice(c.boardOffset,c.airOffset).map(y=>y.initial));assert.ok(Math.abs(j)<1e-9*scale);}
  assert.equal(coupledConfig({cavity:'open',airModes:false}).airCount,0);
  assert.equal(coupledConfig({cavity:'none'}).airCount,0);
});
test('baffle step: low front pressure halves, high passes, and the back is heard only at low frequency',async()=>{
  const {addBackAndBaffleStep,baffleStepHz}=await import('../src/board-radiation.js');
  const cfg=coupledConfig({cavity:'open'}),N=48000,amp=(x)=>{let m=0;for(let i=N/2;i<N;i++)m=Math.max(m,Math.abs(x[i]));return m;};
  assert.ok(Math.abs(baffleStepHz(cfg)-320)<5);
  for(const [f,want] of [[20,.5],[5000,1]]){
    const sum=Float64Array.from({length:N},(_,i)=>Math.sin(2*Math.PI*f*i/N));
    addBackAndBaffleStep({cfg,backVolumeAcceleration:new Float32Array(N)},[0,.25,0],sum);
    assert.ok(Math.abs(amp(sum)-want)<.03,`${f} Hz front gain ${amp(sum)}`);
    const back=Float32Array.from({length:N},(_,i)=>Math.sin(2*Math.PI*f*i/N)),out=new Float64Array(N);
    addBackAndBaffleStep({cfg,backVolumeAcceleration:back},[0,.25,0],out);
    const mono=AIR_DENSITY/(4*Math.PI*(cfg.plateWidth/2+.1+Math.hypot(.25,cfg.plateWidth/2)));
    assert.ok(f<100?Math.abs(amp(out)/mono-1)<.03:amp(out)/mono<.1,`${f} Hz back gain ${amp(out)/mono}`);
  }
});

import {cavityParameters} from './cavity-model.js';
import {wireRigidity} from './string-contact.js';
import {stringRitzModes,ritzValue,ritzContact} from './string-ritz.js';
import {airModes,AIR_MODE} from './air-modes.js';
import {BRIDGE_U,boardModes,boardShapes,boardSlopesY,backModes,BOARD_SHAPES} from './plate-modes.js';
// Galerkin model of a tensioned string in two transverse polarizations, a
// soundboard (guitar-shaped braced orthotropic Ritz plate, or the analytic
// simply supported rectangle), and conservative springs. Coordinates are mass
// normalized (sqrt(kg)*m). Mode layout: [vertical string | horizontal string |
// top | back | air plug in the open hole]. The back couples only through the
// cavity pressure.
//
// Couplings, each a spring on a jump c·q:
//   g: vertical bridge, string end − board displacement at the bridge;
//   r: horizontal saddle, string end − saddle-top sideways motion, which is the
//      bridge rocking: −SADDLE_HEIGHT · ∂w/∂y of the top at the bridge;
//   h: lumped cavity volume change;
//   air k: standing wave k of the air inside the body (see air-modes.js),
//      wall motion it sees minus its own air coordinate. Layout then ends
//      [... | back | air standing waves | air plug].
export const SADDLE_HEIGHT=.012;
// Where the string meets the top: the classical saddle line, or the centre of the test rectangle.
export function bridgeU(c){return c.board==='guitar'?BRIDGE_U:.5;}
// The high E is the outermost string: ≈28 mm off the centre line at a classical
// bridge (≈58 mm string spread). Off-centre, vertical string motion also drives
// antisymmetric top modes, so the two polarizations mix and beat.
export function bridgeV(c){return c.board==='guitar'?.5+(c.stringOffset??0)/c.plateWidth:.5;}
// Body materials for top, braces and back. Cedar is the classical guitar (back:
// mahogany, plate-modes BACK). Glass is the impossible one: soda-lime glass,
// isotropic, E = 70 GPa, ρ = 2500, internal loss factor ≈ 1·10⁻³ (Q ≈ 1000;
// typical glass is 10⁻⁴–10⁻³), versus 0.02 for wood. The rosewood bridge stays.
export const BODY_MATERIALS={
  cedar:{young:8.5e9,density:390,poisson:.3,lossFactor:.02,isotropic:false},
  // Diamond top (polycrystalline CVD diamond, E ≈ 1050 GPa, ρ = 3510, loss
  // factor ≈ 10⁻⁴): thinned to 1 mm and left unbraced, as a luthier would.
  // Mahogany back as on the cedar guitar.
  diamond:{young:1050e9,density:3510,poisson:.07,lossFactor:1e-4,isotropic:true,thickness:.001,unbraced:true},
  // All-diamond body: top and back both 1 mm, unbraced.
  'diamond-all':{young:1050e9,density:3510,poisson:.07,lossFactor:1e-4,isotropic:true,thickness:.001,unbraced:true,back:{young:1050e9,density:3510,isotropic:true,thickness:.001,unbraced:true}},
  glass:{young:70e9,density:2500,poisson:.22,lossFactor:.001,isotropic:true,back:{young:70e9,density:2500,isotropic:true}},
};
export function coupledConfig(options={}) {
  const body=BODY_MATERIALS[options.bodyMaterial??'cedar'];if(!body)throw new Error('Unknown body material.');
  options={young:body.young,plateDensity:body.density,poisson:body.poisson,lossFactor:body.lossFactor,isotropic:body.isotropic,backMaterial:body.back,unbraced:!!body.unbraced,...(body.thickness?{thickness:body.thickness}:{}),...options};
  // Which string is plucked: the high E (default, the original model) or the
  // wound low E, using its tension, pitch, bridge offset and core stiffness.
  const plucked=options.pluckedString??'E4';
  if(plucked!=='E4'){
    const string=SYMPATHETIC.strings.find(s=>s.name===plucked);if(!string)throw new Error('Unknown string.');
    const base=sympatheticConfig({length:options.length??.65,stringMaterial:options.stringMaterial??'nylon'},string);
    options={tension:string.tension,density:base.density,bendingRigidity:base.bendingRigidity,stringOffset:string.offset,...options};
  }
  const c={pluckedString:'E4',bodyMaterial:'cedar',length:.65,tension:72,density:.000398,amplitude:.001,pluck:.2,pickup:.37,damping:0,stringLosses:true,plateLength:.48,plateWidth:.36,thickness:.0025,young:8.5e9,poisson:.3,plateDensity:390,plateDamping:1.5,bridgeStiffness:20000,stringModes:48,plateModes:4,contactWidth:.012,sampleRate:48000,duration:4,cavity:'none',board:'guitar',lossFactor:.02,holeRadiation:true,pluckAngle:45,release:.0002,stringMaterial:'nylon',stringOffset:.028,sympathetic:false,...options};
  for(const key of ['length','tension','density','plateLength','plateWidth','thickness','young','plateDensity','duration'])if(!Number.isFinite(c[key])||c[key]<=0)throw new Error(`Invalid coupled-model ${key}.`);
  if(c.sampleRate!==48000||c.duration>6||c.tension<20||c.tension>120||!Number.isFinite(c.amplitude)||Math.abs(c.amplitude)>.003||c.pluck<.1||c.pluck>.9||!Number.isFinite(c.pluck)||c.pickup<=0||c.pickup>=1||!Number.isFinite(c.pickup)||c.thickness<.0005||c.thickness>.006||c.young<1e9||c.young>1500e9||![8,16,32,48,64].includes(c.stringModes)||![2,3,4,6].includes(c.plateModes)||!Number.isFinite(c.poisson)||c.poisson<0||c.poisson>=.5||![c.damping,c.plateDamping].every(x=>Number.isFinite(x)&&x>=0&&x<=5)||!Number.isFinite(c.bridgeStiffness)||c.bridgeStiffness<0||c.bridgeStiffness>100000)throw new Error('Unsupported coupled-model parameters.');
  if(!STRING_MATERIALS[c.stringMaterial])throw new Error('String material must be nylon or steel.');
  const material=STRING_MATERIALS[c.stringMaterial];
  c.bendingRigidity=options.bendingRigidity??wireRigidity(c.density,material.young,material.density);if(!Number.isFinite(c.bendingRigidity)||c.bendingRigidity<0||c.bendingRigidity>.001||!Number.isFinite(c.contactWidth)||c.contactWidth<0||c.contactWidth>.05)throw new Error('Invalid string stiffness or contact width.');
  c.speed=Math.sqrt(c.tension/c.density);c.rigidity=c.young*c.thickness**3/(12*(1-c.poisson**2));
  c.stringMass=c.density*c.length/2;c.plateMass=c.plateDensity*c.thickness*c.plateLength*c.plateWidth/4;
  if(!Number.isFinite(c.pluckAngle)||c.pluckAngle<0||c.pluckAngle>75)throw new Error('Pluck angle must be 0–75° from the top normal.');
  if(!['pluck','knock'].includes(c.excitation??'pluck'))throw new Error('Excitation must be pluck or knock.');
  if(c.excitation==='knock')c.amplitude=0; // strings at rest
  if(!Number.isFinite(c.release)||c.release<0||c.release>.003)throw new Error('Release time must be 0–3 ms.');
  if(!Number.isFinite(c.lossFactor)||c.lossFactor<0||c.lossFactor>.1)throw new Error('Board loss factor must be 0–0.1.');
  if(!BOARD_SHAPES.includes(c.board))throw new Error('Choose a guitar or rectangular soundboard.');
  if(!['none','open','covered'].includes(c.cavity))throw new Error('Choose no cavity, an open hole, or a covered hole.');
  // The back shares the top's material only when the body material says so;
  // otherwise it is mahogany (wood loss factor 0.02). Zero loss stays zero for the lossless check.
  c.backLossFactor=c.lossFactor===0?0:(c.backMaterial||c.bodyMaterial==='cedar'?c.lossFactor:.02);
  c.airCavity=cavityParameters(c);
  c.sympatheticStrings=c.board==='guitar'&&c.sympathetic!==false?SYMPATHETIC.strings.filter(s=>s.name!==c.pluckedString):[];
  c.boardOffset=2*c.stringModes+2*SYMPATHETIC.modes*c.sympatheticStrings.length;c.plateCount=boardModes(c).modes.length;
  c.backOffset=c.boardOffset+c.plateCount;c.backCount=backModes(c).length;
  c.airOffset=c.backOffset+c.backCount;c.airCount=airModes(c).modes.length;
  c.modes=c.airOffset+c.airCount+Number(c.airCavity.open);c.samples=Math.round(c.duration*c.sampleRate);
  if(c.modes>MAX_MODES)throw new Error(`Model has ${c.modes} modes; the solver supports ${MAX_MODES}.`);
  const modes=modeProperties(c);
  const bound=Math.max(...modes.map(m=>m.omega2))+c.bridgeStiffness*modes.reduce((s,m)=>s+m.g*m.g+m.r*m.r,0)+c.airCavity.stiffness*modes.reduce((s,m)=>s+m.h*m.h,0)+modes.couplings.vectors.slice(3).reduce((s,x,k)=>s+modes.couplings.stiffness[3+k]*x.reduce((t,y)=>t+y*y,0),0);
  c.substeps=options.substeps??Math.max(1,Math.ceil(Math.sqrt(bound)/(.5*c.sampleRate)));
  if(!Number.isInteger(c.substeps)||c.substeps<1||c.substeps>32)throw new Error('Choose 1–32 internal steps per audio sample.');
  c.dt=1/(c.sampleRate*c.substeps);return c;
}
export const MAX_MODES=768;
// The other five open strings of a classical guitar, tuned to standard pitch and
// left unplucked. They hang on the same bridge, so they ring in sympathy, and
// near-coincident partials beat with the high E's (A's 3rd and low E's 4th at
// ≈330 Hz, B's 4th at 988 Hz, G's 5th at 980 Hz). Normal-tension nylon set
// (≈D'Addario EJ45) tensions; offsets across the bridge from the centre line
// (high E is +28 mm). Wound basses use the bending stiffness of a 0.75 mm nylon
// core; their losses use the nylon formula, an approximation.
export const SYMPATHETIC={modes:24,strings:[
  {name:'E4',hz:329.63,tension:72,offset:.028},
  {name:'B3',hz:246.94,tension:59,offset:.017},
  {name:'G3',hz:196.00,tension:54,offset:.006},
  {name:'D3',hz:146.83,tension:66,offset:-.006,wound:true},
  {name:'A2',hz:110.00,tension:70,offset:-.017,wound:true},
  {name:'E2',hz:82.41,tension:69,offset:-.028,wound:true},
]};
export function sympatheticConfig(c,string){
  const density=string.tension/(2*c.length*string.hz)**2,m=STRING_MATERIALS[c.stringMaterial];
  const bendingRigidity=string.wound?m.young*Math.PI*.00075**4/64:wireRigidity(density,m.young,m.density);
  return {...c,tension:string.tension,density,bendingRigidity,stringModes:SYMPATHETIC.modes};
}
// Intrinsic string losses (Valette & Cuesta; Paté, Le Carrou & Fabre 2014):
//   1/Q = 1/Q_air + 1/Q_visco + 1/Q_thermo
//   Q_air⁻¹  = R/(2πμf),  R = 2πη + 2πd√(πηρ_air f)   (viscous air drag)
//   Q_visco⁻¹ = 4π²μ·EI·δ_ve·f²/T²                      (internal friction in bending)
//   Q_thermo⁻¹ = δ_th                                     (thermoelastic)
// δ_ve and δ_th are typical plain-steel values, to be calibrated against recordings.
export const STRING_LOSS={airViscosity:1.8e-5,airDensity:1.2};
// Plain treble strings. Steel: typical δ values (Valette & Cuesta). Nylon (as on
// a classical guitar): E ≈ 5 GPa, so bending stiffness and its loss are tiny;
// the frequency-independent internal loss δ = 2·10⁻⁴ is fitted to a recording of
// a classical guitar (open E fundamental T60 6.4 s, harmonics 3–8 within ≈25%). With 72 N and the
// same 0.398 g/m as before, nylon gives a 0.67 mm string (a real high E is 0.71 mm).
export const STRING_MATERIALS={
  steel:{density:7850,young:200e9,viscoelastic:4.5e-3,internal:2e-4},
  nylon:{density:1140,young:5e9,viscoelastic:4.5e-3,internal:2e-4},
};
export function stringLossRate(c,omega2){
  const f=Math.sqrt(omega2)/(2*Math.PI),L=STRING_LOSS,S=STRING_MATERIALS[c.stringMaterial??'steel'],mu=c.density,d=Math.sqrt(4*mu/(Math.PI*S.density));
  const R=2*Math.PI*L.airViscosity+2*Math.PI*d*Math.sqrt(Math.PI*L.airViscosity*L.airDensity*f);
  const inverseQ=R/(2*Math.PI*mu*f)+4*Math.PI**2*mu*c.bendingRigidity*S.viscoelastic*f*f/c.tension**2+S.internal;
  return Math.sqrt(omega2)*inverseQ/2;
}
export const COUPLINGS=['g','r','h'];
export function couplingStiffness(c){return [c.bridgeStiffness,c.bridgeStiffness,c.airCavity.stiffness];}
// (I + Uᵀ D U)⁻¹ for U_k = sqrt(κ_k) c_k, the Woodbury core for rank-3 springs.
export function couplingCore(modes,diagonal,stiffness){
  const M=[[1,0,0],[0,1,0],[0,0,1]];
  modes.forEach((m,i)=>{for(let a=0;a<3;a++)for(let b=0;b<3;b++)M[a][b]+=Math.sqrt(stiffness[a]*stiffness[b])*diagonal[i]*m[COUPLINGS[a]]*m[COUPLINGS[b]];});
  return invert3(M);
}
function invert3(m){
  const [[a,b,c],[d,e,f],[g,h,i]]=m,A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;
  return [[A/det,-(b*i-c*h)/det,(b*f-c*e)/det],[B/det,(a*i-c*g)/det,-(a*f-c*d)/det],[C/det,-(a*h-b*g)/det,(a*e-b*d)/det]];
}
// Solve (diag(1/D) + Σ κ_k c_k c_kᵀ) x = f.
function coupledSolve(modes,diagonal,stiffness,core,f){
  const x=f.map((v,i)=>v*diagonal[i]),w=[0,0,0];
  for(let k=0;k<3;k++)w[k]=Math.sqrt(stiffness[k])*modes.reduce((s,m,i)=>s+m[COUPLINGS[k]]*x[i],0);
  const y=[0,1,2].map(a=>core[a][0]*w[0]+core[a][1]*w[1]+core[a][2]*w[2]);
  return x.map((v,i)=>v-diagonal[i]*COUPLINGS.reduce((s,key,k)=>s+Math.sqrt(stiffness[k])*modes[i][key]*y[k],0));
}
export function modeProperties(c) {
  const modes=[],ritz=stringRitzModes(c);
  for(const polarization of ['vertical','horizontal'])for(const mode of ritz){
    const end=mode.coefficients[0],vertical=polarization==='vertical';
    modes.push({omega2:mode.omega2,g:vertical?end:0,r:vertical?0:end,h:0,gamma:c.damping+(c.stringLosses?stringLossRate(c,mode.omega2):0),initial:0,pickup:vertical?ritzValue(mode.coefficients,c.pickup):0,contact:ritzContact(mode.coefficients,c),center:ritzValue(mode.coefficients,c.pluck),polarization});
  }
  c.sympatheticStrings.forEach((string,s)=>{
    const cs=sympatheticConfig(c,string);
    for(const polarization of ['vertical','horizontal'])for(const mode of stringRitzModes(cs))
      modes.push({omega2:mode.omega2,g:0,r:0,h:0,gamma:c.damping+(c.stringLosses?stringLossRate(cs,mode.omega2):0),initial:0,pickup:0,contact:0,center:0,polarization:'sympathetic',sympathetic:s,vertical:polarization==='vertical',end:mode.coefficients[0]});
  });
  const board=boardModes(c),atBridge=boardShapes(c,bridgeU(c),bridgeV(c)),slope=c.board==='guitar'?boardSlopesY(c,bridgeU(c),bridgeV(c)):new Float64Array(board.modes.length);
  board.modes.forEach((mode,i)=>{
    const h=c.airCavity.stiffness?mode.area:0;
    // Viscous drag plus wood hysteresis: loss factor η gives γ = ηω/2 (Q = 1/η).
    modes.push({omega2:mode.omega2,g:-atBridge[i],r:-SADDLE_HEIGHT*slope[i],h,gamma:c.plateDamping+c.lossFactor*Math.sqrt(mode.omega2)/2,initial:0,pickup:0,m:mode.m,n:mode.n});
  });
  for(const mode of backModes(c))modes.push({omega2:mode.omega2,g:0,r:0,h:mode.area,gamma:c.plateDamping+c.backLossFactor*Math.sqrt(mode.omega2)/2,initial:0,pickup:0,back:true});
  // With an open hole static pressure equalizes by moving air through it.
  // A covered cavity keeps its pressure spring even in the held equilibrium.
  const open=c.airCavity.open,stiffness=couplingStiffness(c);if(open)stiffness[2]=0;
  const sympathetic=sympatheticSprings(c,modes);
  const vectors=[...COUPLINGS.map(key=>Float64Array.from(modes,m=>m[key])),...sympathetic.vectors],springs=[...stiffness,...sympathetic.stiffness];
  const diagonal=modes.map(m=>1/m.omega2),core=couplingCoreN(vectors,diagonal,springs);
  // Unit finger loads in each polarization, then match the held displacement.
  const load=key=>modes.map(m=>m.polarization===key?m.contact:0);
  const unit={vertical:staticSolve(vectors,springs,diagonal,core,load('vertical')),horizontal:staticSolve(vectors,springs,diagonal,core,load('horizontal'))};
  const at=(key,u)=>u.reduce((s,x,i)=>s+(modes[i].polarization===key?modes[i].center*x:0),0);
  const C=[[at('vertical',unit.vertical),at('vertical',unit.horizontal)],[at('horizontal',unit.vertical),at('horizontal',unit.horizontal)]];
  const target=[c.amplitude,c.amplitude*Math.tan(c.pluckAngle*Math.PI/180)],det=C[0][0]*C[1][1]-C[0][1]*C[1][0];
  const F=[(target[0]*C[1][1]-C[0][1]*target[1])/det,(C[0][0]*target[1]-C[1][0]*target[0])/det];
  modes.forEach((m,i)=>{m.initial=F[0]*unit.vertical[i]+F[1]*unit.horizontal[i];m.load=m.polarization==='vertical'?F[0]*m.contact:m.polarization==='horizontal'?F[1]*m.contact:0;});
  // Air standing waves start relaxed: no pressure gradients in the held state.
  const air=airModes(c);
  air.modes.forEach((mode,k)=>{
    const omega=Math.sqrt(mode.omega2);let wall=0;
    for(let i=0;i<c.plateCount;i++)wall+=mode.top[i]*modes[c.boardOffset+i].initial;
    for(let i=0;i<c.backCount;i++)wall+=mode.back[i]*modes[c.backOffset+i].initial;
    modes.push({omega2:0,g:0,r:0,h:0,gamma:c.airLosses===false?0:omega/(2*AIR_MODE.q),initial:wall*Math.sqrt(air.stiffness)/omega,pickup:0,air:k});
  });
  if(open){
    const neck=1/Math.sqrt(c.airCavity.inertance);
    const volume=modes.reduce((sum,mode)=>sum+mode.h*mode.initial,0);
    modes.push({omega2:0,g:0,r:0,h:neck,gamma:c.holeRadiation?c.airCavity.neckDamping:0,initial:-volume/neck,pickup:0,neck:true});
  }
  modes.couplings=couplingVectors(c,modes,stiffness.map((k,i)=>i===2?c.airCavity.stiffness:k),air);
  return modes;
}
// Each sympathetic string end hangs on the top through its own bridge springs
// (vertical, and sideways via saddle rocking), at its own place across the bridge.
function sympatheticSprings(c,modes){
  const vectors=[],stiffness=[],kinds=[];
  c.sympatheticStrings.forEach((string,s)=>{
    const v=.5+string.offset/c.plateWidth,at=boardShapes(c,bridgeU(c),v),slope=boardSlopesY(c,bridgeU(c),v);
    for(const vertical of [true,false]){
      const x=new Float64Array(modes.length);
      modes.forEach((m,i)=>{if(m.sympathetic===s&&m.vertical===vertical)x[i]=m.end;});
      for(let i=0;i<c.plateCount;i++)x[c.boardOffset+i]=vertical?-at[i]:-SADDLE_HEIGHT*slope[i];
      vectors.push(x);stiffness.push(c.bridgeStiffness);kinds.push('bridge');
    }
  });
  return {vectors,stiffness,kinds};
}
// Woodbury solve of (diag(1/D) + Σ κ_k x_k x_kᵀ) u = f.
function staticSolve(vectors,stiffness,diagonal,core,f){
  const u=f.map((v,i)=>v*diagonal[i]),R=vectors.length,w=vectors.map((x,k)=>Math.sqrt(stiffness[k])*x.reduce((s,y,i)=>s+y*u[i],0));
  const y=core.map(row=>row.reduce((s,a,b)=>s+a*w[b],0));
  return u.map((v,i)=>{let s=0;for(let k=0;k<R;k++)if(vectors[k][i])s+=Math.sqrt(stiffness[k])*vectors[k][i]*y[k];return v-diagonal[i]*s;});
}
// Every spring as a dense vector over the modes, with its stiffness:
// g, r, h, then one per air standing wave.
function couplingVectors(c,modes,base,air){
  const vectors=COUPLINGS.map(key=>Float64Array.from(modes,m=>m[key])),stiffness=[...base],kinds=['bridge','bridge','cavity'];
  air.modes.forEach((mode,k)=>{
    const x=new Float64Array(modes.length);
    for(let i=0;i<c.plateCount;i++)x[c.boardOffset+i]=mode.top[i];
    for(let i=0;i<c.backCount;i++)x[c.backOffset+i]=mode.back[i];
    x[c.airOffset+k]=-Math.sqrt(mode.omega2/air.stiffness);
    vectors.push(x);stiffness.push(air.stiffness);kinds.push('cavity');
  });
  // Sympathetic bridge springs; their vectors are padded to the full mode count.
  const sympathetic=sympatheticSprings(c,modes);
  sympathetic.vectors.forEach((x,k)=>{const y=new Float64Array(modes.length);y.set(x);vectors.push(y);stiffness.push(sympathetic.stiffness[k]);kinds.push('bridge');});
  return {vectors,stiffness,kinds};
}
// (I + Uᵀ D U)⁻¹ for any number of springs, U_k = sqrt(κ_k) x_k.
export function couplingCoreN(vectors,diagonal,stiffness){
  const R=vectors.length,M=Array.from({length:R},(_,a)=>Array.from({length:R},(_,b)=>a===b?1:0));
  for(let a=0;a<R;a++)for(let b=a;b<R;b++){let s=0;const x=vectors[a],y=vectors[b];for(let i=0;i<x.length;i++)if(x[i]&&y[i])s+=x[i]*y[i]*diagonal[i];M[a][b]+=Math.sqrt(stiffness[a]*stiffness[b])*s;M[b][a]=M[a][b];}
  const I=M.map((row,a)=>[...row,...Array.from({length:R},(_,b)=>a===b?1:0)]);
  for(let col=0;col<R;col++){let p=col;for(let r=col+1;r<R;r++)if(Math.abs(I[r][col])>Math.abs(I[p][col]))p=r;[I[col],I[p]]=[I[p],I[col]];const d=I[col][col];for(let j=0;j<2*R;j++)I[col][j]/=d;for(let r=0;r<R;r++)if(r!==col){const f=I[r][col];if(f)for(let j=0;j<2*R;j++)I[r][j]-=f*I[col][j];}}
  return I.map(row=>row.slice(R));
}
// The finger's hold force fades out over c.release seconds (raised cosine)
// instead of vanishing at once; release 0 is the instant release.
export function releaseFactor(c,t){return t>=c.release?0:.5*(1+Math.cos(Math.PI*t/c.release));}
// External drive: generalized force = profile(t) · drive_i.
//   pluck: the finger's hold force fading out (drive = held load, profile 1 → 0);
//   knock: a knuckle on the top at (knockU, knockV), a half-sine force pulse of
//   knockForce newtons over knockDuration seconds, strings at rest
//   (≈30 N over 1 ms, an impulse of ≈0.02 N·s; estimates).
export const KNOCK={force:30,duration:.001};
export function excitationDrive(c,modes){
  if(c.excitation!=='knock')return Float64Array.from(modes,m=>m.load??0);
  const drive=new Float64Array(modes.length),shape=boardShapes(c,c.knockU??bridgeU(c),c.knockV??.5);
  for(let i=0;i<c.plateCount;i++)drive[c.boardOffset+i]=shape[i];
  return drive;
}
export function excitationProfile(c,t){
  if(c.excitation!=='knock')return releaseFactor(c,t);
  const T=c.knockDuration??KNOCK.duration;return t>=T?0:(c.knockForce??KNOCK.force)*Math.sin(Math.PI*t/T);
}
export function stateEnergy(q,v,c,modes=modeProperties(c)) {
  let string=0,plate=0,jump=0,side=0,volume=0,neck=0;
  modes.forEach((m,i)=>{const e=.5*(v[i]**2+m.omega2*q[i]**2);if(i<c.boardOffset)string+=e;else if(m.neck||m.air!==undefined)neck+=e;else plate+=e;jump+=m.g*q[i];side+=m.r*q[i];volume+=m.h*q[i];});
  const {vectors,stiffness,kinds}=modes.couplings;let extraBridge=0;for(let k=3;k<vectors.length;k++){let j=0;for(let i=0;i<q.length;i++)j+=vectors[k][i]*q[i];if(kinds[k]==='bridge')extraBridge+=.5*stiffness[k]*j*j;else neck+=.5*stiffness[k]*j*j;}
  const bridge=.5*c.bridgeStiffness*(jump*jump+side*side)+extraBridge;const cavity=.5*c.airCavity.stiffness*volume**2+neck;return {string,plate,bridge,cavity,total:string+plate+bridge+cavity};
}
// Independent explicit RK4 reference, double precision. Used only in tests;
// the interactive time evolution runs in WGSL using implicit midpoint.
export function referenceCoupled(c,substeps=32) {
  const modes=modeProperties(c),n=c.modes,dt=1/(c.sampleRate*substeps);
  let q=Float64Array.from(modes,m=>m.initial),v=new Float64Array(n);
  const displacement=new Float64Array(c.samples),board=new Float64Array(c.samples),cavityPressure=new Float64Array(c.samples),holeFlow=new Float64Array(c.samples);
  const pressure=a=>-c.airCavity.stiffness*modes.reduce((s,m,i)=>s+m.h*a[i],0);
  const drive=excitationDrive(c,modes);
  const acceleration=(a,b,t)=>{const s=excitationProfile(c,t);
    const jump=modes.reduce((s,m,i)=>s+m.g*a[i],0),side=modes.reduce((s,m,i)=>s+m.r*a[i],0),p=pressure(a);
    const out=Float64Array.from(modes,(m,i)=>-m.omega2*a[i]-2*m.gamma*b[i]-c.bridgeStiffness*(m.g*jump+m.r*side)+m.h*p+s*drive[i]);
    const {vectors,stiffness}=modes.couplings;for(let k=3;k<vectors.length;k++){let j=0;for(let i=0;i<n;i++)j+=vectors[k][i]*a[i];for(let i=0;i<n;i++)out[i]-=stiffness[k]*j*vectors[k][i];}
    return out;
  };
  const add=(a,b,s)=>Float64Array.from(a,(x,i)=>x+b[i]*s);
  for(let sample=0;sample<c.samples;sample++){
    displacement[sample]=modes.reduce((s,m,i)=>s+m.pickup*q[i],0);board[sample]=-modes.slice(c.boardOffset).reduce((s,m,i)=>s+m.g*q[i+c.boardOffset],0);
    cavityPressure[sample]=pressure(q);if(c.airCavity.open)holeFlow[sample]=v[n-1]*modes[n-1].h;
    for(let k=0;k<substeps;k++){
      const t=(sample*substeps+k)*dt;
      const a1=acceleration(q,v,t),q2=add(q,v,dt/2),v2=add(v,a1,dt/2),a2=acceleration(q2,v2,t+dt/2),q3=add(q,v2,dt/2),v3=add(v,a2,dt/2),a3=acceleration(q3,v3,t+dt/2),q4=add(q,v3,dt),v4=add(v,a3,dt),a4=acceleration(q4,v4,t+dt);
      q=Float64Array.from(q,(x,i)=>x+dt/6*(v[i]+2*v2[i]+2*v3[i]+v4[i]));v=Float64Array.from(v,(x,i)=>x+dt/6*(a1[i]+2*a2[i]+2*a3[i]+a4[i]));
    }
  }
  return {displacement,board,cavityPressure,holeFlow};
}
export function coupledAnalysis(result) {
  const {energy,plateEnergy,dissipated,bridgeEnergy,cfg}=result;
  const initial=energy[0];if(initial===0)return {initialEnergy:0,relativeBalanceError:0,peakPlateFraction:0,peakBridgeFraction:0,dissipatedFraction:0,simulatedDuration:cfg.samples/cfg.sampleRate};let drift=0,maxPlate=0,maxBridge=0;
  for(let i=0;i<energy.length;i++){drift=Math.max(drift,Math.abs(energy[i]+dissipated[i]-initial)/initial);maxPlate=Math.max(maxPlate,plateEnergy[i]);maxBridge=Math.max(maxBridge,bridgeEnergy[i]);}
  return {initialEnergy:initial,relativeBalanceError:drift,peakPlateFraction:maxPlate/initial,peakBridgeFraction:maxBridge/initial,dissipatedFraction:dissipated.at(-1)/initial,simulatedDuration:cfg.samples/cfg.sampleRate};
}

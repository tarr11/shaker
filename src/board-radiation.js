// Retarded Rayleigh integral for a planar plate in a rigid baffle.
// The board and aperture drive the exterior air without exterior feedback.
import {AIR_DENSITY,SOUND_SPEED,HOLE_RADIUS,CAVITY_DEPTH,holePosition} from './cavity-model.js';
import {boardShapes} from './plate-modes.js';
import {BOARD_REST_Y,bodyCenterX} from './bridge-view.js';
export {AIR_DENSITY,SOUND_SPEED};
export const MIC_PLAYBACK_FULL_SCALE_PA=8;
export const VISUAL_ACCELERATION_SECONDS=1;
export const HOLE_MIC_DISTANCE=.05;
export const MIC_DISTANCES=[HOLE_MIC_DISTANCE,.25,.5];

export function microphonePosition(cfg,distance){
  const [x,z]=distance===HOLE_MIC_DISTANCE?holePosition(cfg):[0,0];
  return [x,distance,z];
}
export function microphoneLabel(distance){
  return distance===HOLE_MIC_DISTANCE?'5 cm above hole':`${distance.toFixed(2)} m above board`;
}

export function radiator(c, distance, cells=25){
  const [micX,micY,micZ]=microphonePosition(c,distance);
  const count=c.plateCount??c.plateModes**2;
  const rows=Array.from({length:count},()=>new Map());
  const preArrival=rows.map(()=>new Map());
  const area=c.plateLength*c.plateWidth/cells**2;
  let firstDelay=Infinity;
  for(let x=0;x<cells;x++)for(let z=0;z<cells;z++){
    const u=(x+.5)/cells,v=(z+.5)/cells;
    const r=Math.hypot((u-.5)*c.plateLength-micX,(v-.5)*c.plateWidth-micZ,micY);
    const delay=r*c.sampleRate/SOUND_SPEED;
    firstDelay=Math.min(firstDelay,delay);
    const whole=Math.floor(delay),fraction=delay-whole;
    const scale=AIR_DENSITY*area/(2*Math.PI*r),shape=boardShapes(c,u,v);
    for(let index=0;index<count;index++){
      if(shape[index]===0)continue;
      const row=rows[index];
      const weight=scale*shape[index];
      const earlyWeight=weight*(1-fraction);
      row.set(whole,(row.get(whole)||0)+earlyWeight);
      // For a fractional travel time, linear interpolation must not borrow
      // the first emitted sample at a receiver time before this patch arrives.
      if(fraction>0){
        const early=preArrival[index];
        early.set(whole,(early.get(whole)||0)+earlyWeight);
      }
      row.set(whole+1,(row.get(whole+1)||0)+weight*fraction);
    }
  }
  return {rows,preArrival,firstDelay};
}

// Midpoint quadrature in disk area. A small central cell captures the
// earliest arrival, with finer radial and angular sampling for the near mic.
function aperture(cfg){
  const [x,z]=holePosition(cfg),centerWeight=1/16,rings=4,sectors=12;
  const ringWeight=(1-centerWeight)/rings;
  const disk=[[x,z,centerWeight]];
  for(let ring=0;ring<rings;ring++){
    const radius=HOLE_RADIUS*Math.sqrt(centerWeight+(ring+.5)*ringWeight);
    for(let i=0;i<sectors;i++){
      const angle=(i+ring*.5)*2*Math.PI/sectors;
      disk.push([x+radius*Math.cos(angle),z+radius*Math.sin(angle),ringWeight/sectors]);
    }
  }
  return disk;
}
function apertureReceiver(cfg,[x,y,z],disk){
  return disk.map(([px,pz,areaShare])=>{
    const r=Math.hypot(x-px,y,z-pz);
    return [r*cfg.sampleRate/SOUND_SPEED,AIR_DENSITY*areaShare/(2*Math.PI*r)];
  });
}
function aperturePressure(acceleration,sample,receiver){
  let pressure=0;
  for(const [delay,weight] of receiver){
    const at=sample-delay;
    if(at<0)continue;
    const i=Math.floor(at),fraction=at-i;
    pressure+=weight*(acceleration[i]*(1-fraction)+(acceleration[i+1]??0)*fraction);
  }
  return pressure;
}

export function recordBoardPressure(result,distance,cells=25){
  const {cfg,plateAcceleration}=result;
  const {rows,preArrival,firstDelay}=radiator(cfg,distance,cells);
  const sum=new Float64Array(cfg.samples),M=rows.length,available=Math.floor(plateAcceleration.length/M);
  const first=Math.ceil(firstDelay);
  // Dense weight vector per integer delay, so each term is a contiguous dot
  // product over modes. Pre-arrival corrections apply only at sample = first.
  let lo=Infinity,hi=-Infinity;for(const row of rows)for(const d of row.keys()){lo=Math.min(lo,d);hi=Math.max(hi,d);}
  const taps=hi-lo+1,W=new Float64Array(taps*M),E=new Float64Array(taps*M);
  rows.forEach((row,m)=>{for(const [d,w] of row){W[(d-lo)*M+m]=w;E[(d-lo)*M+m]=preArrival[m].get(d)||0;}});
  for(let i=first;i<sum.length;i++){
    let p=0;
    for(let k=0;k<taps;k++){
      const d=lo+k,emit=i-d;if(emit<0)break;if(emit>=available)continue;
      const wo=k*M,ao=emit*M;let s=0;
      if(i===first&&d===first){for(let m=0;m<M;m++)s+=(W[wo+m]-E[wo+m])*plateAcceleration[ao+m];}
      else for(let m=0;m<M;m++)s+=W[wo+m]*plateAcceleration[ao+m];
      p+=s;
    }
    sum[i]=p;
  }
  const position=microphonePosition(cfg,distance);
  const [x,y,z]=position;
  let shortest=Math.hypot(y,Math.max(0,Math.abs(x)-cfg.plateLength/2),Math.max(0,Math.abs(z)-cfg.plateWidth/2));
  let sampledDelay=firstDelay;
  if(cfg.airCavity?.open&&result.holeAcceleration){
    const receiver=apertureReceiver(cfg,position,aperture(cfg));
    const [hx,hz]=holePosition(cfg);
    shortest=Math.min(shortest,Math.hypot(y,Math.max(0,Math.hypot(x-hx,z-hz)-HOLE_RADIUS)));
    sampledDelay=Math.min(firstDelay,...receiver.map(([delay])=>delay));
    for(let i=0;i<sum.length;i++)sum[i]+=aperturePressure(result.holeAcceleration,i,receiver);
  }
  addBackAndBaffleStep(result,position,sum);
  const pressure=Float32Array.from(sum);
  const firstSample=pressure.findIndex(p=>p!==0);
  let peak=0;
  for(const p of pressure)peak=Math.max(peak,Math.abs(p));
  return {distance,pressure,sampleRate:cfg.sampleRate,peak,firstSample,
    firstArrival:sampledDelay/cfg.sampleRate,predictedArrival:shortest/SOUND_SPEED};
}

export function microphonePoint(cfg,distance){
  const [x,y,z]=microphonePosition(cfg,distance),scale=3/cfg.length;
  return [bodyCenterX(cfg)+x*scale,BOARD_REST_Y+y*scale,z*scale];
}

export const AIR_INSPECTION_SECONDS=.008;

// Each display frame evaluates the same retarded integral as the microphone.
export function createPressureVolume({cfg,plateAcceleration,holeAcceleration},cells=25,customPoints){
  const columns=23,rows=13,layers=15,patches=cells*cells;
  const modes=cfg.plateCount??cfg.plateModes**2;
  const inspectionLastSample=Math.min(cfg.samples-1,Math.round(AIR_INSPECTION_SECONDS*cfg.sampleRate));
  const sources=new Array(patches);
  const shapes=new Float64Array(patches*modes);
  const area=cfg.plateLength*cfg.plateWidth/patches;
  const gain=AIR_DENSITY*area/(2*Math.PI);
  for(let patch=0;patch<patches;patch++){
    const u=(patch%cells+.5)/cells,v=(Math.floor(patch/cells)+.5)/cells;
    sources[patch]=[(u-.5)*cfg.plateLength,(v-.5)*cfg.plateWidth];
    shapes.set(boardShapes(cfg,u,v),patch*modes);
  }
  const points=customPoints?customPoints.slice():[];
  if(!customPoints){
  let seed=17;
  const jitter=spacing=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed/2**32-.5)*spacing*.68;
  };
  const dx=1.1/(columns-1),dy=.05,dz=.9/(layers-1);
  for(let layer=0;layer<layers;layer++){
    const z=(layer/(layers-1)-.5)*.9;
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      const x=(col/(columns-1)-.5)*1.1,y=dy*(row+1);
      // Stagger actual sample locations to avoid perspective-aligned rows.
      // Keep the center line and boundary depths available as exact probes.
      if(x===0&&(z===0||Math.abs(z)===.45))points.push([x,y,z]);
      else points.push([x+jitter(dx),y+jitter(dy),z+jitter(dz)]);
    }
  }
  if(cfg.airCavity?.volume)points.push(microphonePosition(cfg,HOLE_MIC_DISTANCE));
  }
  const disk=cfg.airCavity?.open&&holeAcceleration?aperture(cfg):null;
  const openings=disk?points.map(point=>apertureReceiver(cfg,point,disk)):null;
  const delays=new Float32Array(points.length*patches);
  const weights=new Float32Array(delays.length);
  const samplesPerMeter=cfg.sampleRate/SOUND_SPEED;
  let maxDelay=0;
  for(const [i,[x,y,z]] of points.entries()){
    for(const [patch,[sx,sz]] of sources.entries()){
      const index=i*patches+patch;
      const distance=Math.hypot(x-sx,y,z-sz);
      delays[index]=distance*samplesPerMeter;
      maxDelay=Math.max(maxDelay,delays[index]);
      weights[index]=gain/distance;
    }
  }

  // Only reconstruct emissions that can arrive in the volume at this time.
  // Two windows let sequential frames reuse their overlapping source history.
  const stride=Math.ceil(maxDelay)+2;
  let acceleration=new Float32Array(patches*stride);
  let nextAcceleration=new Float32Array(acceleration.length);
  let first=0,last=-1;
  function prepareAcceleration(sample){
    const start=Math.max(0,sample-stride+1);
    if(first<=start&&last>=sample)return;
    const lo=Math.max(start,first),hi=Math.min(sample,last);
    for(let patch=0;patch<patches;patch++){
      const base=patch*stride,shape=patch*modes;
      if(hi>=lo){
        nextAcceleration.set(acceleration.subarray(base+lo-first,base+hi-first+1),base+lo-start);
      }
      for(let i=start;i<=sample;i++){
        if(i>=lo&&i<=hi)continue;
        const offset=i*modes;
        let value=0;
        for(let m=0;m<modes;m++)value+=shapes[shape+m]*plateAcceleration[offset+m];
        nextAcceleration[base+i-start]=value;
      }
    }
    [acceleration,nextAcceleration]=[nextAcceleration,acceleration];
    first=start;last=sample;
  }
  function pressureAtPoint(sample,index){
    let sum=0;
    const offset=index*patches;
    for(let patch=0;patch<patches;patch++){
      const i=offset+patch,emit=sample-delays[i];
      if(emit<0)continue;
      const whole=Math.floor(emit),fraction=emit-whole,j=patch*stride+whole-first;
      sum+=(acceleration[j]*(1-fraction)+acceleration[j+1]*fraction)*weights[i];
    }
    return sum;
  }
  let cachedSample=-1;
  const pressure=new Float32Array(points.length);
  return {points,inspectionLastSample,sampleRate:cfg.sampleRate,
    frame(requestedSample){
      // Top acceleration is kept only for the opening second; later frames show still air.
      const available=Math.floor(plateAcceleration.length/modes);
      if(requestedSample>=available){pressure.fill(0);cachedSample=-1;return pressure;}
      const sample=Math.max(0,Math.min(cfg.samples-1,requestedSample));
      if(sample!==cachedSample){
        prepareAcceleration(sample);
        for(let i=0;i<points.length;i++)pressure[i]=pressureAtPoint(sample,i)+(openings?aperturePressure(holeAcceleration,sample,openings[i]):0);
        cachedSample=sample;
      }
      return pressure;
    },
  };
}

const volumes=new WeakMap();
export function pressureVolumeFor(result){
  if(!result?.plateAcceleration)return;
  if(!volumes.has(result))volumes.set(result,createPressureVolume(result));
  return volumes.get(result);
}

// Vertical slice through the body centreline (z = 0), which contains the
// bridge, the sound hole and every mic position, plus vertical paths from the
// top straight up to each mic. Same retarded integral as the microphone.
export const SLICE={x0:-.6,x1:.6,y0:.01,y1:1.0,columns:49,rows:41};
export const PATH_STEP=.005;
export function pressureSliceFor(result){
  if(!result?.plateAcceleration)return;
  if(slices.has(result))return slices.get(result);
  const {cfg}=result,points=[];
  for(let row=0;row<SLICE.rows;row++)for(let col=0;col<SLICE.columns;col++)
    points.push([SLICE.x0+(SLICE.x1-SLICE.x0)*col/(SLICE.columns-1),SLICE.y0+(SLICE.y1-SLICE.y0)*row/(SLICE.rows-1),0]);
  const paths=new Map();
  for(const distance of MIC_DISTANCES){
    const [x,y,z]=microphonePosition(cfg,distance),start=points.length,count=Math.round(y/PATH_STEP);
    for(let i=1;i<=count;i++)points.push([x,i*PATH_STEP,z]);
    paths.set(distance,{start,count,x,z});
  }
  const field=createPressureVolume(result,25,points);
  const slice={field,paths,sliceCount:SLICE.rows*SLICE.columns};
  slices.set(result,slice);return slice;
}
const slices=new WeakMap();

// Baffle step (as in loudspeaker design). Above f ≈ 115/W Hz (W = body width
// in m, ≈320 Hz here) the body is a baffle: the front sees the full Rayleigh
// pressure of the top and hole and none of the back. Well below it the body
// is compact: the front sources radiate into the whole space (half the
// baffled pressure) and the back's volume acceleration Q̈ reaches the mic as
// a monopole ρQ̈/(4πr) around the rim. A first-order low-pass L blends them:
//   p = p_front − L(p_front)/2 + L(p_back).
// The rim path is approximate (across half the back, up the side, then
// straight to the mic); edge diffraction details are not modelled.
export function baffleStepHz(cfg){return 115/cfg.plateWidth;}
export function addBackAndBaffleStep(result,[,y,z],sum){
  const {cfg,backVolumeAcceleration:back}=result;if(!back||!cfg.backCount)return;
  const W=cfg.plateWidth/2,depth=CAVITY_DEPTH,path=W+depth+Math.hypot(y,Math.max(0,W-Math.abs(z)));
  const delay=path*cfg.sampleRate/SOUND_SPEED,gain=AIR_DENSITY/(4*Math.PI*path),alpha=1-Math.exp(-2*Math.PI*baffleStepHz(cfg)/cfg.sampleRate);
  let lowFront=0,lowBack=0;
  for(let i=0;i<sum.length;i++){
    const at=i-delay,j=Math.floor(at),f=at-j;
    const pb=at<0?0:gain*((back[j]??0)*(1-f)+(back[j+1]??0)*f);
    lowFront+=alpha*(sum[i]-lowFront);lowBack+=alpha*(pb-lowBack);
    sum[i]+=lowBack-lowFront/2;
  }
}

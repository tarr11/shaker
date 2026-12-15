// The sound of one object being struck.
//
// A collision is a short contact pulse shared by the two bodies, played into
// the struck object's own ring:
//
//  1. Contact: the striker and the object's surface press into each other
//     (Hertz: force ∝ compression^1.5, with Hunt–Crossley loss). How long that
//     lasts depends on both materials, the striker's mass and roundness, and
//     the speed. The surface also gives way by vibrating, so the object's
//     modes are part of the contact, not driven by a pre-made pulse.
//  2. Ring: every mode keeps vibrating at its own frequency and dies away at
//     the rate set by the material's loss factor.
//  3. Radiation: each facet of the surface is a small source; their
//     contributions are summed at the listener with the right delays (no
//     shadowing by the object itself). The sudden change in velocity of each
//     body as a whole also radiates a short click ("acceleration noise").
import {shellModes,facetFrame} from './shell-fem.js';
import {symmetricEigen} from './plate-modes.js';
import {MATERIALS} from './props.js';

export const AIR={density:1.2,speed:343};

// Solve an object's modes once. prop: {mesh | mesh(), material, maxHz, count, thickness scale…}.
export function buildObject(prop,o={}){
  const mesh=typeof prop.mesh==='function'?prop.mesh():prop.mesh,material={...(MATERIALS[prop.material]??prop.material),...o.material};
  const scale=o.scale??1;
  const m=scale===1?mesh:{nodes:mesh.nodes.map(v=>v*scale),quads:mesh.quads,thickness:typeof mesh.thickness==='number'?mesh.thickness*scale:mesh.thickness.map(v=>v*scale)};
  const sol=shellModes(m,material,{count:o.count??prop.count??300,maxHz:(o.maxHz??prop.maxHz??12000),seed:o.seed??1,irregularity:o.irregularity});
  const nn=m.nodes.length/3,centre=[0,0,0];let mass=0;
  for(let i=0;i<nn;i++){mass+=sol.nodeMass[i];for(let k=0;k<3;k++)centre[k]+=sol.nodeMass[i]*m.nodes[3*i+k];}
  for(let k=0;k<3;k++)centre[k]/=mass;
  return assemble({mesh:m,material,modes:sol.modes,frames:sol.frames,centre,mass},{sealed:prop.sealed,air:o.air});
}

// Finish an object whose modes are known: surface normals, size, trapped air, and how each mode radiates.
// obj: {mesh, material, modes:[{hz, shape}], centre, mass, frames?}.
export function assemble(obj,o={}){
  const m=obj.mesh,nn=m.nodes.length/3,ne=m.quads.length/4,normals=new Float64Array(3*nn),centre=obj.centre,air=o.air??AIR;let volume=0,area=0;
  obj.frames??=Array.from({length:ne},(_,e)=>facetFrame([0,1,2,3].map(a=>{const i=m.quads[4*e+a];return [m.nodes[3*i],m.nodes[3*i+1],m.nodes[3*i+2]];})));
  obj.frames.forEach((f,e)=>{area+=f.area;volume+=f.area*((f.centre[0]-centre[0])*f.normal[0]+(f.centre[1]-centre[1])*f.normal[1]+(f.centre[2]-centre[2])*f.normal[2])/3;
    for(let a=0;a<4;a++){const i=m.quads[4*e+a];for(let k=0;k<3;k++)normals[3*i+k]+=f.area*f.normal[k];}});
  for(let i=0;i<nn;i++){const l=Math.hypot(normals[3*i],normals[3*i+1],normals[3*i+2])||1;for(let k=0;k<3;k++)normals[3*i+k]/=l;}
  Object.assign(obj,{normals,area,volume:Math.abs(volume),radius:Math.cbrt(3*Math.abs(volume)/(4*Math.PI))});
  // A sealed object traps air, which acts as a spring against any mode that changes the enclosed volume
  // (stiffness ρc²/V per unit volume change squared). It matters for light walls: a taped cardboard box.
  if(o.sealed&&obj.modes.length){
    const N=obj.modes.length,b=new Float64Array(N),dry=obj.modes;facetMotion(obj);
    obj.modes.forEach((mode,n)=>{let v=0;obj.frames.forEach((f,e)=>v+=f.area*mode.un[e]);b[n]=v;});
    const kAir=air.density*air.speed**2/obj.volume,K=new Float64Array(N*N);
    for(let i=0;i<N;i++){K[i*N+i]=(2*Math.PI*obj.modes[i].hz)**2;for(let j=0;j<N;j++)K[i*N+j]+=kAir*b[i]*b[j];}
    obj.modes=symmetricEigen(K,N).map(({value,vector})=>{const shape=new Float64Array(3*nn);for(let j=0;j<N;j++){const c=vector[j],sj=dry[j].shape;if(Math.abs(c)>1e-9)for(let i=0;i<3*nn;i++)shape[i]+=c*sj[i];}return {hz:Math.sqrt(value)/(2*Math.PI),shape};});
  }
  facetMotion(obj);
  // Radiation damping: the energy each mode loses as sound, from the power through a far sphere.
  // It is the main loss for light, large walls.
  const dirs=20,far=10,sum=new Float64Array(obj.modes.length);
  for(let i=0;i<dirs;i++){const z=1-2*(i+.5)/dirs,rr=Math.sqrt(1-z*z),a=i*2.399963,{re,im}=radiation(obj,[centre[0]+far*rr*Math.cos(a),centre[1]+far*rr*Math.sin(a),centre[2]+far*z],air);
    for(let n=0;n<sum.length;n++)sum[n]+=(re[n]*re[n]+im[n]*im[n])/dirs;}
  obj.modes.forEach((mode,n)=>{const w=2*Math.PI*mode.hz;mode.radiationDecay=2*Math.PI*far*far*w*w*sum[n]/(air.density*air.speed);});
  return obj;
}

// The same object in another material or at another size, without solving again. For a uniform change every
// mode keeps its shape: frequencies move with √(young/density)/size and amplitudes with 1/√mass. (Poisson's
// ratio also differs a little between materials, which shifts some modes by a few percent; that is ignored.)
// Modes that land above `maxHz` are dropped. Not for sealed objects: the trapped air does not scale this way.
export function retune(base,{material=base.material,scale=1,maxHz=20000,air}={}){
  const m0=base.material,f=Math.sqrt(material.young/material.density/(m0.young/m0.density))/scale,g=Math.sqrt(m0.density/material.density)/scale**1.5;
  const modes=[];for(const mode of base.modes){const hz=mode.hz*f;if(hz>maxHz)continue;const shape=new Float32Array(mode.shape.length);for(let i=0;i<shape.length;i++)shape[i]=mode.shape[i]*g;modes.push({hz,shape});}
  return assemble({mesh:{nodes:Float64Array.from(base.mesh.nodes,v=>v*scale),quads:base.mesh.quads},material,modes,centre:base.centre.map(v=>v*scale),mass:base.mass*material.density/m0.density*scale**3},{air});
}
// Outward motion of each facet's centre in each mode.
function facetMotion(obj){const q=obj.mesh.quads;for(const mode of obj.modes){const s=mode.shape,un=new Float64Array(obj.frames.length);
  obj.frames.forEach((f,e)=>{let v=0;for(let c=0;c<4;c++){const i=q[4*e+c];v+=s[3*i]*f.normal[0]+s[3*i+1]*f.normal[1]+s[3*i+2]*f.normal[2];}un[e]=v/4;});mode.un=un;}}

export function nearestNode(obj,p){let best=0,bd=Infinity;const n=obj.mesh.nodes;for(let i=0;i<n.length/3;i++){const d=(n[3*i]-p[0])**2+(n[3*i+1]-p[1])**2+(n[3*i+2]-p[2])**2;if(d<bd){bd=d;best=i;}}return best;}

// Pressure at the listener per unit modal acceleration, for every mode (real and imaginary parts).
export function radiation(obj,listener,air=AIR){
  const q=obj.mesh.quads,re=new Float64Array(obj.modes.length),im=new Float64Array(obj.modes.length);
  const geo=obj.frames.map(f=>{const r=Math.hypot(listener[0]-f.centre[0],listener[1]-f.centre[1],listener[2]-f.centre[2]);return {r,g:air.density*f.area/(4*Math.PI*r)};});
  obj.modes.forEach((mode,n)=>{const k=2*Math.PI*mode.hz/air.speed,un=mode.un;let a=0,b=0;
    for(let e=0;e<geo.length;e++){const g=geo[e],v=g.g*un[e];a+=v*Math.cos(k*g.r);b-=v*Math.sin(k*g.r);}
    re[n]=a;im[n]=b;});
  return {re,im};
}

// Strike the object. o: {node | point, striker:{material, radius (m), mass (kg; Infinity = a floor or wall)},
// speed (m/s), listener [x,y,z] (m), seconds, direction (defaults to straight into the surface)}.
// Returns {audio (Pa at the listener, 48 kHz), force, contactMs, peakForce}.
export function strike(obj,o){
  const rate=48000,sub=o.substeps??16,dt=1/(rate*sub),node=o.node??nearestNode(obj,o.point),air=o.air??AIR;
  const d=o.direction??[-obj.normals[3*node],-obj.normals[3*node+1],-obj.normals[3*node+2]];
  const sm={...(MATERIALS[o.striker.material]??o.striker.material)},om=obj.material;
  const Estar=1/((1-om.poisson**2)/om.contactYoung+(1-sm.poisson**2)/sm.contactYoung),Kh=4/3*Estar*Math.sqrt(o.striker.radius);
  const ms=o.striker.mass,meff=Number.isFinite(ms)?ms*obj.mass/(ms+obj.mass):obj.mass,v0=o.speed,rest=Math.min(om.restitution,sm.restitution),hc=1.5*(1-rest)/v0;
  const N=obj.modes.length,w=new Float64Array(N),al=new Float64Array(N),phi=new Float64Array(N),q=new Float64Array(N),qd=new Float64Array(N);
  obj.modes.forEach((m,n)=>{w[n]=2*Math.PI*m.hz;al[n]=om.loss*w[n]/2+(m.radiationDecay??0);phi[n]=m.shape[3*node]*d[0]+m.shape[3*node+1]*d[1]+m.shape[3*node+2]*d[2];});
  const listener=o.listener??[obj.centre[0]+.6,obj.centre[1]+.5,obj.centre[2]+.62],{re,im}=radiation(obj,listener,air);
  const total=Math.round((o.seconds??1.5)*rate),audio=new Float32Array(total),force=new Float32Array(total);
  // Contact, at 16× the audio rate.
  let s=0,sd=v0,t=0,j=0,acc=0,facc=0,peak=0,contactSteps=0,apart=0;const maxSteps=Math.round((o.maxContact??.04)/dt);
  const w2=w.map(x=>x*x);
  for(let step=0;step<maxSteps&&j<total;step++){
    let u=0,ud=0;for(let n=0;n<N;n++){u+=phi[n]*q[n];ud+=phi[n]*qd[n];}
    const del=s-u;let F=0;if(del>0){F=Kh*del*Math.sqrt(del)*(1+hc*(sd-ud));if(F<0)F=0;contactSteps++;apart=0;}else apart++;
    if(F>peak)peak=F;
    sd-=dt*F/meff;s+=dt*sd;
    let p=0;for(let n=0;n<N;n++){const a=-w2[n]*q[n]-2*al[n]*qd[n]+phi[n]*F;qd[n]+=dt*a;q[n]+=dt*qd[n];p+=re[n]*a-im[n]*w[n]*qd[n];}
    acc+=p;facc+=F;
    if((step+1)%sub===0){audio[j]=acc/sub;force[j]=facc/sub;j++;acc=0;facc=0;
      if(sd<0&&apart>sub*rate*.003)break;}       // moving apart and out of touch for 3 ms
  }
  // Free ringing, exactly, at the audio rate.
  const T=1/rate;
  for(let n=0;n<N;n++){
    if(Math.abs(re[n])+Math.abs(im[n])===0)continue;
    const wd=Math.sqrt(Math.max(1e-9,w2[n]-al[n]*al[n])),e=Math.exp(-al[n]*T),c=Math.cos(wd*T),sn=Math.sin(wd*T);
    // [q, qd] → next sample for a free damped oscillator.
    const a11=e*(c+al[n]/wd*sn),a12=e*sn/wd,a21=-e*w2[n]/wd*sn,a22=e*(c-al[n]/wd*sn);
    let x=q[n],xd=qd[n];const lim=Math.min(total,j+Math.ceil(13.8/al[n]*rate));   // until −120 dB
    for(let i=j;i<lim;i++){audio[i]+=re[n]*(-w2[n]*x-2*al[n]*xd)-im[n]*w[n]*xd;const nx=a11*x+a12*xd;xd=a21*x+a22*xd;x=nx;}
  }
  // Acceleration noise: each body as a whole changes velocity in a fraction of a millisecond. A compact
  // sphere of radius R with acceleration a radiates p = ρR³cosθ/(2rc)·da/dt; above c/(2πR) the body is
  // no longer compact, so the pulse is rolled off there.
  const L=[listener[0]-obj.centre[0],listener[1]-obj.centre[1],listener[2]-obj.centre[2]],r=Math.hypot(...L),cosT=(L[0]*d[0]+L[1]*d[1]+L[2]*d[2])/r;
  const click=(R,m,sign)=>{if(!Number.isFinite(m))return;const g=sign*air.density*R**3*cosT/(2*r*air.speed*m),k=1-Math.exp(-2*Math.PI*Math.min(.45*rate,air.speed/(2*Math.PI*R))/rate);let lp=0,prev=0;
    for(let i=0;i<j;i++){const dF=(force[i]-prev)*rate;prev=force[i];lp+=k*(dF-lp);audio[i]+=g*lp;}};
  click(obj.radius,obj.mass,1);click(o.striker.radius,ms,-1);
  return {audio,force,contactMs:contactSteps*dt*1000,peakForce:peak,node};
}

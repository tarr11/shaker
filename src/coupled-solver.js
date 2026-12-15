import {coupledConfig,modeProperties,coupledAnalysis,couplingCore,couplingStiffness} from './coupled-physics.js';
// The WGSL kernel is compiled for 512 modes (256 threads, two modes each).
const GPU_MAX_MODES=512;
const shader=`
// Up to 512 modes on 256 threads (two modes per thread). Sums over modes use
// tree reductions in workgroup memory. Couplings: g vertical bridge, r saddle
// rocking, h cavity volume; implicit midpoint with a rank-3 Woodbury solve.
const M=512u;
const W=256u;
struct Params { modes:u32, strings:u32, first:u32, count:u32, substeps:u32, frameEvery:u32, dt:f32, stiffness:f32, accelerationOffset:u32, cavityK:f32, plates:u32, neck:f32, sideK:f32, i00:f32, i01:f32, i02:f32, i11:f32, i12:f32, i22:f32, g00:f32, g01:f32, g02:f32, g11:f32, g12:f32, g22:f32, pad0:f32, pad1:f32, pad2:f32 }
@group(0) @binding(0) var<storage,read> props:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> state:array<f32>;
@group(0) @binding(2) var<storage,read_write> outputs:array<f32>;
@group(0) @binding(3) var<storage,read_write> frames:array<f32>;
@group(0) @binding(4) var<uniform> p:Params;
var<workgroup> q:array<f32,512>;
var<workgroup> v:array<f32,512>;
var<workgroup> rhs:array<f32,512>;
var<workgroup> red:array<vec4f,256>;
var<workgroup> partial:array<vec4f,16>;
var<workgroup> total:vec4f;
// Two-level sum: 16 threads add 16 values each, then one adds the 16 partials.
// Three barriers instead of eight for a binary tree.
fn reduce(i:u32,value:vec4f){
  red[i]=value;workgroupBarrier();
  if(i<16u){var s=vec4f(0.0);for(var k=0u;k<16u;k++){s+=red[i*16u+k];}partial[i]=s;}
  workgroupBarrier();
  if(i==0u){var s=vec4f(0.0);for(var k=0u;k<16u;k++){s+=partial[k];}total=s;}
  workgroupBarrier();
}
@compute @workgroup_size(256)
fn simulate(@builtin(local_invocation_index) i:u32){
  for(var k=0u;k<2u;k++){let j=i+k*W;if(j<p.modes){q[j]=state[j];v[j]=state[M+j];}}
  var localLoss=0.0;if(i==0u){localLoss=state[2u*M];}
  workgroupBarrier();
  let wg=.5*p.dt*sqrt(p.stiffness);let wr=.5*p.dt*sqrt(p.sideK);let wh=.5*p.dt*sqrt(p.cavityK);
  let last=p.modes-1u;
  for(var sample=0u;sample<p.count;sample++){
    let number=p.first+sample;
    var a1=vec4f(0.0);var a2=vec4f(0.0);
    for(var k=0u;k<2u;k++){
      let j=i+k*W;if(j>=p.modes){continue;}
      let A=props[j];let B=props[M+j];let e=.5*(v[j]*v[j]+A.x*q[j]*q[j]);
      if(j<p.strings){a1.x+=e;}else if(!(p.neck!=0.0&&j==last)){a1.y+=e;if(j<p.strings+p.plates){a2.z-=A.z*q[j];}}
      a1.z+=A.z*q[j];a1.w+=B.z*q[j];a2.x+=B.y*q[j];a2.y+=B.x*q[j];
    }
    a2.w=localLoss;
    reduce(i,a1);let r1=total;
    reduce(i,a2);let r2=total;
    let force=p.stiffness*r1.z;let side=p.sideK*r1.w;let pressure=-p.cavityK*r2.x;
    if(i==0u){
      let bridgeEnergy=.5*p.stiffness*r1.z*r1.z+.5*p.sideK*r1.w*r1.w;
      var cavityEnergy=.5*p.cavityK*r2.x*r2.x;
      if(p.neck!=0.0){cavityEnergy+=.5*v[last]*v[last];}
      let offset=number*12u;
      outputs[offset]=r2.y;outputs[offset+1u]=r2.z;outputs[offset+2u]=force;
      outputs[offset+3u]=r1.x;outputs[offset+4u]=r1.y;outputs[offset+5u]=bridgeEnergy;
      outputs[offset+6u]=r1.x+r1.y+bridgeEnergy+cavityEnergy;outputs[offset+7u]=r2.w;
      outputs[offset+8u]=pressure;outputs[offset+9u]=p.neck*v[last];outputs[offset+10u]=p.neck*p.neck*pressure;outputs[offset+11u]=cavityEnergy;
    }
    for(var k=0u;k<2u;k++){
      let j=i+k*W;if(j>=p.modes){continue;}
      if(number%p.frameEvery==0u){frames[number/p.frameEvery*p.modes+j]=q[j];}
      if(j>=p.strings && j<p.strings+p.plates){
        let A=props[j];let B=props[M+j];
        frames[p.accelerationOffset+number*p.plates+j-p.strings]=-A.x*q[j]-2.0*A.y*v[j]-A.z*force-B.z*side+B.y*pressure;
      }
    }
    workgroupBarrier();
    // Spring stretches c·q and rates c·v, re-summed exactly once per sample and
    // advanced in closed form within it: Σ c·increment = T − G·(w∘y), with
    // G = Σ diag c cᵀ precomputed. This avoids a second sum every substep.
    var rate=vec4f(0.0);
    for(var k=0u;k<2u;k++){let j=i+k*W;if(j>=p.modes){continue;}let A=props[j];let B=props[M+j];rate+=vec4f(A.z*v[j],B.z*v[j],B.y*v[j],0.0);}
    reduce(i,rate);
    var Jq=vec3f(r1.z,r1.w,r2.x);var Jv=total.xyz;
    let w=vec3f(wg,wr,wh);
    for(var step=0u;step<p.substeps;step++){
      let jumps=Jq+.5*p.dt*Jv;
      var t=vec4f(0.0);
      for(var k=0u;k<2u;k++){
        let j=i+k*W;if(j>=p.modes){continue;}
        let A=props[j];let B=props[M+j];
        let value=(-p.dt*A.y*v[j]-.5*p.dt*(A.x*(q[j]+.5*p.dt*v[j])+p.stiffness*A.z*jumps.x+p.sideK*B.z*jumps.y+p.cavityK*B.y*jumps.z))*A.w;
        rhs[j]=value;t+=vec4f(A.z*value,B.z*value,B.y*value,0.0);
      }
      reduce(i,t);
      let T=total.xyz;
      let scaled=w*T;
      let c=vec3f(dot(vec3f(p.i00,p.i01,p.i02),scaled),dot(vec3f(p.i01,p.i11,p.i12),scaled),dot(vec3f(p.i02,p.i12,p.i22),scaled));
      let wc=w*c;
      let spent=T-vec3f(dot(vec3f(p.g00,p.g01,p.g02),wc),dot(vec3f(p.g01,p.g11,p.g12),wc),dot(vec3f(p.g02,p.g12,p.g22),wc));
      for(var k=0u;k<2u;k++){
        let j=i+k*W;if(j>=p.modes){continue;}
        let A=props[j];let B=props[M+j];
        let increment=rhs[j]-A.w*(wc.x*A.z+wc.y*B.z+wc.z*B.y);
        let midpoint=v[j]+increment;q[j]+=p.dt*midpoint;v[j]+=2.0*increment;
        localLoss+=p.dt*2.0*A.y*midpoint*midpoint;
      }
      Jq+=p.dt*(Jv+spent);Jv+=2.0*spent;
    }
    workgroupBarrier();
  }
  for(var k=0u;k<2u;k++){let j=i+k*W;if(j<p.modes){state[j]=q[j];state[M+j]=v[j];}}
  var a=vec4f(0.0);a.x=localLoss;reduce(i,a);
  if(i==0u){state[2u*M]=total.x;}
}`;
export async function runCoupled(device,options={},onProgress=()=>{}) {
  // The WGSL kernel releases the string instantly and has no internal air standing waves; both run on the CPU engine.
  const cfg=coupledConfig({...options,release:0,airModes:false,sympathetic:false}),modes=modeProperties(cfg),resources=[],start=performance.now();
  if(cfg.duration>2)throw new Error('The GPU engine is limited to 2 s; use the CPU engine for longer notes.');
  if(cfg.modes>GPU_MAX_MODES)throw new Error(`The GPU engine supports ${GPU_MAX_MODES} modes.`);
  const buffer=(size,usage)=>{const b=device.createBuffer({size,usage});resources.push(b);return b;};
  device.pushErrorScope('validation');let scopeOpen=true;
  try{
    const module=device.createShaderModule({code:shader}),info=await module.getCompilationInfo();const errors=info.messages.filter(m=>m.type==='error');if(errors.length)throw new Error(errors.map(m=>m.message).join('\n'));
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'simulate'}});
    const M=GPU_MAX_MODES,props=buffer(2*M*16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),properties=new Float32Array(2*M*4);
    const diagonal=modes.map(m=>1/(1+cfg.dt*m.gamma+.25*cfg.dt**2*m.omega2));
    const alpha=.25*cfg.dt**2;
    const core=couplingCore(modes,diagonal,couplingStiffness(cfg).map(k=>alpha*k));
    const keys=['g','r','h'],G=keys.map(a=>keys.map(b=>modes.reduce((s,m,i)=>s+diagonal[i]*m[a]*m[b],0)));
    modes.forEach((m,i)=>{
      properties.set([m.omega2,m.gamma,m.g,diagonal[i]],4*i);
      properties.set([m.pickup,m.h,m.r,0],4*(M+i));
    });
    device.queue.writeBuffer(props,0,properties);
    // State: q[0..M), v[M..2M), accumulated loss at 2M.
    const state=buffer((2*M+1)*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),initial=new Float32Array(2*M+1);modes.forEach((m,i)=>initial[i]=m.initial);device.queue.writeBuffer(state,0,initial);
    const frameEvery=4,frameCount=Math.ceil(cfg.samples/frameEvery),frameBytes=frameCount*cfg.modes*4,audioBytes=cfg.samples*12*4,accelerationBytes=cfg.samples*cfg.plateCount*4;
    const outputs=buffer(audioBytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),frames=buffer(frameBytes+accelerationBytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),params=buffer(112,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),readback=buffer(audioBytes+frameBytes+accelerationBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[props,state,outputs,frames,params].map((b,binding)=>({binding,resource:{buffer:b}}))});
    for(let first=0;first<cfg.samples;first+=128){
      const data=new ArrayBuffer(112),v=new DataView(data);[cfg.modes,cfg.boardOffset,first,Math.min(128,cfg.samples-first),cfg.substeps,frameEvery].forEach((x,i)=>v.setUint32(i*4,x,true));v.setFloat32(24,cfg.dt,true);v.setFloat32(28,cfg.bridgeStiffness,true);v.setUint32(32,frameBytes/4,true);
      v.setFloat32(36,cfg.airCavity.stiffness,true);
      v.setUint32(40,cfg.plateCount,true);
      v.setFloat32(44,cfg.airCavity.open?modes.at(-1).h:0,true);
      v.setFloat32(48,cfg.bridgeStiffness,true);
      [core[0][0],core[0][1],core[0][2],core[1][1],core[1][2],core[2][2],G[0][0],G[0][1],G[0][2],G[1][1],G[1][2],G[2][2]].forEach((value,i)=>v.setFloat32(52+4*i,value,true));device.queue.writeBuffer(params,0,data);
      const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();device.queue.submit([encoder.finish()]);
      if(first%1024===0){await device.queue.onSubmittedWorkDone();onProgress(first/cfg.samples);await new Promise(r=>setTimeout(r,0));}
    }
    const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(outputs,0,readback,0,audioBytes);encoder.copyBufferToBuffer(frames,0,readback,audioBytes,frameBytes+accelerationBytes);device.queue.submit([encoder.finish()]);await readback.mapAsync(GPUMapMode.READ);const all=new Float32Array(readback.getMappedRange().slice(0));readback.unmap();
    const error=await device.popErrorScope();scopeOpen=false;if(error)throw new Error(error.message);if(!all.every(Number.isFinite))throw new Error('Coupled model produced non-finite values.');
    const result={cfg,frameEvery,frameCount,frames:all.slice(cfg.samples*12,(audioBytes+frameBytes)/4),plateAcceleration:all.slice((audioBytes+frameBytes)/4),elapsed:performance.now()-start};
    ['displacement','boardDisplacement','bridgeForce','stringEnergy','plateEnergy','bridgeEnergy','energy','dissipated','cavityPressure','holeFlow','holeAcceleration','cavityEnergy'].forEach((name,j)=>result[name]=Float32Array.from({length:cfg.samples},(_,i)=>all[i*12+j]));
    result.analysis=coupledAnalysis(result);onProgress(1);return result;
  }finally{if(scopeOpen)await device.popErrorScope();resources.forEach(b=>b.destroy());}
}

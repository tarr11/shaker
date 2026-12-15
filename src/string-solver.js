import { pinnedEquilibrium } from './string-contact.js';
import { stringConfig, stringAnalysis } from './string-physics.js';
const code = `
struct Params {
  nodes:u32, substeps:u32, first:u32, count:u32,
  lambda2:f32, gammaDt:f32, dx:f32, tension:f32,
  pickup:f32, frameEvery:u32, bendingLambda2:f32, bendingForce:f32, dt:f32
}
@group(0) @binding(0) var<storage,read_write> state:array<f32>;
@group(0) @binding(1) var<storage,read_write> outputs:array<f32>;
@group(0) @binding(2) var<storage,read_write> frames:array<f32>;
@group(0) @binding(3) var<uniform> p:Params;
var<workgroup> increment:array<f32,256>;
var<workgroup> current:array<f32,256>;
fn at(j:i32)->f32{if(j<0){return -current[u32(-j)];}if(j>=i32(p.nodes)){return -current[u32(2*(i32(p.nodes)-1)-j)];}return current[u32(j)];}
fn velocityAt(i:u32)->f32{if(i==0u||i>=p.nodes-1u){return 0.0;}let j=i32(i);let lap=at(j-1)-2.0*at(j)+at(j+1);let bi=at(j-2)-4.0*at(j-1)+6.0*at(j)-4.0*at(j+1)+at(j+2);return (increment[i]+.5*(p.lambda2*lap-p.bendingLambda2*bi))/(p.dt*(1.0+p.gammaDt));}
@compute @workgroup_size(256)
fn simulate(@builtin(local_invocation_index) i:u32) {
  if(i<p.nodes){increment[i]=state[i];current[i]=state[256u+i];}
  workgroupBarrier();
  for(var sample=0u;sample<p.count;sample++) {
    let number=p.first+sample;
    if(i==0u) {
      let position=p.pickup*f32(p.nodes-1u);
      let base=u32(floor(position));let fraction=fract(position);
      outputs[number*3u]=mix(current[base],current[base+1u],fraction);
      // Transverse force on the bridge from the final string segment.
      outputs[number*3u+1u]=p.tension*current[p.nodes-2u]/p.dx+p.bendingForce*(2.0*current[p.nodes-2u]-current[p.nodes-3u]);
      outputs[number*3u+2u]=select(mix(velocityAt(base),velocityAt(base+1u),fraction),0.0,number==0u);
    }
    if(number%p.frameEvery==0u && i<p.nodes) {frames[(number/p.frameEvery)*p.nodes+i]=current[i];}
    workgroupBarrier();
    for(var step=0u;step<p.substeps;step++) {
      var value=0.0;
      if(i>0u && i<p.nodes-1u) {
        let lap=(current[i-1u]-current[i])+(current[i+1u]-current[i]);
        let j=i32(i);let bilap=at(j-2)-4.0*at(j-1)+6.0*at(j)-4.0*at(j+1)+at(j+2);
        value=((1.0-p.gammaDt)*increment[i]+p.lambda2*lap-p.bendingLambda2*bilap)/(1.0+p.gammaDt);
      }
      workgroupBarrier();
      if(i<p.nodes){increment[i]=value;current[i]+=value;}
      workgroupBarrier();
    }
  }
  if(i<p.nodes){state[i]=increment[i];state[256u+i]=current[i];}
}`;
export async function runString(device, options={}, onProgress=()=>{}) {
  const cfg=stringConfig(options),buffers=[];
  const buffer=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const start=performance.now();
  device.pushErrorScope('validation');let scopeOpen=true;
  try {
    const module=device.createShaderModule({code});
    const info=await module.getCompilationInfo();
    const errors=info.messages.filter(x=>x.type==='error');if(errors.length)throw new Error(errors.map(x=>x.message).join('\n'));
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'simulate'}});
    const state=buffer(512*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);
    const initial=new Float32Array(512);
    const held=pinnedEquilibrium(cfg);for(let i=0;i<=cfg.segments;i++)initial[256+i]=held.field[i];
    // Store the previous displacement increment, not two nearly equal positions.
    // Zero initial velocity implies u(0)-u(-dt) = -dt²*c²*Dxx(u(0))/2.
    const at=j=>j<0?-initial[256-j]:j>cfg.segments?-initial[256+2*cfg.segments-j]:initial[256+j];
    for(let i=1;i<cfg.segments;i++)initial[i]=-.5*(cfg.lambda2*(at(i-1)-2*at(i)+at(i+1))-cfg.bendingLambda2*(at(i-2)-4*at(i-1)+6*at(i)-4*at(i+1)+at(i+2)));
    device.queue.writeBuffer(state,0,initial);
    const outputs=buffer(cfg.samples*12,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
    const frameEvery=4,frameCount=Math.ceil(cfg.samples/frameEvery),frameBytes=frameCount*(cfg.segments+1)*4;
    const frames=buffer(frameBytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
    const params=buffer(64,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
    const readback=buffer(cfg.samples*12+frameBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[state,outputs,frames,params].map((b,binding)=>({binding,resource:{buffer:b}}))});
    // Bounded batches avoid a single long-running shader and keep the UI responsive.
    for(let first=0;first<cfg.samples;first+=256) {
      const data=new ArrayBuffer(64),v=new DataView(data);
      [cfg.segments+1,cfg.substeps,first,Math.min(256,cfg.samples-first)].forEach((x,i)=>v.setUint32(i*4,x,true));
      [cfg.lambda2,cfg.damping*cfg.dt,cfg.dx,cfg.tension,cfg.pickup].forEach((x,i)=>v.setFloat32(16+i*4,x,true));v.setUint32(36,frameEvery,true);v.setFloat32(40,cfg.bendingLambda2,true);v.setFloat32(44,cfg.bendingRigidity/cfg.dx**3,true);v.setFloat32(48,cfg.dt,true);
      device.queue.writeBuffer(params,0,data);
      const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();device.queue.submit([encoder.finish()]);
      if(first%2048===0){await device.queue.onSubmittedWorkDone();onProgress(first/cfg.samples);await new Promise(r=>setTimeout(r,0));}
    }
    const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(outputs,0,readback,0,cfg.samples*12);encoder.copyBufferToBuffer(frames,0,readback,cfg.samples*12,frameBytes);device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);const data=new Float32Array(readback.getMappedRange().slice(0));readback.unmap();
    const validation=await device.popErrorScope();scopeOpen=false;if(validation)throw new Error(validation.message);
    if(!data.every(Number.isFinite))throw new Error('String solver produced non-finite values.');
    const displacement=Float32Array.from({length:cfg.samples},(_,i)=>data[i*3]);
    const bridgeForce=Float32Array.from(displacement,(_,i)=>data[i*3+1]);
    const velocity=Float32Array.from(displacement,(_,i)=>data[i*3+2]);
    let initialEnergy=0;for(let i=0;i<cfg.segments;i++)initialEnergy+=.5*cfg.tension/cfg.dx*(held.field[i+1]-held.field[i])**2;for(let i=1;i<cfg.segments;i++)initialEnergy+=.5*cfg.bendingRigidity/cfg.dx**3*(held.field[i-1]-2*held.field[i]+held.field[i+1])**2;
    const result={cfg,displacement,bridgeForce,velocity,initialEnergy,frames:data.slice(cfg.samples*3),frameCount,frameEvery,elapsed:performance.now()-start};
    result.analysis=stringAnalysis(result);onProgress(1);return result;
  } finally {if(scopeOpen)await device.popErrorScope();buffers.forEach(b=>b.destroy());}
}

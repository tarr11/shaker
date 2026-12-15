import { runCoupled } from './coupled-solver.js';
import { runCoupledCpu } from './coupled-cpu.js';
import { recordBoardPressure, MIC_DISTANCES, VISUAL_ACCELERATION_SECONDS } from './board-radiation.js';
import { runString } from './string-solver.js';
import { config, initialField, MICROPHONES, analyze } from './physics.js';
const shader = `
struct Params { n: u32, step: u32, lambda2: f32, dx: f32 }
@group(0) @binding(0) var<storage, read> previous: array<f32>;
@group(0) @binding(1) var<storage, read> current: array<f32>;
@group(0) @binding(2) var<storage, read_write> next: array<f32>;
@group(0) @binding(3) var<storage, read_write> microphones: array<f32>;
@group(0) @binding(4) var<uniform> p: Params;
@group(0) @binding(5) var<storage, read_write> snapshots: array<f32>;
fn index(q: vec3u) -> u32 { return q.x + p.n * (q.y + p.n * q.z); }
@compute @workgroup_size(4,4,4)
fn advance(@builtin(global_invocation_id) q: vec3u) {
  if (any(q >= vec3u(p.n))) { return; }
  let i = index(q);
  // Pressure-release walls. This benchmark ends before wall returns reach mics.
  if (any(q == vec3u(0)) || any(q == vec3u(p.n-1))) { next[i] = 0.0; return; }
  let lap = current[i-1] + current[i+1] + current[i-p.n] + current[i+p.n]
          + current[i-p.n*p.n] + current[i+p.n*p.n] - 6.0*current[i];
  next[i] = 2.0*current[i] - previous[i] + p.lambda2*lap;
}
@compute @workgroup_size(1)
fn record(@builtin(global_invocation_id) q: vec3u) {
  if (q.x >= 2u) { return; }
  let r = select(0.48, 0.96, q.x == 1u);
  let position = vec3f(f32(p.n)*0.5) - vec3f(0.5) + vec3f(r/p.dx, 0, 0);
  let base = vec3u(floor(position)); let f = fract(position);
  var value = 0.0;
  for (var z=0u; z<2u; z++) { for (var y=0u; y<2u; y++) { for (var x=0u; x<2u; x++) {
    let w = select(1.0-f, f, vec3u(x,y,z)==vec3u(1));
    value += current[index(base+vec3u(x,y,z))]*w.x*w.y*w.z;
  } } }
  microphones[p.step*2u+q.x] = value;
}
@compute @workgroup_size(4,4,4)
fn snapshot(@builtin(global_invocation_id) q:vec3u) {
  if(any(q>=vec3u(32u))){return;}
  let stride=p.n/32u;
  let source=q*stride+vec3u(stride/2u);
  snapshots[p.step*32768u+q.x+32u*(q.y+32u*q.z)]=current[index(source)];
}
`;
export async function createSolver() {
  if (!navigator.gpu) throw new Error('WebGPU is unavailable. Open localhost in a browser with WebGPU enabled.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter was found. Check browser hardware acceleration and GPU support.');
  const device = await adapter.requestDevice({requiredLimits:{maxStorageBuffersPerShaderStage:5}});
  let lost;
  device.lost.then(info => { lost = info.message || 'GPU device lost'; });
  device.addEventListener('uncapturederror', event => { lost = event.error.message; });
  const module = device.createShaderModule({ code: shader });
  const compilation = await module.getCompilationInfo();
  const errors = compilation.messages.filter(x => x.type === 'error');
  if (errors.length) throw new Error(errors.map(x => `${x.lineNum}: ${x.message}`).join('\n'));
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
    { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
  ] });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const advance = await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: 'advance' } });
  const capture = await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: 'snapshot' } });
  const record = await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: 'record' } });
  // The coupled model runs on the CPU by default: its tightly sequential substeps
  // keep the GPU waiting on itself. engine:'gpu' selects the WGSL kernel.
  return { runCoupled: async (options={},onProgress)=>{const {engine='cpu',...rest}=options;let result;if(engine==='cpu')result=await runCoupledCpu(rest,onProgress);else{if(lost)throw new Error(lost);result=await runCoupled(device,rest,onProgress);}
    // Mics need the top's full per-sample acceleration; afterwards only the
    // first second is kept, for the pressure-slice animation and storage size.
    result.airMics=MIC_DISTANCES.map(distance=>recordBoardPressure(result,distance));
    result.plateAcceleration=result.plateAcceleration.slice(0,Math.min(result.cfg.samples,VISUAL_ACCELERATION_SECONDS*result.cfg.sampleRate)*result.cfg.plateCount);
    return result;}, runString: (options, onProgress) => { if(lost) throw new Error(lost); return runString(device, options, onProgress); }, adapter: adapter.info?.description || adapter.info?.device || 'WebGPU device', async run(n, onProgress = () => {}) {
    if (lost) throw new Error(lost);
    const start = performance.now(), cfg = config(n), resources = [];
    const buffer = (size, usage) => { const b = device.createBuffer({ size, usage }); resources.push(b); return b; };
    device.pushErrorScope('validation');
    let scopeOpen = true;
    try {
      const fields = Array.from({ length: 3 }, () => buffer(n ** 3 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC));
      device.queue.writeBuffer(fields[0], 0, initialField(cfg, -cfg.dt));
      device.queue.writeBuffer(fields[1], 0, initialField(cfg));
      const audioBytes = (cfg.steps + 1) * 2 * 4;
      const audio = buffer(audioBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const readback = buffer(audioBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const stride = Math.max(256, device.limits.minUniformBufferOffsetAlignment);
      const params = buffer(stride * (cfg.steps + 1), GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const paramData = new ArrayBuffer(stride * (cfg.steps + 1)), view = new DataView(paramData);
      for (let step = 0; step <= cfg.steps; step++) {
        const offset = step * stride;
        view.setUint32(offset, n, true); view.setUint32(offset + 4, step, true);
        view.setFloat32(offset + 8, (cfg.c * cfg.dt / cfg.dx) ** 2, true); view.setFloat32(offset + 12, cfg.dx, true);
      }
      device.queue.writeBuffer(params, 0, paramData);
      const volumeN=32, volumeBytes=(cfg.steps+1)*volumeN**3*4;
      const volume=buffer(volumeBytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
      const volumeReadback=buffer(volumeBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
      const groups = fields.map((_, i) => device.createBindGroup({ layout, entries: [
        { binding: 0, resource: { buffer: fields[i] } },
        { binding: 1, resource: { buffer: fields[(i + 1) % 3] } },
        { binding: 2, resource: { buffer: fields[(i + 2) % 3] } },
        { binding: 3, resource: { buffer: audio } },
        { binding: 4, resource: { buffer: params, size: 16 } },
        { binding: 5, resource: { buffer: volume } },
      ] }));
      // Store a physical mid-plane every ~0.1 ms for scrubbing, not a drawn wave.
      const frameEvery = Math.max(1, Math.round(0.0001 / cfg.dt));
      const frameCount = Math.floor(cfg.steps / frameEvery) + 1;
      const sliceBytes = n * n * 4;
      const slices = buffer(frameCount * sliceBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      for (let begin = 0; begin <= cfg.steps; begin += 16) {
        const encoder = device.createCommandEncoder();
        for (let step = begin; step <= Math.min(begin + 15, cfg.steps); step++) {
          const pass = encoder.beginComputePass();
          pass.setBindGroup(0, groups[step % 3], [step * stride]);
          pass.setPipeline(record); pass.dispatchWorkgroups(2);
          if(step%frameEvery===0){pass.setPipeline(capture);pass.dispatchWorkgroups(8,8,8);}
          if (step < cfg.steps) { pass.setPipeline(advance); pass.dispatchWorkgroups(Math.ceil(n / 4), Math.ceil(n / 4), Math.ceil(n / 4)); }
          pass.end();
          if (step % frameEvery === 0) encoder.copyBufferToBuffer(fields[(step + 1) % 3], (n / 2) * sliceBytes, slices, (step / frameEvery) * sliceBytes, sliceBytes);
        }
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        if (lost) throw new Error(lost);
        onProgress(Math.min(1, (begin + 16) / (cfg.steps + 1)));
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(audio, 0, readback, 0, audioBytes); device.queue.submit([encoder.finish()]);
      const copyVolume=device.createCommandEncoder();copyVolume.copyBufferToBuffer(volume,0,volumeReadback,0,volumeBytes);device.queue.submit([copyVolume.finish()]);
      await Promise.all([readback.mapAsync(GPUMapMode.READ), slices.mapAsync(GPUMapMode.READ), volumeReadback.mapAsync(GPUMapMode.READ)]);
      const samples = new Float32Array(readback.getMappedRange().slice(0));
      const frames = new Float32Array(slices.getMappedRange().slice(0));
      const rawVolume=new Float32Array(volumeReadback.getMappedRange());
      const volumeFrames=new Float32Array(frameCount*volumeN**3);
      for(let f=0;f<frameCount;f++)volumeFrames.set(rawVolume.subarray(f*frameEvery*volumeN**3,(f*frameEvery+1)*volumeN**3),f*volumeN**3);
      readback.unmap(); slices.unmap();volumeReadback.unmap();
      const validation = await device.popErrorScope(); scopeOpen = false;
      if (validation) throw new Error(validation.message);
      if (!samples.every(Number.isFinite) || !frames.every(Number.isFinite)) throw new Error('The solver produced non-finite pressures.');
      return { cfg, samples, frames, volumeFrames, volumeN, frameEvery, frameCount, microphones: analyze(samples, cfg), elapsed: performance.now() - start };
    } finally {
      if (scopeOpen) await device.popErrorScope();
      resources.forEach(b => b.destroy());
    }
  } };
}

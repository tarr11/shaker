import {mountWorkbench} from './workbench.js';
import { mountCoupled } from './coupled-ui.js';
import { ObjectControls, SPEEDS } from './object-controls.js';
import { Scene } from './scene.js';
import { playScene } from './transport.js';
import { mountString } from './string-ui.js';
import './style.css';
import { createSolver } from './solver.js';
import { wav } from './physics.js';
import { listeningBuffer } from './playback.js';
const $ = id => document.getElementById(id);
document.querySelector('#app').innerHTML = `
<header><a class="brand" href="/">◉ soundlab<span>ACOUSTIC RESEARCH</span></a><span class="badge">PHYSICS BENCH</span></header>
<main><div class="eyebrow">THE PHYSICS COMES FIRST</div><h1>Sound, from first principles.</h1><p class="intro">Pluck a string. Follow a pressure wave through air.<br>Test the physical models, one experiment at a time.</p>
<div class="toolbar"><label hidden>Grid resolution <select id="resolution"><option value="64">64³ · coarse</option><option value="96" selected>96³ · medium</option><option value="128">128³ · fine</option></select></label><button id="run">Run experiment <span>↗</span></button><button id="converge" class="secondary">Check convergence</button><span id="status" role="status">Checking WebGPU…</span></div>
<section class="workspace"><article class="field panel"><div class="panel-head"><div><span class="eyebrow">01 / PRESSURE FIELD</span><h2>Pressure waves in 3D</h2></div><span class="tag">3.84 m cube</span></div><div class="field-wrap"><canvas id="field" width="620" height="620" aria-label="Interactive three-dimensional pressure volume and microphone positions"></canvas><div class="field-key"><span>− rarefaction</span><span>0 Pa</span><span>+ compression</span></div></div><div class="scrubber"><button id="animate" class="secondary" disabled>▶ Play</button><input id="time" aria-label="Simulation time" type="range" min="0" max="1" value="0" disabled><output id="time-label">0.00 ms</output></div><p class="note">Drag gold controls on the cube to change resolution or playback speed. Click a value to edit; arrow keys adjust focused controls. Tap an object for a close-up or tap empty space to return. Points sample the computed 3D pressure field; colors saturate at ±0.15 Pa. Values below 0.003 Pa are hidden. The source starts at 1 Pa. A 4.4 ms pulse is faster than a display frame; slow playback also slows the sound.</p></article>
<article class="panel recordings"><div class="panel-head"><div><span class="eyebrow">02 / MICROPHONE RECORDINGS</span><h2>Listen to the calculation</h2></div></div><div class="legend"><span class="cyan">━ recorded</span><span class="muted">┄ exact solution</span></div><div id="microphones">${[0.48,0.96].map((r,i)=>`<div class="mic"><div class="mic-title"><h3>Mic ${i+1}</h3><span>${r.toFixed(2)} m from source</span></div><canvas id="wave${i}" width="680" height="200" aria-label="Microphone ${i+1} pressure versus time"></canvas><div class="metrics" id="metrics${i}">Waiting for simulation</div></div>`).join('')}</div><div class="audio-actions"><label class="speed-control" hidden>Playback <select id="air-speed"><option value="1">1× · normal</option><option value="0.25">¼×</option><option value="0.1">¹⁄₁₀×</option><option value="0.01">¹⁄₁₀₀×</option></select></label><button id="listen" class="secondary" disabled>▶ Listen · stereo</button><button id="wav" class="secondary" disabled>↓ Raw WAV</button><button id="data" class="secondary" disabled>↓ Data + parameters</button></div><p class="note">Left = mic 1 · right = mic 2. Listen plays three short pulses, separated by silence. Left = near microphone; right = farther microphone. The raw WAV contains one 4.4 ms recording. No EQ, gain correction, or normalization.</p></article></section>
<section class="panel validation"><div class="panel-head"><div><span class="eyebrow">03 / VALIDATION</span><h2>Does the simulation agree with physics?</h2></div><span id="verdict" class="tag">Not measured</span></div><p>The dashed reference is the exact spherical-wave solution for the same Gaussian initial pressure and zero initial air velocity. The simulation evolves independently using a 3D finite-difference wave equation.</p><div id="validation-results">Run all three resolutions to measure whether errors decrease as cells and time steps get smaller.</div></section>
<footer><div><strong>Model assumptions</strong><p>Uniform air · 343 m/s · linear, lossless acoustics<br>Gaussian width σ = 0.16 m · no instrument or material model yet</p></div><div><strong>Boundary conditions</strong><p>Pressure-release outer faces; no absorbing layer.<br>The short recording window excludes significant wall returns at the microphones.</p></div><div><strong>Numerical method</strong><p>Second-order space + time · Courant factor 0.9 of the 3D limit<br>Trilinear microphone sampling · SI units throughout</p></div></footer></main>`;
let coupledExperiment,workbench;
let airRunning=false;
let solver, result, busy = false, animation, audioContext, playingSource;
const airScene=new Scene($('field'),'air');
const airControls=new ObjectControls(airScene,[
  {id:'resolution',label:'Grid',min:64,max:128,values:[64,96,128],get:()=>Number($('resolution').value),set:v=>{$('resolution').value=v;},format:v=>v+'³',anchor:()=>[-1.65,1.65,1.65],axis:[0,.35,0],fallback:35},
  {id:'air-speed',label:'Playback',min:.01,max:1,values:SPEEDS,get:()=>Number($('air-speed').value),set:v=>{$('air-speed').value=v;},format:v=>v+'×',anchor:()=>[1.65,-1.65,1.65],axis:[0,.35,0],fallback:35,disabled:()=>!!playingSource},
],{changed:item=>{if(item.id==='resolution'){playingSource?.stop();result=undefined;airScene.setResult(undefined);for(const id of ['listen','animate','wav','data','time'])$(id).disabled=true;drawWave(0);drawWave(1);$('metrics0').textContent=$('metrics1').textContent='Grid changed · run again';status('Grid changed · run experiment to record');}}});
const history = new Map();
function status(s) { $('status').textContent = s; }
function lock(value) { workbench?.setBusy(value); coupledExperiment?.controls.setDisabled(value);airControls.setDisabled(value);stringExperiment.controls.setDisabled(value); document.querySelectorAll('[data-string-run]').forEach(button=>button.disabled=value||!solver); busy = value; $('run').disabled = value || !solver; $('converge').disabled = value || !solver; $('resolution').disabled = value; }
function download(content, name, type) { const url = URL.createObjectURL(new Blob([content], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(()=>URL.revokeObjectURL(url), 1000); }
function blankCanvas(canvas) { const ctx = canvas.getContext('2d'); ctx.fillStyle = '#101e25'; ctx.fillRect(0,0,canvas.width,canvas.height); return ctx; }
function drawField(frame = 0) {
  if(!result){airScene.draw();return;}
  const time=frame*result.frameEvery*result.cfg.dt;
  airScene.setTime(time);$('time-label').textContent=(time*1000).toFixed(2)+' ms';
}
function syncAir(seconds){if(!result)return;airScene.setTime(seconds);$('time').value=airScene.frame;$('time-label').textContent=(seconds*1000).toFixed(2)+' ms';}
function drawWave(index) {
  const canvas=$('wave'+index),ctx=blankCanvas(canvas),w=canvas.width,h=canvas.height;
  const left=45,right=w-12,top=18,bottom=h-30,mid=(top+bottom)/2;
  ctx.strokeStyle='#ffffff16';ctx.beginPath();ctx.moveTo(left,mid);ctx.lineTo(right,mid);ctx.stroke();
  ctx.font='12px monospace';ctx.fillStyle='#8aa2ad';ctx.fillText('+0.15 Pa',3,13);ctx.fillText('−0.15',3,bottom);ctx.fillText('0',left,h-7);ctx.fillText('4.4 ms',right-48,h-7);
  if(!result)return;
  const m=result.microphones[index];
  for (const [values,color,dash] of [[m.reference,'#b8b7aa',[5,5]],[m.recorded,'#56d8d4',[]]]) {
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.setLineDash(dash);ctx.beginPath();values.forEach((p,i)=>{const x=left+i/(values.length-1)*(right-left),y=mid-p/.15*(bottom-top)/2;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();
  } ctx.setLineDash([]);
  $('metrics'+index).innerHTML=`<span>Positive peak <b>${(m.peak.time*1000).toFixed(3)} ms</b></span><span>Reference <b>${(m.expectedPeak.time*1000).toFixed(3)} ms</b></span><span>Waveform error <b>${(100*m.relativeError).toFixed(2)}%</b></span>`;
}
function showValidation() {
  const runs=[...history.values()].sort((a,b)=>a.cfg.n-b.cfg.n);
  const errors = runs.map(r=>Math.max(...r.microphones.map(m=>m.relativeError)));
  const complete = runs.length===3;
  const decreasing = errors.every((e,i)=>i===0||e<errors[i-1]);
  $('verdict').textContent = complete ? decreasing?'Errors decrease ✓':'Needs investigation' : 'Convergence not yet checked';
  $('validation-results').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Grid</th><th>Cell size</th><th>Time step</th><th>Mic 1 error</th><th>Mic 2 error</th><th>Compute + readback</th></tr></thead><tbody>${runs.map(r=>`<tr><td>${r.cfg.n}³</td><td>${(r.cfg.dx*100).toFixed(1)} cm</td><td>${(r.cfg.dt*1e6).toFixed(1)} µs</td>${r.microphones.map(m=>`<td>${(m.relativeError*100).toFixed(2)}%</td>`).join('')}<td>${(r.elapsed/1000).toFixed(2)} s</td></tr>`).join('')}</tbody></table></div><p class="note">Error is the L2 waveform difference divided by the reference L2 norm, over the full recording. Positive peak times refer to the pulse crest; distance / sound speed is the pulse’s nominal center, not its crest. ${complete?'Decreasing error supports convergence for this experiment; it does not validate instruments or other frequencies.':'Run “Check convergence” to compare 64³, 96³, and 128³.'}</p>`;
}
function display(r) { result=r;airScene.setResult(r);history.set(r.cfg.n,r);$('time').max=r.frameCount-1;$('time').value=0;for(const id of ['time','animate','listen','wav','data'])$(id).disabled=airRunning;drawField();drawWave(0);drawWave(1);showValidation(); }
async function run(grids) { if(busy)return;airRunning=true;playingSource?.stop();for(const id of ['time','animate','listen','wav','data'])$(id).disabled=true;cancelAnimationFrame(animation);animation=undefined;$('animate').textContent='▶ Play';lock(true);try {for(const n of grids){airScene.computeProgress=null;status(`Simulating ${n}³…`);const r=await solver.run(n,p=>{airScene.computeProgress=p;status(`${n}³ · ${Math.round(p*100)}%`);});display(r);$('resolution').value=n;airScene.draw();}status('Recording ready');}catch(e){status('Simulation failed: '+e.message);console.error(e);}finally{airRunning=false;if(result)for(const id of ['time','animate','listen','wav','data'])$(id).disabled=false;lock(false);} }
$('run').onclick=()=>run([Number($('resolution').value)]);
$('converge').onclick=()=>run([64,96,128]);
$('time').oninput=()=>{playingSource?.stop();drawField(Number($('time').value));};
$('animate').onclick=()=>$('listen').click();
function finishPlayback(message) {
  playingSource = undefined;
  $('listen').textContent = '▶ Listen · stereo';
  $('animate').textContent='▶ Play';$('air-speed').disabled=false;
  $('listen').disabled = !result||airRunning;
  $('animate').disabled = !result||airRunning;
  airScene.draw();
  if(!airRunning)status(result?message:'Grid changed · run experiment to record');
}
$('listen').onclick = async () => {
  if (playingSource) {
    playingSource.stop();
    return;
  }
  $('listen').disabled = true;
  status('Opening audio output…');
  try {
    if (!audioContext || audioContext.state === 'closed') audioContext = new AudioContext();
    await audioContext.resume();
    if (audioContext.state !== 'running') throw new Error('Audio output is suspended. Allow sound for this site and try again.');
    const buffer=listeningBuffer(audioContext,result);
    $('air-speed').disabled=true;$('animate').textContent='■ Stop';
    playingSource=playScene(audioContext,buffer,{speed:Number($('air-speed').value),starts:[.35,1.10,1.85],duration:(result.cfg.steps+1)/result.cfg.sampleRate,update:syncAir,ended:stopped=>finishPlayback(stopped?'Playback stopped':'Playback finished · three pulses')});
    $('listen').textContent = '■ Stop listening';
    $('listen').disabled = false;
    status('Playing three pulses · stereo');airScene.draw();
  } catch (error) {
    playingSource?.stop();
    finishPlayback('Playback failed: ' + error.message);
  }
};
$('wav').onclick=()=>download(wav(result.samples,result.cfg.sampleRate),'soundlab-pulse.wav','audio/wav');
$('data').onclick=()=>download(JSON.stringify({model:'3D linear lossless acoustic wave equation',units:{pressure:'Pa',distance:'m',time:'s'},boundary:'pressure-release; short pre-return observation window',cfg:result.cfg,microphones:result.microphones.map(m=>({...m,recorded:Array.from(m.recorded),reference:Array.from(m.reference)})),convergence:[...history.values()].map(r=>({grid:r.cfg.n,errors:r.microphones.map(m=>m.relativeError)}))},null,2),'soundlab-pulse.json','application/json');
const stringExperiment = mountString(()=>solver, lock);
coupledExperiment=mountCoupled(()=>solver,lock);
workbench=mountWorkbench({coupled:{...coupledExperiment,run:'coupled-run',time:'coupled-time',status:'coupled-status'},string:{...stringExperiment,run:'string-run',time:'string-time',status:'string-status'},air:{scene:airScene,stop:()=>playingSource?.stop(),run:'run',time:'time',status:'status'}});
drawField();drawWave(0);drawWave(1);lock(true);
createSolver().then(s=>{solver=s;status('WebGPU ready');lock(false);$('string-status').textContent='Ready · adjust the handles, then pluck';$('coupled-status').textContent='Ready · adjust the bridge and board, then pluck';}).catch(e=>{status(e.message);});
// A small explicit interface for running the actual GPU solver in browser tests.
window.soundlab = { coupledResult:()=>coupledExperiment.getResult(), runCoupled:async options=>solver.runCoupled(options), stringResult:()=>stringExperiment.getResult(), runString:async options=>solver.runString(options), ready:()=>!!solver, run:async n=>{if(!solver)throw new Error('GPU not ready');return solver.run(n);}, getResult:()=>result };
// Open the page with #bench to time the CPU and GPU coupled solvers on this machine.
if(location.hash==='#bench'){
  const box=document.createElement('pre');box.style.cssText='position:fixed;z-index:99;left:50%;top:50%;transform:translate(-50%,-50%);background:#0d1a20;color:#f0d6ab;border:1px solid #e0b670;padding:16px 20px;font-size:13px;max-width:90vw;white-space:pre-wrap';box.textContent='Benchmark: waiting for the app…';document.body.append(box);
  const say=t=>{box.textContent+='\n'+t;};
  (async()=>{
    while(!window.soundlab?.ready())await new Promise(r=>setTimeout(r,200));
    box.textContent=`Benchmark · ${navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/)?.[0]||''} · ${navigator.hardwareConcurrency} CPU threads`;
    try{const a=await navigator.gpu?.requestAdapter();say(`GPU: ${a?.info?.vendor||'?'} ${a?.info?.architecture||''} ${a?.info?.description||''}`);}catch{}
    const run=async(o)=>{const t=performance.now();const r=await window.soundlab.runCoupled(o);return {ms:performance.now()-t,r};};
    say('Preparing modes…');await run({cavity:'open',duration:.05});
    for(const duration of [.1,1]){
      for(const engine of ['cpu','gpu']){
        try{const {ms,r}=await run({cavity:'open',duration,engine});say(`${engine.toUpperCase()}  ${duration} s audio: ${Math.round(ms)} ms  (${(duration*1000/ms).toFixed(2)}× real time, ${r.cfg.modes} modes, drift ${r.analysis.relativeBalanceError.toExponential(1)})`);}
        catch(e){say(`${engine.toUpperCase()} failed: ${e.message}`);}
      }
    }
    say('Done. Copy this text to your agent.');
  })();
}

import {RecorderPanel} from './recorder-ui.js';
import {recordingBuffer,recordingMetadata} from './recording.js';
import {stringConfig} from './string-physics.js';
import {StringHandling} from './string-handling.js';
import { ObjectControls, SPEEDS } from './object-controls.js';
import { Scene } from './scene.js';
import { playScene } from './transport.js';
const $=id=>document.getElementById(id);
export function mountString(getSolver, setBusy) {
  document.querySelector('.toolbar').insertAdjacentHTML('beforebegin',`
  <section class="panel string-experiment"><div class="panel-head"><div><span class="eyebrow">EXPERIMENT 002 / PLUCKED STRING</span><h2>A string before a guitar</h2></div><span class="tag">WebGPU · 1 second</span></div>
  <p class="string-description">Release a stretched string from a finite-contact pluck. The simulation computes its motion and the force it exerts on a fixed bridge. The body and air coupling come next.</p>
  <div class="string-controls" hidden><label>Tension <input id="string-tension" type="number" min="20" max="120" step="1" value="72"> N</label><label>Pluck position <input id="string-pluck" type="number" min="10" max="90" step="1" value="20"> % of length</label><label>Displacement <input id="string-amplitude" type="number" min="0.25" max="2" step="0.25" value="1"> mm</label><label>Drag rate <input id="string-damping" type="number" min="0" max="3" step="0.5" value="1"> s⁻¹</label></div>
  <div class="toolbar"><button id="string-run" data-string-run disabled>Pluck string ↗</button><button id="string-convergence" data-string-run class="secondary" disabled>Check string convergence</button><span id="string-status" role="status">Ready after WebGPU initializes</span></div>
  <div class="string-layout"><div><h3>String in 3D</h3><canvas id="string-shape" width="900" height="500" aria-label="Interactive three-dimensional string with supports and contact pickup"></canvas><div class="scrubber"><input id="string-time" aria-label="String simulation time" type="range" min="0" max="1" value="0" disabled><output id="string-time-label">0.00 ms</output></div><p class="note">Grab the string, pull sideways, and release to compute and play. Turn the tuning key in a circle to wind the string and set tension through elastic stretch. Keyboard: arrows turn the key; Space holds/releases the grip, arrows move it, Escape cancels. Tap an object for a close-up or tap empty space to return. Transverse motion is magnified ×79. Both endpoints are fixed. Scrub actual saved states.</p></div><div><h3>Motion at 37% of the string length</h3><canvas id="string-wave" width="900" height="240" aria-label="String displacement recording compared with analytic reference"></canvas><div class="legend"><span class="cyan">━ simulated</span><span class="muted">┄ continuum reference</span></div><div id="string-metrics" class="metrics">Waiting for a pluck</div></div></div>
  <div class="audio-actions"><label class="speed-control" hidden>Playback <select id="string-speed"><option value="1">1× · normal</option><option value="0.25">¼×</option><option value="0.1">¹⁄₁₀×</option><option value="0.01">¹⁄₁₀₀×</option></select></label><button id="string-listen" class="secondary" disabled>▶ Play recorded take</button><button id="string-wav" class="secondary" disabled>↓ Recorded WAV</button><button id="string-data" class="secondary" disabled>↓ Raw string data</button></div>
  <p class="note">The magnetic pickup senses string velocity and produces voltage. Its cable feeds the recorder. Playback uses the stored mono PCM take and shows the same mechanical time. Slowing playback lowers pitch and makes fast motion easier to inspect. Raw mechanics remain available in the data export.</p>
  <div id="string-validation"></div><p class="note">Model: stiff steel string · length 0.65 m · mass 0.398 g/m · fixed supports · 60–240 segments · centered finite differences · 48 kHz recording with stable internal substeps. The drag term is an explicit model parameter, not a fitted decay envelope. Bending stiffness follows the steel wire cross-section. Soundboard and radiation coupling are separate experiments.</p></section><div class="eyebrow air-heading">EXPERIMENT 001 / AIR PROPAGATION</div>`);
  let result,context,source,running=false;
  const scene=new Scene($('string-shape'),'string');
  const recorder=new RecorderPanel(document.querySelector('.string-experiment .audio-actions'),'string','magnetic',scene);
  let dirty=false;
  const read=id=>Number($(id).value);
  const bind=id=>value=>{$(id).value=value;};
  const controls=new ObjectControls(scene,[
    {id:'damping',label:'Drag',min:0,max:3,step:.1,unit:' s⁻¹',get:()=>read('string-damping'),set:bind('string-damping'),anchor:()=>[1.25,.65,.05],attach:()=>[1.65,0,0],axis:[0,.4,0],fallback:50},
    {id:'string-speed',label:'Playback',min:.01,max:1,values:SPEEDS,get:()=>read('string-speed'),set:bind('string-speed'),format:v=>v+'×',anchor:()=>[1.65,-.95,.4],axis:[0,.22,0],fallback:25,disabled:()=>!!source},
  ],{changed:item=>{if(item.id!=='string-speed')invalidate();}});
  function invalidate(){source?.stop();recorder.clear();dirty=true;axes('string-wave');$('string-metrics').textContent='Setup changed · record to measure';$('string-validation').replaceChildren();runs.clear();scene.preview=stringConfig({tension:read('string-tension'),pluck:read('string-pluck')/100,amplitude:read('string-amplitude')/1000});scene.time=0;$('string-time').value=0;$('string-time-label').textContent='Preview';for(const id of ['string-listen','string-wav','string-data','string-time'])$(id).disabled=true;$('string-status').textContent='Setup changed · pluck again to record';}
  scene.preview=stringConfig();scene.draw();
  const runs=new Map();
  const download=(data,name,type)=>{const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  function axes(id){const canvas=$(id),ctx=canvas.getContext('2d');ctx.fillStyle='#101e25';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#ffffff25';ctx.beginPath();ctx.moveTo(30,120);ctx.lineTo(870,120);ctx.stroke();ctx.fillStyle='#91a8ad';ctx.font='13px monospace';ctx.fillText('+2 mm',5,18);ctx.fillText('−2 mm',5,228);return ctx;}
  function shape(seconds){if(!result)return;const t=seconds ?? Number($('string-time').value)*result.frameEvery/result.cfg.sampleRate;recorder.useLive(result);recorder.seek(t);scene.setTime(t);$('string-time').value=scene.frame;$('string-time-label').textContent=(t*1000).toFixed(2)+' ms';}
  async function show(r){await recorder.load(r);result=r;dirty=false;scene.preview=undefined;scene.setResult(r);runs.set(r.cfg.segments,r);$('string-time').disabled=running;$('string-time').max=r.frameCount-1;$('string-time').value=0;shape();const ctx=axes('string-wave'),count=1920;
    for(const reference of [true,false]){ctx.strokeStyle=reference?'#b8b7aa':'#56d8d4';ctx.setLineDash(reference?[5,5]:[]);ctx.beginPath();let first=true;for(let i=0;i<count;i+=reference?8:1){const value=reference?r.analysis.reference[i/8].value:r.displacement[i],x=30+i/(count-1)*840,y=120-value/.002*90;first?ctx.moveTo(x,y):ctx.lineTo(x,y);first=false;}ctx.stroke();}ctx.setLineDash([]);ctx.fillStyle='#91a8ad';ctx.fillText('0',30,228);ctx.fillText('40 ms',810,228);
    $('string-metrics').innerHTML=`<span>Measured pitch <b>${r.analysis.frequency.toFixed(2)} Hz</b></span><span>Predicted <b>${r.analysis.expectedFrequency.toFixed(2)} Hz</b></span><span>First 100 ms error <b>${(100*r.analysis.relativeError).toFixed(2)}%</b></span>`;
    for(const id of ['string-listen','string-wav','string-data'])$(id).disabled=running;
    const rows=[...runs.values()].sort((a,b)=>a.cfg.segments-b.cfg.segments);
    $('string-validation').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Segments</th><th>Internal rate</th><th>Measured pitch</th><th>Waveform error, 100 ms</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.cfg.segments}</td><td>${x.cfg.sampleRate*x.cfg.substeps} Hz</td><td>${x.analysis.frequency.toFixed(2)} Hz</td><td>${(100*x.analysis.relativeError).toFixed(2)}%</td></tr>`).join('')}</tbody></table></div><p class="note">Pitch is the measured dominant spectral peak; theory uses √(tension / mass per metre) / (2 × length), with the drag correction. The independent modal reference starts from the same pluck. High harmonics remain sensitive to numerical dispersion. ${rows.length===3?(rows.every((x,i)=>i===0||x.analysis.relativeError<rows[i-1].analysis.relativeError)?'Waveform errors decrease at every refinement.':'Convergence needs investigation.'):'Check convergence to compare identical plucks at 60, 120, and 240 segments.'}</p>`;
  }
  const options=()=>({tension:Number($('string-tension').value),pluck:Number($('string-pluck').value)/100,amplitude:Number($('string-amplitude').value)/1000,damping:Number($('string-damping').value)});
  async function run(grids){const solver=getSolver();if(!solver)return;running=true;source?.stop();for(const id of ['string-listen','string-wav','string-data','string-time'])$(id).disabled=true;setBusy(true);controls.setDisabled(true);document.querySelectorAll('.string-controls input').forEach(x=>x.disabled=true);runs.clear();recorder.computing();scene.draw();try{for(const segments of grids){scene.computeProgress=null;$('string-status').textContent=`Preparing ${segments} segments…`;const r=await solver.runString({...options(),segments},p=>{scene.computeProgress=p;$('string-status').textContent=`Simulating ${segments} segments · ${Math.round(p*100)}%`;});await show(r);}$('string-status').textContent='String recording ready';}catch(e){recorder.failed();$('string-status').textContent='String simulation failed: '+e.message;console.error(e);}finally{running=false;if(result&&!dirty)for(const id of ['string-listen','string-wav','string-data','string-time'])$(id).disabled=false;setBusy(false);controls.setDisabled(false);document.querySelectorAll('.string-controls input').forEach(x=>x.disabled=false);}}
  recorder.stopLive=()=>source?.stop();recorder.getSpeed=()=>Number($('string-speed').value);
  $('string-run').onclick=()=>run([240]);$('string-convergence').onclick=()=>run([60,120,240]);$('string-time').oninput=()=>{source?.stop();shape();};
  $('string-listen').onclick=async()=>{
    if(source){source.stop();return;}
    if(dirty)return;recorder.useLive(result);
    $('string-listen').disabled=true;
    try{
      context ||= new AudioContext();await context.resume();if(context.state!=='running')throw new Error('Allow sound for this site.');
      const buffer=recordingBuffer(context,result.recording);recorder.setPlaying(true);
      $('string-speed').disabled=true;
      source=playScene(context,buffer,{speed:Number($('string-speed').value),duration:result.cfg.duration,update:shape,ended:stopped=>{source=undefined;recorder.setPlaying(false);recorder.seek(scene.time);$('string-listen').textContent='▶ Play recorded take';$('string-speed').disabled=false;if(!running)$('string-status').textContent=dirty?'Setup changed · pluck again to record':stopped?'String playback stopped':'String playback finished';scene.draw();}});
      $('string-listen').textContent='■ Stop string playback';$('string-status').textContent='Playing recorded take';scene.draw();
    }catch(e){recorder.setPlaying(false);$('string-status').textContent='Playback failed: '+e.message;$('string-speed').disabled=false;}
    finally{$('string-listen').disabled=false;}
  };
  $('string-wav').onclick=()=>download(result.recording.wav,`soundlab-magnetic-take-${String(result.recording.takeNumber).padStart(3,'0')}.wav`,'audio/wav');
  $('string-data').onclick=()=>download(JSON.stringify({model:'ideal damped string, fixed endpoints',cfg:result.cfg,units:{displacement:'m',bridgeForce:'N',velocity:'m/s',voltage:'V'},recording:recordingMetadata(result.recording),velocity:Array.from(result.velocity),displacement:Array.from(result.displacement),bridgeForce:Array.from(result.bridgeForce),analysis:result.analysis},null,2),'soundlab-string.json','application/json');
  const instrument=new StringHandling(scene,{
    get:()=>({tension:read('string-tension'),pluck:read('string-pluck')/100,amplitude:read('string-amplitude')/1000}),
    change:patch=>{if(patch.tension!==undefined)$('string-tension').value=patch.tension;if(patch.pluck!==undefined)$('string-pluck').value=patch.pluck*100;if(patch.amplitude!==undefined)$('string-amplitude').value=patch.amplitude*1000;invalidate();},
    status:text=>$('string-status').textContent=text,
    release:async()=>{let audio=false;try{context ||=new AudioContext();context.resume().then(()=>audio=context.state==='running').catch(()=>{});}catch{}await run([240]);if(!dirty&&audio)await $('string-listen').onclick();},
  });
  axes('string-wave');
  return {scene,recorder,stop:()=>{source?.stop();recorder.stopArchive();},getResult:()=>result,controls:{setDisabled:v=>{controls.setDisabled(v);instrument.setDisabled(v);}}};
}

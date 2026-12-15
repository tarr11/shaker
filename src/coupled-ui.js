import {COMPRESSION,PRESSURE_DISPLAY_PA,RAREFACTION} from './pressure-view.js';
import {createPressureInspector} from './pressure-inspector.js';
import {HOLE_MIC_DISTANCE,MIC_DISTANCES,microphoneLabel,MIC_PLAYBACK_FULL_SCALE_PA,recordBoardPressure,microphonePoint} from './board-radiation.js';
import {wav} from './physics.js';
import {RecorderPanel} from './recorder-ui.js';
import {recordingBuffer,recordingMetadata,recordMicrophone} from './recording.js';
import {StringHandling} from './string-handling.js';
import {Scene} from './scene.js';
import {ObjectControls,SPEEDS} from './object-controls.js';
import {playScene} from './transport.js';
import {coupledConfig,BODY_MATERIALS,SYMPATHETIC} from './coupled-physics.js';
const BODIES=['cedar','glass','diamond','diamond-all'];
import {readTake} from './take-store.js';
import {MIC_STAND_Z} from './scene.js';
const $=id=>document.getElementById(id);
export function mountCoupled(getSolver,setBusy){
  document.querySelector('.string-experiment').insertAdjacentHTML('beforebegin',`
  <section class="panel coupled-experiment"><div class="panel-head"><div><span class="eyebrow">EXPERIMENT 003 / STRING + SOUNDBOARD</span><h2>The bridge works both ways</h2></div><span class="tag">WebGPU · coupled motion</span></div>
  <p class="string-description">A plucked string drives a thin soundboard through a compliant bridge. The board pushes back on the string. Both move in the same physical simulation.</p>
  <div class="toolbar"><button id="coupled-run" data-string-run disabled>Pluck string + board ↗</button><button id="coupled-knock" data-string-run disabled>Knock on body ✊</button><button id="coupled-lossless" data-string-run class="secondary" disabled>Check lossless energy</button><span id="coupled-status" role="status">Checking WebGPU…</span></div>
  <div class="coupled-views"><div><canvas id="coupled-scene" width="1200" height="500" aria-label="Interactive 3D string, compliant bridge and vibrating rectangular soundboard"></canvas></div><aside class="bridge-detail"><h3>String → bridge → soundboard</h3><canvas id="coupled-bridge" width="640" height="520" aria-label="3D close-up of string anchor, elastic bridge and mounted soundboard base"></canvas><output id="bridge-force" aria-live="off" class="bridge-force"></output><p id="bridge-scale" aria-live="off" class="note"></p><p class="note">The string anchors to the saddle. The elastic links transfer force to the base mounted on the board. Arrows show equal and opposite forces. This enlarged schematic represents the existing point-spring model.</p></aside></div>
  <div class="scrubber"><input id="coupled-time" aria-label="Coupled simulation time" type="range" min="0" max="1" value="0" disabled><output id="coupled-time-label">Preview</output></div>
  <p class="note">Grab the string, pull it sideways, then release to compute and play. The recorder writes two tracks, piezo and mic; use the track buttons to choose which you hear. Move the grip along the string to choose where to pluck. Turn the tuning key in a circle to wind the string. String and board motion share a ×87 display scale; board color highlights its micrometre motion. The close-up enlarges the motion on both sides together so the bridge’s stretch and compression are visible. Board edges are simply supported. The tuning mechanism is enlarged for inspection: 18:1 gearing, 2 mm post, elastic steel stretch. Keyboard: arrows turn the key; Space holds/releases the grip and arrows move it.</p>
  <div class="audio-actions"><button id="coupled-listen" class="secondary" disabled>▶ Play recorded take</button><button id="coupled-mic-listen" class="secondary" disabled>▶ Play mic</button><button id="coupled-mic-wav" class="secondary" disabled>↓ Mic WAV</button><button id="coupled-wav" class="secondary" disabled>↓ Recorded WAV</button><button id="coupled-data" class="secondary" disabled>↓ Signal + mechanics data</button></div>
  <p class="note">The blue piezo element senses bridge force and creates an electrical signal. Its cable feeds the recorder. The microphone captures air pressure from the same pluck. Playback traces the completed take and the mechanical motion together.</p>
  <h3>Soundboard → cavity → microphone</h3>
  <p class="note">The rigid box traps air below the plate. The open hole lets a plug of air move, while the cover seals the box. The wall tint shows modeled pressure inside, and the arrow shows airflow through the opening. Each pluck starts from the same held string when the settings match.</p>
  <div class="audio-actions"><button id="compare-open" class="secondary" disabled>▶ Open-hole mic</button><button id="compare-covered" class="secondary" disabled>▶ Covered-hole mic</button></div>
  <p id="cavity-comparison" class="note" role="status">Record once with the hole open and once with it covered to compare.</p>
  <h3>Soundboard → air → microphone</h3><p class="note">An ideal microphone samples pressure above the board. Place it 5 cm above the sound hole or 0.25 m or 0.50 m above the board. The plate and open hole radiate into a baffled half-space. Interior air pushes back on the plate. Exterior air loading and room reflections are omitted. Listening uses a fixed ±8 Pa range. Mic WAV stores raw pascals.</p>
  <label class="mic-position-select">Mic position <select id="coupled-mic-position">${MIC_DISTANCES.map(distance=>`<option value="${distance}">${microphoneLabel(distance)}</option>`).join('')}</select></label>
  <table aria-label="Microphone arrivals"><thead><tr><th>Position</th><th>Distance / 343 m/s</th><th>First pressure sample</th><th>Peak pressure</th></tr></thead><tbody id="coupled-mic-results"></tbody></table>
  <canvas id="coupled-mic-wave" width="660" height="220" aria-label="Near and far microphone pressure for the first eight milliseconds"></canvas>
  <div id="coupled-pressure-timeline" hidden><label class="pressure-scrub">Time <input type="range" min="0" step="1" value="0" aria-label="Air pressure time"></label><output class="pressure-readout"></output><p class="note">Air pressure colors show <span style="color:${RAREFACTION}">rarefaction</span> and <span style="color:${COMPRESSION}">compression</span>. The scale saturates at ±${PRESSURE_DISPLAY_PA} Pa.</p></div>
  <div id="coupled-metrics" class="metrics">Record a pluck to measure energy transfer.</div><h3 class="energy-heading">Where does the energy go?</h3><canvas id="coupled-energy" width="1100" height="230" aria-label="Recorded energy in string, soundboard, bridge and damping versus time"></canvas>
  <div class="legend"><span class="cyan">━ string</span><span style="color:#f0b979">━ board</span><span style="color:#b5c7d1">━ bridge</span><span style="color:#84a8ff">━ cavity air</span><span style="color:#a4d798">━ total + dissipated</span></div>
  <p class="note">This first soundboard is a 48 × 36 cm equivalent isotropic plate (E = 10 GPa, density 450 kg/m³, Poisson ratio 0.3), not a finished guitar body. Stiff-string modes allow a movable, freely rotating end; the bridge is an elastic spring with equal and opposite forces. Damping acts in the equations. Mode truncation and time-step accuracy remain measurable approximations. Steel bending stiffness and the finite grip are included. Sound hole, bracing, dynamic finger contact and spatial cavity modes remain future work.</p></section>`);
  let result,source,context,running=false,dirty=true,speed=1,boardView=100,micDistance=.25;
  const settings={tension:72,pluck:.2,amplitude:.001,pluckAngle:45,release:.0002,contactWidth:.012,airModes:true,stringMaterial:'nylon',sympathetic:false,pluckedString:'E4',bodyMaterial:'cedar',cavityGas:'air',damping:0,plateDamping:1.5,thickness:.0025,bridgeStiffness:20000,cavity:'open'};
  const comparisons=new Map();let comparisonKey;
  const scene=new Scene($('coupled-scene'),'coupled');scene.bridgeDetailCanvas=$('coupled-bridge');scene.bridgeForceOutput=$('bridge-force');scene.bridgeScaleOutput=$('bridge-scale');scene.preview=true;scene.setup=coupledConfig(settings);
  scene.microphoneDistance=micDistance;
  const inspector=createPressureInspector(scene,$('coupled-pressure-timeline'),graphMicrophones);
  const recorder=new RecorderPanel(document.querySelector('.coupled-experiment .audio-actions'),'coupled','piezo',scene);
  function graph(){const canvas=$('coupled-energy'),ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.fillStyle='#101e25';ctx.fillRect(0,0,w,h);if(!result||dirty)return;
    const initial=result.energy[0];if(!initial)return;for(const [values,color] of [[result.stringEnergy,'#56d8d4'],[result.plateEnergy,'#f0b979'],[result.bridgeEnergy,'#b5c7d1'],[result.cavityEnergy,'#84a8ff'],[Float32Array.from(result.energy,(v,i)=>v+result.dissipated[i]),'#a4d798']]){ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();for(let i=0;i<values.length;i+=48){const x=25+i/(values.length-1)*(w-50),y=h-30-values[i]/initial*(h-55);i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();}ctx.fillStyle='#a2b8bd';ctx.font='12px sans-serif';ctx.fillText('100% of release energy',25,16);ctx.fillText('0',25,h-8);ctx.fillText(result.cfg.duration+' s',w-48,h-8);
  }
  function invalidate(){source?.stop();inspector.close();recorder.clear();dirty=true;scene.setup=coupledConfig(settings);scene.preview=true;scene.time=0;for(const id of ['coupled-listen','coupled-wav','coupled-data','coupled-time','coupled-mic-listen','coupled-mic-wav'])$(id).disabled=true;$('coupled-time-label').textContent='Preview';$('coupled-metrics').textContent='Setup changed · record again to measure';$('coupled-mic-results').replaceChildren();const micPlot=$('coupled-mic-wave');micPlot.getContext('2d').clearRect(0,0,micPlot.width,micPlot.height);$('coupled-status').textContent='Setup changed · pluck again to record';updateComparison();graph();}
  const physical=(key,scale=1)=>({get:()=>settings[key]/scale,set:v=>settings[key]=v*scale});
  function micPlayLabel(distance){
    return distance===HOLE_MIC_DISTANCE?'▶ Hole mic':`▶ Mic ${distance.toFixed(2)} m`;
  }
  function setMicrophone(distance){
    source?.stop();
    micDistance=distance;
    scene.microphoneDistance=distance;
    inspector.setDistance(distance);
    $('coupled-mic-listen').textContent=micPlayLabel(distance);
    $('coupled-mic-position').value=String(distance);
    updateComparison();
  }
  const controls=new ObjectControls(scene,[
    {id:'coupled-mic',label:'Mic position ↕',min:HOLE_MIC_DISTANCE,max:.5,values:MIC_DISTANCES,get:()=>micDistance,set:setMicrophone,format:distance=>distance===HOLE_MIC_DISTANCE?'Above hole':distance.toFixed(2)+' m',
      // Fixed beside the stand so the handle stays under the pointer while the mic moves.
      anchor:()=>[microphonePoint(scene.setup,.25)[0]+.55,.9,MIC_STAND_Z],
      attach:()=>[microphonePoint(scene.setup,micDistance)[0],microphonePoint(scene.setup,micDistance)[1]+.5,MIC_STAND_Z],axis:[0,.65,0],fallback:40},
    // 0° pulls the string straight toward the top; larger angles add sideways pull.
    {id:'coupled-angle',label:'Pluck angle',min:0,max:75,step:5,unit:'°',...physical('pluckAngle'),anchor:()=>[-1.6,.55,.6],axis:[0,.3,0],fallback:30},
    // How long the finger takes to let go; slower releases round off the top harmonics.
    {id:'coupled-release',label:'Release time',min:0,max:2,step:.05,unit:' ms',...physical('release',.001),anchor:()=>[-1.6,.3,.6],axis:[0,.3,0],fallback:30},
    // Width of the fingertip or pick pressing the string (≈1–2 mm pick, ≈10–15 mm finger).
    {id:'coupled-width',label:'Finger/pick width',min:1,max:20,step:1,unit:' mm',...physical('contactWidth',.001),anchor:()=>[-1.6,.05,.6],axis:[0,.3,0],fallback:30},
    // Classical cedar; a glass top, braces and back; or a 1 mm unbraced diamond top.
    {id:'coupled-body',label:'Body',min:0,max:3,values:[0,1,2,3],get:()=>BODIES.indexOf(settings.bodyMaterial),set:v=>{settings.bodyMaterial=BODIES[v];settings.thickness=BODY_MATERIALS[settings.bodyMaterial].thickness??.0025;},format:v=>['Cedar','Glass','Diamond top','All diamond'][v],anchor:()=>[-1.6,1.05,.6],axis:[0,.3,0],fallback:30},
    // Which string the grip plucks: high E (329 Hz) or the wound low E (82 Hz).
    {id:'coupled-pluck-string',label:'Plucked string',min:0,max:1,values:[0,1],get:()=>settings.pluckedString==='E2'?1:0,set:v=>{settings.pluckedString=v?'E2':'E4';settings.tension=SYMPATHETIC.strings.find(x=>x.name===settings.pluckedString).tension;},format:v=>v?'Low E (82 Hz)':'High E (330 Hz)',anchor:()=>[-1.6,1.55,.6],axis:[0,.3,0],fallback:30},
    // Gas inside the body: air, or sulfur hexafluoride (2.5× slower sound, 5× denser).
    {id:'coupled-gas',label:'Gas inside',min:0,max:1,values:[0,1],get:()=>settings.cavityGas==='sf6'?1:0,set:v=>settings.cavityGas=v?'sf6':'air',format:v=>v?'Heavy gas (SF₆)':'Air',anchor:()=>[-1.6,1.3,.6],axis:[0,.3,0],fallback:30},
    {id:'coupled-material',label:'String',min:0,max:1,values:[0,1],get:()=>settings.stringMaterial==='steel'?1:0,set:v=>settings.stringMaterial=v?'steel':'nylon',format:v=>v?'Steel':'Nylon',anchor:()=>[-1.6,.8,.6],axis:[0,.3,0],fallback:30},
    // The other five open strings, unplucked, ringing along through the bridge. About twice as slow.
    {id:'coupled-sympathetic',label:'Other 5 strings',min:0,max:1,values:[0,1],get:()=>Number(settings.sympathetic),set:v=>settings.sympathetic=!!v,format:v=>v?'Ringing':'Off',anchor:()=>[-1.6,-.45,.6],axis:[0,.3,0],fallback:30},
    // Standing waves of the air inside the body (≈390 Hz and up). Off runs about twice as fast.
    {id:'coupled-air',label:'Inner air waves',min:0,max:1,values:[0,1],get:()=>Number(settings.airModes),set:v=>settings.airModes=!!v,format:v=>v?'On':'Off',anchor:()=>[-1.6,-.2,.6],axis:[0,.3,0],fallback:30},
    {id:'coupled-drag',label:'Extra string drag',min:0,max:3,step:.1,unit:' s⁻¹',...physical('damping'),anchor:()=>[-2.3,-.75,.1],axis:[0,.4,0],fallback:50},
    {id:'coupled-thickness',label:'Thickness',min:.5,max:5,step:.1,unit:' mm',...physical('thickness',.001),anchor:()=>[1.7,.55,-.7],attach:()=>[1.7,-.35,-.7],axis:[0,.3,0],fallback:30},
    {id:'coupled-stiffness',label:'Bridge spring',min:1,max:100,step:1,unit:' kN/m',...physical('bridgeStiffness',1000),anchor:()=>[.7,.7,.1],attach:()=>[.7,0,0],axis:[0,.02,0],fallback:3},
    {id:'coupled-board-drag',label:'Board drag',min:0,max:5,step:.1,unit:' s⁻¹',...physical('plateDamping'),anchor:()=>[-.18,-.62,-.7],attach:()=>[-.18,-.35,-.7],axis:[0,.3,0],fallback:30},
    {id:'coupled-view',label:'Detail motion',min:1,max:100,step:1,unit:'%',get:()=>boardView,set:v=>{boardView=v;scene.bridgeDetailBoost=v;},anchor:()=>[-1.2,-.8,.7],axis:[0,.02,0],fallback:3},
    {id:'coupled-speed',label:'Playback',min:.01,max:1,values:SPEEDS,get:()=>speed,set:v=>speed=v,format:v=>v+'×',anchor:()=>[1.8,-.8,.7],axis:[0,.22,0],fallback:25,disabled:()=>!!source},
  ],{changed:item=>{if(!['coupled-view','coupled-speed','coupled-mic'].includes(item.id))invalidate();}});
  $('coupled-mic-position').onchange=()=>{
    setMicrophone(Number($('coupled-mic-position').value));
    scene.draw();
  };
  const cover=document.createElement('button');
  cover.type='button';cover.className='cavity-cover';
  scene.canvas.parentElement.append(cover);
  cover.onclick=()=>{
    if(running||cover.disabled)return;
    settings.cavity=settings.cavity==='open'?'covered':'open';
    invalidate();
    scene.draw();
  };
  scene.cavityControl={draw(){
    cover.textContent=settings.cavity==='open'?'Cover hole':'Open hole';
    cover.disabled=running||controls.disabled||Boolean(source);
    cover.hidden=!scene.cavityPoint;
    if(!scene.cavityPoint)return;
    const rect=scene.canvas.getBoundingClientRect();
    const point=scene.project(scene.cavityPoint);
    const x=point[0]*rect.width/scene.canvas.width,y=point[1]*rect.height/scene.canvas.height;
    cover.hidden=x<20||x>rect.width-20||y<15||y>rect.height-15;
    cover.style.left=x+'px';cover.style.top=y+'px';
  }};
  // Identifies a matched pluck: every setting except the hole state. Saved
  // takes carry the same key so open/covered comparisons survive reloads.
  function pluckKey(source=settings){
    const pluck={};for(const key of Object.keys(settings).sort())if(key!=='cavity')pluck[key]=source[key];
    return JSON.stringify(pluck);
  }
  recorder.takeMeta=r=>({cavity:r.cfg.cavity,pluck:pluckKey(r.cfg)});
  // The comparison follows the most recent pluck (live or saved), not the
  // current unplucked settings, and fills the other hole state from storage.
  const restoring=new Set();
  async function restoreComparisons(){
    await recorder.ready;
    if(comparisonKey===undefined){const newest=[...recorder.entries].reverse().find(e=>e.hasMic&&e.pluck);if(!newest)return;comparisonKey=newest.pluck;}
    const key=comparisonKey;
    for(const mode of ['open','covered']){
      if(comparisons.has(mode))continue;
      const entry=[...recorder.entries].reverse().find(e=>e.hasMic&&e.cavity===mode&&e.pluck===key);
      if(!entry||restoring.has(entry.id))continue;
      restoring.add(entry.id);
      try{const saved=await readTake(entry.id);if(comparisonKey===key&&!comparisons.has(mode)){comparisons.set(mode,saved.result);updateComparison();}}
      catch(error){console.error(error);}finally{restoring.delete(entry.id);}
    }
  }
  function recordComparison(r){
    const key=pluckKey(r.cfg);if(key!==comparisonKey){comparisons.clear();comparisonKey=key;}
    comparisons.set(r.cfg.cavity,r);updateComparison();
  }
  function updateComparison(){
    if(comparisons.size<2)queueMicrotask(()=>restoreComparisons());
    for(const mode of ['open','covered'])$('compare-'+mode).disabled=running||!comparisons.has(mode);
    const description=$('cavity-comparison');
    if(comparisons.size<2){
      const missing=comparisons.has('open')?'covered':comparisons.has('covered')?'open':null;
      description.textContent=missing?`Pluck again with the hole ${missing} for a matched comparison.`:'Record once with the hole open and once with it covered to compare.';
      return;
    }
    const peak=(values)=>values.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    const open=comparisons.get('open'),closed=comparisons.get('covered');
    const pressure=take=>take.micRecording?(take.micRecording.peak/(take.micRecording.parameters.gain*take.micRecording.parameters.sensitivity)).toFixed(3):'—';
    const number=take=>String(take.recording?.takeNumber??'').padStart(3,'0');
    description.textContent=`Same pluck · takes ${number(open)} (open) and ${number(closed)} (covered) · recorded ${microphoneLabel(open.micRecording?.distance??micDistance)}${open.micRecording?.distance!==closed.micRecording?.distance?' (mic moved between takes)':''}. Peak mic pressure: open ${pressure(open)} Pa, covered ${pressure(closed)} Pa. Peak hole flow: open ${(1000*peak(open.holeFlow)).toFixed(3)} L/s, covered 0 L/s.`;
  }
  const instrument=new StringHandling(scene,{
    get:()=>({tension:settings.tension,pluck:settings.pluck,amplitude:settings.amplitude}),
    change:patch=>{Object.assign(settings,patch);invalidate();},
    status:text=>$('coupled-status').textContent=text,
    release:async()=>{
      try{
        context ||= new AudioContext();
        context.resume().catch(()=>{});
      }catch{}
      const take=await run();
      if(!take||dirty||take!==result)return;
      if(context?.state==='running')await playPickup(true);
      else inspector.open(take,micDistance);
    },
  });
  function graphMicrophones(mics,cursor){
    const canvas=$('coupled-mic-wave'),ctx=canvas.getContext('2d');
    const {width,height}=canvas,left=50,right=width-18,center=height/2;
    const end=Math.min(mics[0].pressure.length,1+Math.round(.008*mics[0].sampleRate));
    let peak=0;
    for(const mic of mics)for(let i=0;i<end;i++)peak=Math.max(peak,Math.abs(mic.pressure[i]));
    ctx.fillStyle='#101e25';ctx.fillRect(0,0,width,height);
    ctx.font='17px sans-serif';ctx.textBaseline='middle';
    ctx.fillStyle='#a2bbc1';ctx.fillText('0 ms',left,height-13);ctx.fillText('8 ms',right-36,height-13);
    ctx.fillText(`±${(peak*1000).toFixed(1)} mPa`,left,15);
    ctx.strokeStyle='#526973';ctx.beginPath();ctx.moveTo(left,center);ctx.lineTo(right,center);ctx.stroke();
    const x=i=>left+(right-left)*i/Math.max(1,end-1);
    for(const [index,mic] of mics.entries()){
      const color=['#bda9f2','#79e3e6','#f1b879'][index];
      ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2;
      ctx.fillText(mic.distance===HOLE_MIC_DISTANCE?'Hole':mic.distance.toFixed(2)+' m',right-215+index*73,15);
      if(mic.firstSample>=0){
        const arrival=x(mic.firstSample);
        ctx.setLineDash([4,5]);ctx.beginPath();ctx.moveTo(arrival,31);ctx.lineTo(arrival,height-28);ctx.stroke();ctx.setLineDash([]);
      }
      ctx.beginPath();
      for(let i=0;i<end;i++){
        const y=center-mic.pressure[i]/(peak||1)*(center-37);
        if(i===0)ctx.moveTo(x(i),y);else ctx.lineTo(x(i),y);
      }
      ctx.stroke();
    }
    if(cursor){
      const px=x(cursor.sample),pressure=cursor.mic.pressure[cursor.sample];
      const y=center-pressure/(peak||1)*(center-37);
      ctx.strokeStyle='#e6e6d9';ctx.lineWidth=1;
      ctx.beginPath();ctx.moveTo(px,29);ctx.lineTo(px,height-28);ctx.stroke();
      ctx.fillStyle=pressure<0?RAREFACTION:COMPRESSION;
      ctx.beginPath();ctx.arc(px,y,4,0,Math.PI*2);ctx.fill();
    }
  }
  async function show(r){
    r.airMics??=MIC_DISTANCES.map(distance=>recordBoardPressure(r,distance));
    $('coupled-mic-results').replaceChildren(...r.airMics.map(mic=>{
      const row=document.createElement('tr');
      const first=mic.firstSample<0?'Silent':(1000*mic.firstSample/mic.sampleRate).toFixed(3)+' ms';
      for(const value of [microphoneLabel(mic.distance),(1000*mic.predictedArrival).toFixed(3)+' ms',first,mic.peak.toPrecision(3)+' Pa']){
        row.insertCell().textContent=value;
      }
      return row;
    }));
    graphMicrophones(r.airMics);
    r.micRecording=recordMicrophone(r.airMics.find(mic=>mic.distance===micDistance),recorder.number+1);
    await recorder.load(r);result=r;dirty=false;scene.preview=false;scene.setup=r.cfg;scene.setResult(r);$('coupled-time').max=r.frameCount-1;$('coupled-time').value=0;$('coupled-time-label').textContent='0.00 ms';for(const id of ['coupled-listen','coupled-wav','coupled-data','coupled-time','coupled-mic-listen','coupled-mic-wav'])$(id).disabled=false;
    recordComparison(r);
    const a=r.analysis,peak=r.boardDisplacement.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    $('coupled-metrics').innerHTML=`<span>Initial energy <b>${(a.initialEnergy*1000).toFixed(4)} mJ</b></span><span>Peak board share <b>${(a.peakPlateFraction*100).toFixed(3)}%</b></span><span>Balance error <b>${(a.relativeBalanceError*100).toFixed(4)}%</b></span><span>Dissipated <b>${(a.dissipatedFraction*100).toFixed(2)}%</b></span><span>Board peak <b>${(peak*1e6).toFixed(2)} µm</b></span>`;graph();
  }
  async function run(lossless=false,excitation='pluck'){
    // Release instantly for this check. A gradual release adds finger work to the energy balance.
    const options={...(lossless?{...settings,release:0,damping:0,stringLosses:false,plateDamping:0,lossFactor:0,holeRadiation:false,airLosses:false}:settings),excitation};invalidate();running=true;setBusy(true);recorder.computing();scene.draw();try{const r=await getSolver().runCoupled(options,p=>{scene.computeProgress=p;$('coupled-status').textContent=`Simulating string + board · ${Math.round(p*100)}%`;});await show(r);$('coupled-status').textContent=lossless?'Lossless energy check recorded':excitation==='knock'?'Knock recording ready':'Coupled recording ready';return r;}catch(e){recorder.failed();$('coupled-status').textContent='Coupled simulation failed: '+e.message;console.error(e);}finally{running=false;setBusy(false);updateComparison();scene.draw();}}
  scene.stopPressurePlayback=()=>{source?.stop();recorder.stopArchive();};
  recorder.stopLive=()=>{source?.stop();inspector.suspend();};
  recorder.onArchiveFinished=()=>inspector.resume();recorder.getSpeed=()=>speed;
  $('coupled-run').onclick=async()=>{
    const take=await run();
    if(take&&!dirty&&take===result)inspector.open(take,micDistance);
  };
  $('coupled-lossless').onclick=()=>run(true);
  // A knuckle knock on the top at the bridge, strings at rest.
  $('coupled-knock').onclick=async()=>{const take=await run(false,'knock');if(take&&!dirty&&take===result)inspector.open(take,micDistance);};
  function update(t){recorder.useLive(result);recorder.seek(t);scene.setTime(t);$('coupled-time').value=scene.frame;$('coupled-time-label').textContent=(t*1000).toFixed(2)+' ms';}
  $('coupled-time').oninput=()=>{source?.stop();inspector.suspend();update(Number($('coupled-time').value)*result.frameEvery/result.cfg.sampleRate);};
  async function playPickup(showPressure=false){
    if(source){source.stop();return;}
    if(dirty||running)return;
    inspector.suspend();
    const take=result,button=$('coupled-listen');
    recorder.useLive(take);
    button.disabled=true;
    try{
      context ||= new AudioContext();
      await context.resume();
      if(context.state!=='running')throw new Error('Allow sound for this site.');
      if(dirty||running||take!==result)return;
      const buffer=recordingBuffer(context,take.recording,recorder.trackEnabled);
      recorder.setPlaying(true);
      source=playScene(context,buffer,{speed,duration:take.cfg.duration,update,
        ended:stopped=>{
          source=undefined;
          recorder.setPlaying(false);
          recorder.seek(scene.time);
          button.textContent='▶ Play recorded take';
          if(!running)$('coupled-status').textContent=dirty?'Setup changed · pluck again to record':'Coupled playback finished';
          if(showPressure&&!stopped&&!dirty&&!running&&take===result)inspector.open(take,micDistance);
          else{inspector.resume();scene.draw();}
        }});
      button.textContent='■ Stop coupled playback';
      $('coupled-status').textContent='Playing recorded take';
      scene.draw();
    }catch(error){
      recorder.setPlaying(false);
      $('coupled-status').textContent='Playback failed: '+error.message;
      if(showPressure&&!dirty&&take===result)inspector.open(take,micDistance);
      else inspector.resume();
    }finally{button.disabled=dirty||running;}
  }
  $('coupled-listen').onclick=()=>playPickup();
  async function playMic(take,button,label,description){
    if(source){source.stop();return;}
    if(!take||running)return;
    button.disabled=true;
    try{
      recorder.stopArchive();
      inspector.suspend();
      context ||= new AudioContext();
      await context.resume();
      if(context.state!=='running')throw new Error('Allow sound for this site.');
      if(running)return;
      // Playback reads the recorded PCM track: mic → preamp → 16-bit converter.
      const track=take.micRecording;
      if(!track)throw new Error('This take has no recorded mic track. Pluck again to record one.');
      const mic=take.airMics.find(item=>item.distance===track.distance);
      const buffer=recordingBuffer(context,track);
      const previous={time:scene.time,signal:scene.signal,result:scene.result,setup:scene.setup,preview:scene.preview,microphoneDistance:scene.microphoneDistance};
      scene.listeningMic=mic;scene.microphoneDistance=track.distance;
      scene.signal={mode:'empty'};
      scene.preview=false;
      scene.setup=take.cfg;
      scene.setResult(take);
      source=playScene(context,buffer,{speed,duration:track.duration,
        update:t=>scene.setTime(t),
        ended:()=>{
          scene.listeningMic=undefined;source=undefined;
          button.textContent=label;
          $('coupled-status').textContent='Microphone playback finished';
          Object.assign(scene,previous);
          scene.draw();
          inspector.resume();
        }});
      button.textContent='■ Stop mic';
      $('coupled-status').textContent=`${description} · recorded ${microphoneLabel(track.distance)}`+(track.clipped?` · ${track.clipped} clipped samples`:'')+(track.distance!==micDistance?' · pluck again to record the new mic position':'');
      scene.draw();
    }catch(error){$('coupled-status').textContent=error.message;inspector.resume();}
    finally{
      if(button.id==='coupled-mic-listen')button.disabled=dirty||running;
      else updateComparison();
    }
  }
  $('coupled-mic-listen').onclick=()=>playMic(dirty?null:result,$('coupled-mic-listen'),
    micPlayLabel(micDistance),'Playing the soundboard microphone');
  for(const mode of ['open','covered']){
    const button=$('compare-'+mode),label=button.textContent;
    button.onclick=()=>playMic(comparisons.get(mode),button,label,`Playing the ${mode}-hole microphone`);
  }
  $('coupled-mic-wav').onclick=()=>{
    const track=result.micRecording;
    download(track.wav,`soundlab-mic-take-${String(track.takeNumber).padStart(3,'0')}-${track.distance.toFixed(2)}m.wav`,'audio/wav');
  };
  function download(content,name,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('coupled-wav').onclick=()=>download(result.recording.wav,`soundlab-piezo-take-${String(result.recording.takeNumber).padStart(3,'0')}.wav`,'audio/wav');
  $('coupled-data').onclick=()=>download(JSON.stringify({model:'Galerkin string + simply supported plate + elastic bridge',cfg:result.cfg,analysis:result.analysis,units:{displacement:'m',force:'N',energy:'J',voltage:'V',cavityPressure:'Pa',holeFlow:'m³/s'},cavityPressure:Array.from(result.cavityPressure),holeFlow:Array.from(result.holeFlow),recording:recordingMetadata(result.recording),displacement:Array.from(result.displacement),boardDisplacement:Array.from(result.boardDisplacement),forceOnBoard:Array.from(result.bridgeForce),forceOnString:Array.from(result.bridgeForce,x=>-x),energy:{string:Array.from(result.stringEnergy),board:Array.from(result.plateEnergy),bridge:Array.from(result.bridgeEnergy),total:Array.from(result.energy),dissipated:Array.from(result.dissipated)}},null,2),'soundlab-string-board.json','application/json');
  setMicrophone(micDistance);graph();scene.draw();return {scene,recorder,extraRunButtons:[$('coupled-knock'),$('coupled-mic-listen')],stop:()=>{source?.stop();recorder.stopArchive();inspector.close();},controls:{setDisabled:v=>{controls.setDisabled(v);instrument.setDisabled(v);$('coupled-mic-position').disabled=v;}},getResult:()=>result};
}

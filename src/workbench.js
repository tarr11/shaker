import {installPinchZoom} from './pinch-zoom.js';
import {recorderPoint} from './bench-camera.js';
// Existing experiment controllers own their physics and recordings. This shell
// gives their world objects one viewport and puts measurement tools in a drawer.
export function mountWorkbench(experiments){
  const app=document.querySelector('#app'),notes=document.querySelector('main');
  for(const node of [...notes.children]){if(node.matches('h1,.intro,main>.eyebrow,footer'))node.remove();}
  notes.className='bench-diagnostics-body';
  const shell=document.createElement('div');shell.className='bench-shell';
  shell.innerHTML=`<div class="bench-header"><label class="bench-setup-label">Setup <select aria-label="Workbench setup" id="bench-setup"><option value="coupled">String + soundboard</option><option value="string">Isolated string</option><option value="air">Air + microphones</option></select></label><button class="secondary" id="bench-measurements" aria-expanded="false" aria-controls="bench-diagnostics">Measurements</button><button class="secondary" id="bench-fullscreen" aria-label="Fill screen">⛶ <span>Fill screen</span></button></div>
  <div class="bench-body"><section class="bench-viewport" aria-label="3D acoustic workbench"><nav class="bench-camera" aria-label="Camera position"><button data-focus="bench" class="secondary" aria-pressed="true" title="Reset camera to show the entire bench">Whole bench</button><button data-focus="instrument" class="secondary">Instrument</button><button data-focus="bridge" class="secondary">Bridge</button><button data-focus="recorder" class="secondary">Recorder</button><button data-focus="airPoint" class="secondary" hidden>Microphones</button></nav><p class="rotate-hint">↔ Rotate your phone for a wider bench</p><div class="bench-stage"></div><p class="bench-help">Tap an object for a close-up · tap empty space to return</p></section><aside id="bench-diagnostics" class="bench-diagnostics" hidden><div class="drawer-heading"><h2>Measurements & model checks</h2><button class="secondary" id="bench-close-diagnostics" aria-label="Close measurements">×</button></div></aside></div>
  <footer class="bench-transport"><div class="bench-status-row"><span class="bench-state" role="status"></span><progress class="bench-write-progress" max="1" value="0" aria-label="Recording progress" hidden></progress></div><div class="bench-actions"></div><div class="bench-timelines"></div></footer>`;
  const menu=document.createElement('div');menu.className='bench-menu-panel';menu.id='bench-menu-panel';menu.hidden=true;
  const menuToggle=document.createElement('button');menuToggle.id='bench-menu-toggle';menuToggle.className='bench-menu-toggle secondary';menuToggle.textContent='☰';menuToggle.setAttribute('aria-label','Bench controls');menuToggle.setAttribute('aria-expanded','false');menuToggle.setAttribute('aria-controls',menu.id);
  const header=shell.querySelector('.bench-header'),fullscreen=shell.querySelector('#bench-fullscreen');
  const dock=document.createElement('div');dock.className='bench-dock';
  const runActions=document.createElement('div');runActions.className='bench-run-actions';
  const camera=shell.querySelector('.bench-camera');
  dock.append(runActions,camera);
  shell.append(dock,fullscreen);menu.append(header,shell.querySelector('.bench-transport'));shell.append(menu,menuToggle);
    function showMenu(open){
    menu.hidden=!open;
    menuToggle.setAttribute('aria-expanded',String(open));
  }
  menuToggle.onclick=()=>showMenu(menu.hidden);
  const meter=document.createElement('div');
  meter.className='bench-compute-meter';meter.hidden=true;
  meter.innerHTML='<span class="bench-meter-label" role="status"></span><progress max="1" aria-label="Compute progress"></progress>';
  shell.append(meter);
  const meterLabel=meter.querySelector('.bench-meter-label'),meterProgress=meter.querySelector('progress');
  const stage=shell.querySelector('.bench-stage'),actions=shell.querySelector('.bench-actions'),timelines=shell.querySelector('.bench-timelines');
  shell.querySelector('.bench-diagnostics').append(notes);app.replaceChildren(shell);document.body.classList.add('workbench');
  const gallery=location.pathname.endsWith('/experiments/bench/');
  const groups={};let active='coupled',busy=false;
  for(const [name,experiment] of Object.entries(experiments)){
    const {scene,recorder}=experiment;scene.bench=true;scene.focusOn('bench',false);
    const wrapper=scene.canvas.closest('.scene-object');stage.append(wrapper);wrapper.dataset.setup=name;wrapper.hidden=name!==active;
    installPinchZoom(scene,wrapper);
    const group=document.createElement('div');group.className='bench-action-group';group.dataset.setup=name;group.hidden=name!==active;
    const runButton=document.getElementById(experiment.run);
    const runs=document.createElement('div');
    runs.className='bench-run-group';runs.hidden=name!==active;
    runs.append(runButton);
    if(experiment.extraRunButtons)runs.append(...experiment.extraRunButtons);
    runActions.append(runs);
    if(recorder){
      group.append(recorder.element.querySelector('.tape-controls'));
      installRecorderControls(scene,recorder);
      const detailControl=scene.controls?.items.find(item=>item.id==='coupled-view');
      if(detailControl){const label=document.createElement('label');label.className='detail-scale';label.textContent='Close-up display motion ';const input=document.createElement('input');input.type='number';input.min=1;input.max=100;input.value=detailControl.get();input.setAttribute('aria-label','Close-up display motion percent');input.oninput=()=>scene.controls.set(detailControl,Number(input.value));label.append(input);document.querySelector('.bridge-detail').append(label);}
    }else group.append(document.getElementById('listen'),document.getElementById('wav'));
    actions.append(group);
    const time=document.getElementById(experiment.time).closest('.scrubber');time.dataset.setup=name;time.hidden=name!==active;timelines.append(time);
    groups[name]={wrapper,group,time,runs};
    scene.onFocus=focus=>{
      if(name!==active)return;
      const overview=focus==='bench'&&!scene.zoomedFromOverview;
      menuToggle.hidden=overview&&!gallery;
      if(menuToggle.hidden){showMenu(false);drawer(false);}
      for(const button of camera.querySelectorAll('button[data-focus]')){
        button.setAttribute('aria-pressed',String(button.dataset.focus===focus&&(focus!=='bench'||overview)));
        if(button.dataset.focus==='bench')button.textContent=overview?'Whole bench':'‹ Zoom out';
      }
    };
    scene.onDraw=()=>{if(name===active)updateStatus();};
    const status=document.getElementById(experiment.status);new MutationObserver(updateStatus).observe(status,{childList:true,characterData:true,subtree:true});
    if(recorder)new MutationObserver(updateStatus).observe(recorder.status,{childList:true,subtree:true,characterData:true});
  }
  function updateStatus(){
    const experiment=experiments[active],recorder=experiment.recorder,signal=experiment.scene.signal;
    const text=recorder&&['writing','playing'].includes(signal?.mode)?recorder.status.textContent:document.getElementById(experiment.status).textContent;
    const output=shell.querySelector('.bench-state');if(output.textContent!==text)output.textContent=text;
    const writing=signal?.mode==='writing';shell.classList.toggle('bench-recording',writing);
    const compute=experiment.scene.computeProgress;
    meter.hidden=!busy;
    if(busy){
      const label=writing?text:compute===null||compute===undefined?'Preparing simulation…':compute>=1?'Finishing simulation…':`Computing · ${Math.round(compute*100)}%`;
      if(meterLabel.textContent!==label)meterLabel.textContent=label;
      meterProgress.setAttribute('aria-label',writing?'WAV writing progress':'Compute progress');
      if(writing)meterProgress.value=recorder.written/recorder.take.samples;
      else if(compute===null||compute===undefined||compute>=1)meterProgress.removeAttribute('value');
      else meterProgress.value=compute;
    }
    const progress=shell.querySelector('.bench-write-progress');progress.hidden=!writing;progress.value=recorder?.take?recorder.written/recorder.take.samples:0;
  }
  function select(name){
    if(busy||!experiments[name])return;experiments[active].stop();active=name;
    for(const [key,group] of Object.entries(groups))for(const node of Object.values(group))node.hidden=key!==name;
    for(const node of notes.querySelectorAll('.coupled-experiment,.string-experiment,.workspace,.validation,.air-heading,:scope>.toolbar'))node.hidden=name==='coupled'?!node.matches('.coupled-experiment'):name==='string'?!node.matches('.string-experiment'):!node.matches('.workspace,.validation,.air-heading,.toolbar');
    camera.querySelector('[data-focus=airPoint]').hidden=name!=='air';
    camera.querySelector('[data-focus=bridge]').hidden=name!=='coupled';for(const focus of ['instrument','recorder'])camera.querySelector(`[data-focus=${focus}]`).hidden=name==='air';
    experiments[name].scene.onFocus(experiments[name].scene.focus);updateStatus();requestAnimationFrame(()=>experiments[name].scene.draw());
  }
  shell.querySelector('#bench-setup').onchange=e=>select(e.target.value);
  for(const button of camera.querySelectorAll('button[data-focus]'))button.onclick=()=>experiments[active].scene.focusOn(button.dataset.focus);
  function drawer(open){shell.querySelector('#bench-diagnostics').hidden=!open;shell.classList.toggle('diagnostics-open',open);shell.querySelector('#bench-measurements').setAttribute('aria-expanded',String(open));}
  shell.querySelector('#bench-measurements').onclick=()=>drawer(shell.querySelector('#bench-diagnostics').hidden);
  shell.querySelector('#bench-close-diagnostics').onclick=()=>drawer(false);
  shell.addEventListener('keydown',e=>{if(e.key==='Escape'){drawer(false);showMenu(false);}});
  shell.querySelector('#bench-fullscreen').onclick=async()=>{
    try{if(document.fullscreenElement){await document.exitFullscreen();return;}await shell.requestFullscreen();if(matchMedia('(pointer:coarse)').matches)await screen.orientation?.lock?.('landscape');}catch{/* Fullscreen/orientation may be unavailable; the bench still fits the viewport. */}
  };
  const setup=new URLSearchParams(location.search).get('setup');
  if(['string','air','coupled'].includes(setup)){
    active=setup;
    shell.querySelector('#bench-setup').value=setup;
    if(gallery){
      const back=document.createElement('a');
      back.href='../../#experiments';back.textContent='← Experiments';back.style.color='inherit';
      header.prepend(back);
    }
  }
  select(active);
  return {setBusy(value){busy=value;experiments[active].scene.computeProgress=null;shell.querySelector('#bench-setup').disabled=value;updateStatus();},get active(){return active;}};
}
function installRecorderControls(scene,recorder){
  const layer=document.createElement('div');layer.className='recorder-object-controls';scene.canvas.parentElement.append(layer);
  const controls=[{label:'▶ Play',aria:'Play or stop saved reel',point:recorderPoint([-285,201,-35]),run:()=>recorder.playReel().catch(e=>recorder.fail(e))},{label:'⏮ Rewind',aria:'Rewind saved reel',point:recorderPoint([265,201,-35]),run:()=>recorder.transport.querySelector('.tape-rewind').click()}];
  for(const control of controls){const button=document.createElement('button');button.className='recorder-world-button';button.type='button';button.textContent=control.label;button.setAttribute('aria-label',control.aria);button.onclick=control.run;layer.append(button);control.button=button;}
  scene.recorderControls={draw(){const rect=scene.canvas.getBoundingClientRect();for(const control of controls){const p=scene.project(control.point),x=p[0]*rect.width/scene.canvas.width,y=p[1]*rect.height/scene.canvas.height;control.button.style.left=x+'px';control.button.style.top=y+'px';control.button.hidden=x<20||x>rect.width-20||y<15||y>rect.height-15||Math.cos(scene.yaw)<0;control.button.disabled=recorder.writing||!recorder.take;}controls[0].button.textContent=recorder.playing?'■ Stop':'▶ Play';}};
}

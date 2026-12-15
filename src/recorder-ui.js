import {recordPickup,recordingBuffer,attachMicTrack,mixTracks} from './recording.js';
import {listTakes,readTake,writeTake,wavAudio} from './take-store.js';
import {TapeView} from './tape-view.js';
import {playScene} from './transport.js';
export class RecorderPanel{
  constructor(anchor,prefix,kind,scene){
    this.prefix=prefix;this.kind=kind;this.scene=scene;this.number=0;
    anchor.insertAdjacentHTML('afterend',`<section class="recorder-panel" id="${prefix}-recorder"><div class="recorder-heading"><h3>${kind==='piezo'?'Bridge force → piezo pickup → recorder':'String velocity → magnetic pickup → recorder'}</h3><span class="take-state" role="status">No take · pluck to record</span></div><div class="tape-monitor"><div class="write-banner"><strong>● RECORDING · WRITING WAV</strong><output class="write-count"></output><progress class="write-progress" max="1" value="0" aria-label="WAV samples written"></progress><span class="write-explanation"></span></div><canvas class="tape-view" width="1000" height="440" aria-label="3D reel-to-reel recorder: waveform tape moves under the write and read head. Drag or use arrow keys to orbit."></canvas></div><div class="tape-controls"><label>Saved reels <select class="tape-library" aria-label="Saved takes"><option>No saved takes</option></select></label><button class="tape-play secondary" disabled>▶ Play reel</button><span class="tape-tracks" role="group" aria-label="Tracks heard on playback"></span><button class="tape-rewind secondary" disabled>⏮ Rewind</button><button class="tape-download secondary" disabled>↓ Tape WAV</button><output class="tape-file"></output></div><p class="tape-caption note">Tape travels left to right. The head draws the stored PCM waveform onto the passing strip. Drag the recorder to orbit.</p><div class="signal-chain">${[['mechanical',kind==='piezo'?'Bridge force · N':'String velocity · m/s'],['voltage','Pickup output · V'],['pcm','Recorded samples · 16-bit PCM']].map(([id,label],i)=>`<div class="signal-stage"><span class="eyebrow">0${i+1} / ${label}</span><canvas data-stage="${id}" width="600" height="200" aria-label="${label} waveform"></canvas><output data-reading="${id}" aria-live="off">—</output></div>`).join('')}</div><p class="recorder-summary">A pickup creates voltage. The recorder applies a fixed ×4 preamp and samples a ±1 V input at 48 kHz. Playback and WAV contain exactly those stored PCM samples. Each reel is a WAV file saved in this browser, alongside its mechanical motion. Saved reels survive setup changes and page reloads. Download a WAV to keep a separate copy. Browser storage belongs to this address and can be cleared by the browser.</p><details><summary>Pickup and recorder model</summary><p>${kind==='piezo'?'Piezo: 300 pC/N charge sensitivity, 2 nF capacitance and 10 MΩ input resistance. A static hold settles to zero voltage; changes in force generate the signal.':'Magnetic: 1,000 coil turns, 50 µWb/m flux gradient, 6 kΩ coil resistance, 2 H inductance and a 1 MΩ recorder input. Motion induces voltage through Faraday’s law.'} These illustrative physical parameters are fixed. The sensor uses a weak-loading approximation; its estimated electrical energy is reported below. Preamp power is external. No automatic leveling or corrective EQ is applied.</p><p class="pickup-load"></p></details></section>`);
    this.element=document.getElementById(prefix+'-recorder');this.status=this.element.querySelector('.take-state');
    this.transport=this.element.querySelector('.tape-controls');this.tape=new TapeView(this.element.querySelector('.tape-view'));this.scene.recorder=this;this.library=this.element.querySelector('.tape-library');this.entries=[];this.clear();
    this.library.onchange=()=>this.openReel(this.library.value).catch(e=>this.fail(e));
    this.transport.querySelector('.tape-play').onclick=()=>this.playReel().catch(e=>this.fail(e));
    this.transport.querySelector('.tape-rewind').onclick=()=>{
      this.stopArchive();
      this.stopLive?.();
      this.seek(0);
      const current=this.scene.result?.recording;
      if(current&&current.takeNumber===this.take?.takeNumber&&!this.scene.preview)this.scene.setTime(0);
      else this.scene.draw();
    };
    this.transport.querySelector('.tape-download').onclick=()=>this.download();
    // Playback hears every enabled track; toggles persist across takes.
    this.trackEnabled=[true,true];
    this.ready=this.restore().catch(e=>this.fail(e));
  }
  fail(error){this.status.textContent='Recorder: '+error.message;console.error(error);}
  async restore(){
    this.entries=await listTakes(this.kind);this.number=Math.max(0,...this.entries.map(t=>t.takeNumber));this.refreshLibrary();
    if(this.entries.length&&!this.take&&!this.writing)await this.openReel(this.entries.at(-1).id);
  }
  refreshLibrary(){
    this.library.replaceChildren();
    for(const entry of this.entries){const option=document.createElement('option');option.value=entry.id;option.textContent=`Take ${String(entry.takeNumber).padStart(3,'0')} · ${entry.duration.toFixed(2)} s · ${new Date(entry.created).toLocaleString()}`;this.library.append(option);}
    if(!this.entries.length){const option=document.createElement('option');option.textContent='No saved takes';option.value='';this.library.append(option);}
    this.library.disabled=this.writing||!this.entries.length;
  }
  buttons(){for(const button of this.transport.querySelectorAll('button'))button.disabled=this.writing||!this.take;this.library.disabled=this.writing||!this.entries.length;}
  clear(){
    this.stopArchive();this.playing=false;
    if(this.take){this.setPlaying(false);this.status.textContent+=' · saved reel retained';return;}
    this.status.textContent='No current take · pluck to record';this.scene.signal={mode:'empty'};
    for(const canvas of this.element.querySelectorAll('[data-stage]')){const ctx=canvas.getContext('2d');ctx.fillStyle='#101e25';ctx.fillRect(0,0,canvas.width,canvas.height);}
    for(const out of this.element.querySelectorAll('output'))out.textContent='—';this.element.querySelector('.pickup-load').textContent='';
  }
  failed(){this.element.classList.remove('is-writing');this.writing=false;this.buttons();if(this.take){this.setPlaying(false);this.seek(0);}}
  computing(){this.stopArchive();this.writing=true;this.buttons();this.status.textContent='Computing motion · waiting for pickup signal';this.scene.signal={mode:'computing'};}
  async load(result){
    await this.ready;this.saveError=undefined;this.writing=true;this.buttons();
    const take=recordPickup(result,this.kind,++this.number);if(result.micRecording)attachMicTrack(take,result.micRecording);result.recording=take;this.display(result);this.written=0;
    this.scene.preview=undefined;this.scene.setup=result.cfg;this.scene.setResult(result);
    this.element.classList.add('is-writing');this.element.querySelector('.write-explanation').textContent=`${take.duration.toFixed(2)} s take · offline motion and file writing shown over 4 s`;
    try{
      const entry=await writeTake(result,end=>{
        this.written=end;this.element.querySelector('.write-count').textContent=`${Math.round(end/take.samples*100)}% · ${end.toLocaleString()} / ${take.samples.toLocaleString()} samples`;
        this.element.querySelector('.write-progress').value=end/take.samples;this.status.textContent=`Writing take ${String(take.takeNumber).padStart(3,'0')} · ${end.toLocaleString()} / ${take.samples.toLocaleString()} samples`;
        this.seek(end/take.sampleRate);this.transport.querySelector('.tape-file').textContent=`${(44+end*2).toLocaleString()} bytes written`;this.scene.setTime(end/take.sampleRate);
      },{durationMs:4000,meta:this.takeMeta?.(result)||{}});
      this.entry=entry;this.entries.push(entry);this.refreshLibrary();this.library.value=entry.id;
      this.transport.querySelector('.tape-file').textContent=`${this.filename()} · ${entry.bytes.toLocaleString()} bytes · saved in browser`;
    }catch(error){
      this.entry=undefined;this.transport.querySelector('.tape-file').textContent='Save failed · download WAV to keep this take';this.saveError=error.message;
    }finally{this.element.classList.remove('is-writing');this.writing=false;this.written=take.samples;this.setPlaying(false);this.seek(0);this.buttons();}
    return take;
  }
  display(result){
    this.take=result.recording;this.savedResult=result;const t=this.take;this.written=this.writing?0:t.samples;
    const initial=result.analysis?.initialEnergy??result.initialEnergy;
    this.element.querySelector('.pickup-load').textContent=`Estimated passive pickup energy ${(t.loadEnergy*1e9).toFixed(3)} nJ${initial>0?` (${(t.loadEnergy/initial*100).toPrecision(3)}% of initial mechanical energy)`:''}. Active preamp energy is not included in the mechanical ledger.`;
    this.renderTracks();
    this.paths={};this.prepare('mechanical',t.mechanicalInput);this.prepare('voltage',t.voltage);this.prepare('pcm',t.audio,1);this.setPlaying(false);this.seek(0);
  }
  renderTracks(){
    const group=this.transport.querySelector('.tape-tracks'),tracks=this.take?.tracks;group.replaceChildren();group.hidden=!tracks;if(!tracks)return;
    tracks.forEach((track,c)=>{
      const button=document.createElement('button');button.type='button';button.className='secondary tape-track';button.dataset.track=String(c+1);
      const sync=()=>{button.setAttribute('aria-pressed',String(this.trackEnabled[c]));button.textContent=`${this.trackEnabled[c]?'●':'○'} T${c+1} ${track.name}${track.clipped?' · clipped':''}`;};
      button.onclick=()=>{this.trackEnabled[c]=!this.trackEnabled[c];sync();this.onTracksChanged?.();};
      sync();group.append(button);
    });
  }
  useLive(result){this.selection=undefined;this.stopArchive();if(this.savedResult!==result){this.display(result);this.entry=this.entries.find(e=>e.takeNumber===result.recording.takeNumber);if(this.entry){this.library.value=this.entry.id;this.transport.querySelector('.tape-file').textContent=`${this.filename()} · ${this.entry.bytes.toLocaleString()} bytes · saved in browser`;}}}
  async openReel(id){
    if(!id||this.writing)return;this.stopArchive();this.stopLive?.();const selection=this.selection=Symbol();
    const saved=await readTake(id);if(this.selection!==selection||this.writing)return;
    this.saveError=undefined;this.entry=this.entries.find(e=>e.id===id);saved.result.recording.wav=saved.wav;this.display(saved.result);this.buttons();
    this.library.value=id;this.transport.querySelector('.tape-file').textContent=`${this.filename()} · ${saved.wav.byteLength.toLocaleString()} bytes · saved in browser`;this.buttons();this.scene.draw();
  }
  filename(){return `soundlab-${this.kind}-take-${String(this.take.takeNumber).padStart(3,'0')}.wav`;}
  download(){if(!this.take)return;const url=URL.createObjectURL(new Blob([this.take.wav],{type:'audio/wav'})),a=document.createElement('a');a.href=url;a.download=this.filename();a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  stopArchive(){
    this.replayGeneration=(this.replayGeneration||0)+1;
    if(this.archiveSource){const source=this.archiveSource;this.archiveSource=undefined;source.stop();}
    this.finishArchive?.();
  }
  async playReel(){
    if(this.writing||!this.take)return;if(this.playing&&!this.archiveSource){this.stopLive?.();return;}if(this.archiveSource){this.stopArchive();return;}
    this.stopLive?.();const generation=this.replayGeneration=(this.replayGeneration||0)+1;this.context ||= new AudioContext();await this.context.resume();
    if(this.context.state!=='running')throw new Error('Allow sound for this site.');
    const saved=this.entry?await readTake(this.entry.id):{result:this.savedResult,wav:this.take.wav};
    if(generation!==this.replayGeneration||this.writing)return;
    const offset=this.position>=this.take.duration?0:Math.max(0,this.position||0);this.display(saved.result);const take=this.take,pcm=wavAudio(saved.wav),start=Math.floor(offset*pcm.sampleRate);this.seek(offset);
    // Playback reads the WAV bytes, rather than re-running the pickup or instrument.
    const mixed=pcm.channels.length>1?mixTracks(pcm.channels.map(audio=>({audio})),this.trackEnabled):pcm.audio;
    const buffer=recordingBuffer(this.context,{...take,tracks:undefined,sampleRate:pcm.sampleRate,audio:mixed.subarray(start),samples:pcm.samples-start});
    const scene=this.scene,previous={result:scene.result,setup:scene.setup,preview:scene.preview,time:scene.time};
    scene.preview=undefined;scene.setup=saved.result.cfg;scene.setResult(saved.result);this.setPlaying(true);
    const button=this.transport.querySelector('.tape-play');button.textContent='■ Stop reel';
    this.element.querySelector('.tape-caption').textContent='Playing saved tape and its original mechanical motion. Instrument controls still describe your current setup.';
    this.finishArchive=()=>{
      this.finishArchive=undefined;Object.assign(scene,previous);this.setPlaying(false);this.seek(this.position||0);scene.draw();button.textContent='▶ Play reel';
      this.element.querySelector('.tape-caption').textContent='Tape travels left to right. The head draws the stored PCM waveform onto the passing strip. Drag the recorder to orbit.';
    };
    this.archiveSource=playScene(this.context,buffer,{speed:this.getSpeed?.()||1,duration:take.duration-offset,update:t=>{this.seek(offset+t);scene.setTime(offset+t);},ended:()=>{if(generation!==this.replayGeneration)return;this.archiveSource=undefined;this.seek(take.duration);this.finishArchive?.();this.onArchiveFinished?.();}});
  }
  prepare(stage,values,fixedScale){
    const canvas=this.element.querySelector(`[data-stage=${stage}]`),cache=document.createElement('canvas');cache.width=canvas.width;cache.height=canvas.height;const ctx=cache.getContext('2d'),w=cache.width,h=cache.height;
    let peak=0;for(const x of values)peak=Math.max(peak,Math.abs(x));const scale=fixedScale||Math.max(peak*1.12,1e-9);
    ctx.fillStyle='#101e25';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#ffffff20';ctx.beginPath();ctx.moveTo(18,h/2);ctx.lineTo(w-18,h/2);ctx.stroke();
    ctx.strokeStyle=stage==='mechanical'?'#73d6d0':stage==='voltage'?'#e1bb80':'#a9d6ae';ctx.lineWidth=1;ctx.beginPath();
    for(let x=18;x<w-18;x++){const from=Math.floor((x-18)/(w-36)*values.length),to=Math.max(from+1,Math.floor((x-17)/(w-36)*values.length));let lo=0,hi=0;for(let i=from;i<Math.min(values.length,to);i++){lo=Math.min(lo,values[i]);hi=Math.max(hi,values[i]);}ctx.moveTo(x,h/2-lo/scale*(h/2-23));ctx.lineTo(x,h/2-hi/scale*(h/2-23));}ctx.stroke();ctx.fillStyle='#93aab2';ctx.font='20px sans-serif';ctx.fillText('±'+scale.toPrecision(3)+(stage==='pcm'?' FS':stage==='voltage'?' V':this.kind==='piezo'?' N':' m/s'),18,16);ctx.fillText('0',18,h-6);ctx.fillText(this.take.duration.toFixed(2)+' s',w-55,h-6);this.paths[stage]=cache;
  }
  setPlaying(value){this.playing=value;if(!this.take)return;const t=this.take;this.status.textContent=`${value?'Playing':'Recorded'} take ${String(t.takeNumber).padStart(3,'0')} · ${t.samples.toLocaleString()} samples · 48 kHz / 16-bit / mono${t.clipped?` · ${t.clipped} clipped samples`:''}${this.saveError?' · NOT SAVED: '+this.saveError:''}`;}
  seek(seconds){
    if(!this.take)return;this.position=seconds;const t=this.take,i=Math.min(t.samples-1,Math.max(0,Math.floor(seconds*t.sampleRate)));this.tape.set(t,Math.min(t.samples,Math.max(0,Math.floor(seconds*t.sampleRate))),this.written,this.writing?'writing':this.playing?'playing':'ready');this.element.dataset.sample=String(i);this.element.dataset.take=String(t.takeNumber);
    for(const stage of ['mechanical','voltage','pcm']){const canvas=this.element.querySelector(`[data-stage=${stage}]`),ctx=canvas.getContext('2d');ctx.fillStyle='#101e25';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.save();
      if(this.writing){ctx.beginPath();ctx.rect(0,0,18+this.written/t.samples*(canvas.width-36),canvas.height);ctx.clip();}
      ctx.drawImage(this.paths[stage],0,0);ctx.restore();const x=18+i/Math.max(1,t.samples-1)*(canvas.width-36);ctx.strokeStyle='#f0e0b8';ctx.beginPath();ctx.moveTo(x,20);ctx.lineTo(x,canvas.height-20);ctx.stroke();}
    this.element.querySelector('[data-reading=mechanical]').textContent=t.mechanicalInput[i].toPrecision(4)+(this.kind==='piezo'?' N':' m/s');this.element.querySelector('[data-reading=voltage]').textContent=(t.voltage[i]*1000).toFixed(3)+' mV';this.element.querySelector('[data-reading=pcm]').textContent=`${t.codes[i]} / 32768 · ADC input ${(t.inputVoltage[i]*1000).toFixed(3)} mV`;
    this.scene.signal={mode:this.writing?'writing':this.playing?'playing':'ready',kind:this.kind,take:t.takeNumber,voltage:t.voltage[i],adc:t.audio[i],sample:i};
  }
}

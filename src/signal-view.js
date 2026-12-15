import {drawTapeGeometry,RECORDER_CABLE_END,MIC_CABLE_END} from './tape-view.js';
import {recorderPoint,RECORDER_CENTER} from './bench-camera.js';
import {drawBox} from './bridge-view.js';
export function drawSignalHardware(scene){
  const {ctx}=scene,project=p=>scene.project(p),coupled=scene.kind==='coupled',signal=scene.signal||{mode:'empty'};
  const sensor=coupled?(scene.piezoPoint||[.7,-.35,0]):[-1.65+3.3*.37,-.32,0];
  if(!coupled){
    drawBox(ctx,project,sensor,[.36,.12,.26],['#395a65','#517e87','#294750']);
    for(let i=0;i<6;i++){const x=sensor[0]-.13+i*.05;scene.line([[x,sensor[1]-.055,-.13],[x,sensor[1]+.065,-.13],[x,sensor[1]+.065,.13],[x,sensor[1]-.055,.13]],'#cdb588',1);}
    scene.marker([sensor[0],sensor[1]+.09,0],'Magnetic pickup','#8bcdd6');
  }
  if(scene.bench){
    const input=recorderPoint(RECORDER_CABLE_END),end=[sensor[0]+.1,sensor[1],sensor[2]-.12];
    const wire=Array.from({length:65},(_,i)=>{const t=i/64;return end.map((v,k)=>(1-t)*(1-t)*v+2*t*(1-t)*[1.8,-.82,-.4][k]+t*t*input[k]);});
    scene.pickupCable=wire;
    const recorder=scene.recorder;
    const inputLevel=drawPickupSignal(scene,wire,signal,recorder?.take);

    // Mic cable: from the stand's base along the floor to the recorder's mic input.
    const micBase=coupled&&scene.microphoneStandBase;
    if(micBase){
      const jack=recorderPoint(MIC_CABLE_END),mid=[jack[0],-.85,micBase[2]-.4];
      const micWire=Array.from({length:49},(_,i)=>{const t=i/48;return micBase.map((v,k)=>(1-t)*(1-t)*v+2*t*(1-t)*mid[k]+t*t*jack[k]);});
      scene.line(micWire,'#3d3550',6);scene.line(micWire,'#b9a6e0',2.5);
    }
    const front=project(recorderPoint([0,0,-30]))[2]<project(recorderPoint([0,0,30]))[2];
    drawTapeGeometry(ctx,p=>project(recorderPoint(p)),{take:signal.mode==='computing'?undefined:recorder?.take,sample:recorder?.take?Math.min(recorder.take.samples,Math.round((recorder.position||0)*recorder.take.sampleRate)):0,written:recorder?.written||0,mode:signal.mode,inputLevel,micInput:!!micBase},front);
    const p=project([RECORDER_CENTER[0],RECORDER_CENTER[1]+.85,RECORDER_CENTER[2]]);
    ctx.fillStyle=signal.mode==='writing'?'#ffb18d':'#c6d5d8';ctx.font='12px sans-serif';ctx.fillText(signal.mode==='writing'?'● RECORDING · WRITING WAV':signal.mode==='playing'?'▶ RECORDED TAPE · PLAYING':'REEL RECORDER · click to inspect',p[0]-90,p[1]);
    return;
  }
  const recorder=coupled?[.15,-.65,1.45]:[1.45,-.65,.95],input=[recorder[0]-.28,recorder[1],recorder[2]],end=[sensor[0]+.1,sensor[1]+.01,sensor[2]+.25];
  const wire=Array.from({length:33},(_,i)=>{const t=i/32;return end.map((v,k)=>(1-t)*(1-t)*v+2*t*(1-t)*[1.2,-.8,.75][k]+t*t*input[k]);});
  scene.line(wire,'#172c34',6);scene.line(wire,'#6aa4bb',2);
  drawBox(ctx,project,recorder,[.7,.3,.4],['#243e4a','#45616a','#304a53']);
  const front=recorder[2]+.205;
  scene.line([[recorder[0]-.22,recorder[1]+.05,front],[recorder[0]+.22,recorder[1]+.05,front]],'#8edcce',2);
  for(const offset of [-.16,.16]){
    const center=[recorder[0]+offset,recorder[1]+.035,front+.01],angle=(signal.sample||0)/15000;
    scene.line(Array.from({length:33},(_,i)=>[center[0]+.095*Math.cos(i/32*Math.PI*2),center[1]+.095*Math.sin(i/32*Math.PI*2),center[2]]),'#b1c5ca',2);
    for(let j=0;j<3;j++){const a=angle+j*Math.PI*2/3;scene.line([center,[center[0]+.085*Math.cos(a),center[1]+.085*Math.sin(a),center[2]]],'#c3b38e',2);}
  }
  const meter=Math.min(.4,Math.abs(signal.adc||0)*.4);
  scene.line([[recorder[0]-.2,recorder[1]-.105,front],[recorder[0]-.2+meter,recorder[1]-.105,front]],'#eacb8f',5);
  const p=project([recorder[0],recorder[1]+.2,front]);ctx.fillStyle='#accbd0';ctx.font='12px sans-serif';const label=signal.mode==='playing'?`RECORDER · PLAY ${signal.take}`:signal.mode==='writing'?`RECORDER · WRITE ${signal.take}`:signal.mode==='computing'?'RECORDER · SIM':signal.take?`RECORDER · TAKE ${signal.take}`:'RECORDER';ctx.fillText(label,Math.max(5,Math.min(scene.canvas.width-ctx.measureText(label).width-5,p[0]-45)),p[1]);
}

// The glow shows the recent peak magnitude of the pickup voltage.
function drawPickupSignal(scene,wire,signal,take){
  const {ctx,canvas}=scene;
  const writing=signal.mode==='writing';
  let peak=0;
  if(writing&&take){
    const end=Math.min(scene.recorder.written,take.voltage.length);
    const start=Math.max(0,end-Math.round(take.sampleRate*.025));
    for(let i=start;i<end;i++)peak=Math.max(peak,Math.abs(take.voltage[i]));
  }
  // One display gain for both pickups, with a short envelope to show
  // audio-rate voltage changes on a screen.
  const level=peak/(peak+.04);
  scene.line(wire,'#10232b',9);
  if(level>0){
    scene.line(wire,`rgba(84,211,249,${level*.32})`,22);
    scene.line(wire,`rgba(114,230,255,${level*.85})`,12);
  }
  scene.line(wire,'#7fb9d1',3);
  if(level>0)scene.line(wire,`rgba(235,255,255,${level})`,4);
  for(const point of [wire[0],wire.at(-2)]){
    const [x,y]=scene.project(point);
    ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);
    ctx.fillStyle=writing?'#d7f9ff':'#8ecada';ctx.fill();
  }
  if(scene.focus!=='bench'&&scene.focus!=='cable')return level;
  const [x,y]=scene.project(wire[41]);
  const caption=writing?`Pickup voltage · ${(peak*1000).toFixed(1)} mV peak`:
    signal.mode==='playing'?'Playback reads the saved WAV':scene.focus==='cable'?'Pickup voltage reaches the recorder input':'Pickup voltage cable · tap to inspect';
  ctx.font='11px sans-serif';
  const width=ctx.measureText(caption).width+14;
  const left=Math.max(6,Math.min(canvas.width-width-6,x-width/2));
  ctx.fillStyle='#10232bf5';ctx.fillRect(left,y+16,width,21);
  ctx.fillStyle='#c7ecf2';ctx.fillText(caption,left+7,y+30);
  return level;
}

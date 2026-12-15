import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timelineTime,playScene} from '../src/transport.js';
test('audio timeline maps silence, each repeated pulse, and the tail to simulation time',()=>{
  const starts=[.35,1.1,1.85],duration=.0044;
  for(const t of [-1,0,.3])assert.equal(timelineTime(t,starts,duration),0);
  for(const start of starts)assert.ok(Math.abs(timelineTime(start+.002,starts,duration)-.002)<1e-12);
  assert.equal(timelineTime(.8,starts,duration),duration);
  assert.equal(timelineTime(2.1,starts,duration),duration);
});
test('speed scales the shared audio buffer timeline, including lead-in',()=>{
  for(const speed of [1,.25,.1,.01]){
    const wallTime=(.35+.012)/speed;
    assert.ok(Math.abs(timelineTime(wallTime*speed,[.35],1)-.012)<1e-12);
  }
});

test('stop cancels the visual timeline and ends once before a rewind can start',()=>{
  const oldRAF=globalThis.requestAnimationFrame,oldCancel=globalThis.cancelAnimationFrame;let cancelled,ended=0,stopped=false;
  globalThis.requestAnimationFrame=()=>17;globalThis.cancelAnimationFrame=id=>cancelled=id;
  const source={playbackRate:{},connect(){},disconnect(){},start(){},stop(){stopped=true;}};
  const context={currentTime:1,createBufferSource:()=>source};
  try{const playback=playScene(context,{}, {duration:1,update(){},ended:wasStopped=>{assert.equal(wasStopped,true);ended++;}});playback.stop();assert.equal(stopped,true);assert.equal(cancelled,17);assert.equal(ended,1);source.onended();playback.stop();assert.equal(ended,1);}
  finally{globalThis.requestAnimationFrame=oldRAF;globalThis.cancelAnimationFrame=oldCancel;}
});

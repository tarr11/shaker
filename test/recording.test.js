import {test} from 'node:test';import assert from 'node:assert/strict';
import {recordMicrophone,MICROPHONE,PIEZO,MAGNETIC,piezoVoltage,magneticVoltage,quantize,pcmWav} from '../src/recording.js';
test('a held piezo has no DC output; a constant force ramp follows the RC equation',()=>{
  const fs=48000,n=4800,slope=10,force=Float32Array.from({length:n},(_,i)=>2+slope*i/fs),v=piezoVoltage(force,fs),tau=PIEZO.inputResistance*PIEZO.capacitance;
  const time=(n-1)/fs,expected=PIEZO.chargeSensitivity*PIEZO.inputResistance*slope*(1-Math.exp(-time/tau));
  assert.ok(Math.abs(v.voltage.at(-1)/expected-1)<1e-5);assert.ok(piezoVoltage(new Float32Array(n).fill(2),fs).voltage.every(x=>x===0));assert.equal(v.voltage[0],0);
});
test('magnetic pickup follows Faraday and the loaded coil RL step response',()=>{
  const fs=48000,n=100,v=magneticVoltage(new Float32Array(n).fill(1),fs),R=MAGNETIC.coilResistance+MAGNETIC.inputResistance,e=-MAGNETIC.turns*MAGNETIC.fluxGradient;
  assert.ok(Math.abs(v.emf[10]-e)<1e-8);const expected=e*MAGNETIC.inputResistance/R*(1-Math.exp(-(n-1)/fs*R/MAGNETIC.inductance));assert.ok(Math.abs(v.voltage.at(-1)-expected)<1e-8);
});
test('recorder preserves a fixed voltage scale and reports saturation without normalization',()=>{
  const a=quantize(new Float32Array([0,.125,-.125,1,-1]),{gain:4,fullScale:1});assert.deepEqual([...a.codes],[0,16384,-16384,32767,-32768]);assert.equal(a.clipped,2);assert.equal(a.audio[1],.5);
  const b=quantize(new Float32Array([.01,.02]),{gain:4,fullScale:1});assert.equal(b.codes[1],Math.round(.02*4*32768));
});
test('PCM WAV bytes and playback values represent exactly the recorded samples',()=>{
  const a=quantize(new Float32Array([.0123,-.0456,.0789])),wav=pcmWav(a.codes,48000),v=new DataView(wav);assert.equal(v.getUint16(20,true),1);assert.equal(v.getUint16(22,true),1);assert.equal(v.getUint32(24,true),48000);assert.equal(v.getUint16(34,true),16);
  for(let i=0;i<a.codes.length;i++){assert.equal(v.getInt16(44+2*i,true),a.codes[i]);assert.equal(v.getInt16(44+2*i,true)/32768,a.audio[i]);}
});
test('mic track converts pressure through a fixed 10 mV/Pa capsule and ×12.5 preamp into 16-bit PCM',()=>{
  const pressure=Float32Array.from([0,1,-2,4,8.5,-9]);
  const t=recordMicrophone({pressure,distance:.25,sampleRate:48000},7);
  assert.equal(t.kind,'mic');assert.equal(t.takeNumber,7);assert.equal(t.distance,.25);
  assert.equal(MICROPHONE.gain*MICROPHONE.sensitivity*8,MICROPHONE.fullScale);
  assert.equal(t.codes[1],Math.round(1/8*32768));assert.equal(t.codes[2],Math.round(-2/8*32768));
  assert.equal(t.clipped,2);assert.equal(t.codes[4],32767);assert.equal(t.codes[5],-32768);
  const v=new DataView(t.wav);assert.equal(v.getUint16(34,true),16);assert.equal(v.getInt16(44+2*3,true),t.codes[3]);
  t.audio.forEach((x,i)=>assert.equal(x,t.codes[i]/32768));
});

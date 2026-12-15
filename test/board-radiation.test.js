import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AIR_DENSITY,SOUND_SPEED,createPressureVolume,recordBoardPressure} from '../src/board-radiation.js';

test('board pressure is causal and its steady value matches a direct Rayleigh sum',()=>{
  const cfg={sampleRate:48000,samples:256,plateModes:1,plateLength:.48,plateWidth:.36,plateMass:.25};
  const result={cfg,plateAcceleration:new Float32Array(cfg.samples).fill(1)};
  const cells=25;
  const recordings=[.25,.5].map(distance=>recordBoardPressure(result,distance,cells));
  for(const mic of recordings){
    assert.ok(mic.firstSample/cfg.sampleRate>=mic.distance/SOUND_SPEED);
    assert.ok(mic.firstSample/cfg.sampleRate-mic.distance/SOUND_SPEED<1/cfg.sampleRate);
    assert.ok(mic.pressure.slice(0,mic.firstSample).every(value=>value===0));
    let expected=0;
    for(let i=0;i<cells;i++)for(let j=0;j<cells;j++){
      const u=(i+.5)/cells,v=(j+.5)/cells;
      const r=Math.hypot((u-.5)*cfg.plateLength,(v-.5)*cfg.plateWidth,mic.distance);
      expected+=Math.sin(Math.PI*u)*Math.sin(Math.PI*v)/r;
    }
    expected*=AIR_DENSITY*cfg.plateLength*cfg.plateWidth/(cells*cells*2*Math.PI*Math.sqrt(cfg.plateMass));
    assert.ok(Math.abs(mic.pressure.at(-1)-expected)<1e-8);
  }
  const [near,far]=recordings;
  assert.ok(far.firstSample>near.firstSample);
  assert.ok(far.peak<near.peak);
});

test('volume and microphone agree at both capsule positions during the wavefront',()=>{
  const cfg={sampleRate:48000,samples:1500,plateModes:2,plateLength:.48,plateWidth:.36,plateMass:.12};
  const plateAcceleration=Float32Array.from({length:cfg.samples*4},(_,i)=>Math.sin(i*.11));
  const result={cfg,plateAcceleration};
  const volume=createPressureVolume(result);
  const microphones=[.25,.5].map(distance=>recordBoardPressure(result,distance));
  const sameHeight=z=>volume.points.findIndex(([x,y,depth])=>x===0&&y===.25&&Math.abs(depth-z)<1e-9);
  const centered=sameHeight(0),offAxis=sameHeight(.45);
  assert.ok(centered>=0&&offAxis>=0);
  const arrival=volume.frame(microphones[0].firstSample+8);
  assert.notEqual(arrival[centered],0);
  assert.equal(arrival[offAxis],0);
  for(const mic of microphones){
    const center=volume.points.findIndex(([x,y,z])=>Math.abs(x)<1e-9&&Math.abs(y-mic.distance)<1e-9&&Math.abs(z)<1e-9);
    assert.ok(center>=0);
    for(const sample of [0,mic.firstSample-1,mic.firstSample,mic.firstSample+7,110,800,825,1200,175]){
      const value=volume.frame(sample)[center];
      assert.ok(Math.abs(value-mic.pressure[sample])<1e-7);
    }
  }
});

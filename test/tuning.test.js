import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TUNER,tuningState,turnsForTension,boundedTurns} from '../src/tuning.js';
import {stringConfig,measuredFrequency} from '../src/string-physics.js';
import {coupledConfig} from '../src/coupled-physics.js';
import {Scene} from '../src/scene.js';
test('key rotation winds the geared post and tension follows axial strain',()=>{
  const a=tuningState(0),b=tuningState(1);
  assert.equal(a.tension,0);assert.equal(b.postTurns,1/18);
  assert.ok(Math.abs(b.takeup-2*Math.PI*.002/18)<1e-14);
  assert.ok(Math.abs(b.tension-TUNER.young*b.area*b.extension/b.naturalLength)<1e-9);
  for(const tension of [20,72,120])assert.ok(Math.abs(tuningState(turnsForTension(tension)).tension-tension)<1e-9);
  assert.ok(Math.abs(tuningState(boundedTurns(-1e6)).tension-20)<1e-9);
  assert.ok(Math.abs(tuningState(boundedTurns(1e6)).tension-120)<1e-9);
});
test('3D string-plane picking reverses perspective projection after orbit and zoom',()=>{
  for(const yaw of [-1,.4,1])for(const pitch of [-.8,.32,.9]){
    const scene=Object.create(Scene.prototype);Object.assign(scene,{kind:'string',yaw,pitch,zoom:.85,canvas:{width:900,height:500,getBoundingClientRect:()=>({left:35,top:80,width:450,height:250})}});
    for(const point of [[-.9,.4,0],[.6,-.2,0]]){
      const screen=scene.project(point),world=scene.unprojectPlane(35+screen[0]/2,80+screen[1]/2);
      assert.ok(world);point.forEach((x,i)=>assert.ok(Math.abs(x-world[i])<1e-10));
    }
  }
});
test('signed plucks and unexcited strings are valid physical states',()=>{
  assert.equal(stringConfig({amplitude:-.001}).amplitude,-.001);assert.equal(coupledConfig({amplitude:-.001}).amplitude,-.001);
  assert.equal(stringConfig({amplitude:0}).amplitude,0);assert.equal(coupledConfig({amplitude:0}).amplitude,0);
  assert.equal(measuredFrequency(new Float32Array(480),48000),0);
  assert.throws(()=>stringConfig({amplitude:NaN}));assert.throws(()=>coupledConfig({amplitude:NaN}));
});

test('bench picking includes camera translation and a nonzero recorder plane',()=>{
  for(const target of [[1.05,.05,.25],[3.35,.14,.35],[.7,-.12,0]])for(const yaw of [-.7,.12,.8]){
    const scene=Object.create(Scene.prototype);Object.assign(scene,{bench:true,kind:'coupled',target,yaw,pitch:.32,zoom:2.2,canvas:{width:844,height:270,getBoundingClientRect:()=>({left:10,top:50,width:844,height:270})}});
    for(const point of [[-.9,.4,0],[3.2,.4,.35]]){const p=scene.project(point),actual=scene.unprojectPlane(p[0]+10,p[1]+50,point[2]);assert.ok(actual);point.forEach((x,i)=>assert.ok(Math.abs(x-actual[i])<1e-10));}
  }
});

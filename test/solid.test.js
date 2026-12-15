import test from 'node:test';import assert from 'node:assert/strict';
import {solidModes,blockVoxels,voxelise} from '../src/solid-fem.js';

const steel={young:200e9,poisson:.29,density:7850};

test('a free steel bar bends at the pitches beam theory gives',()=>{
  const s=solidModes(blockVoxels(40,2,2,.005),steel,{count:6}),theory=[4.730,7.853].map(b=>b*b/(2*Math.PI*.04)*Math.sqrt(steel.young*1e-4/(12*steel.density)));
  assert.ok(Math.abs(s.mass-.157)<1e-3);
  // Each bending mode comes twice (two directions); a thick bar sits 1–3% below thin-beam theory.
  assert.ok(Math.abs(s.modes[0].hz/theory[0]-1)<.02,`${s.modes[0].hz} vs ${theory[0]}`);assert.ok(Math.abs(s.modes[1].hz/s.modes[0].hz-1)<1e-3);
  assert.ok(Math.abs(s.modes[2].hz/theory[1]-1)<.04,`${s.modes[2].hz} vs ${theory[1]}`);
});

test('a plate one cube thick still bends correctly',()=>{
  // Free square steel plate 100×100×5 mm: lowest mode 13.47/(2πa²)·√(D/ρh) for ν = 0.3; ν = 0.29 here.
  const s=solidModes(blockVoxels(20,20,1,.005),steel,{count:3}),D=steel.young*.005**3/(12*(1-steel.poisson**2)),f=13.47/(2*Math.PI*.01)*Math.sqrt(D/(steel.density*.005));
  assert.ok(Math.abs(s.modes[0].hz/f-1)<.03,`${s.modes[0].hz} vs ${f}`);
});

test('a closed surface is filled with the right volume',()=>{
  // A 30×20×10 mm box as 12 triangles, cut into 4 mm cubes that do not line up with its faces.
  const c=[[0,0,0],[.03,0,0],[.03,.02,0],[0,.02,0],[0,0,.01],[.03,0,.01],[.03,.02,.01],[0,.02,.01]],q=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,4,7,3]],t=[];
  for(const [a,b,d,e] of q)t.push(...c[a],...c[b],...c[d],...c[a],...c[d],...c[e]);
  const v=voxelise(Float64Array.from(t),.004,{sub:4}),vol=v.fill.reduce((x,y)=>x+y,0)*.004**3;
  assert.ok(Math.abs(vol/6e-6-1)<.08,`${vol}`);
});

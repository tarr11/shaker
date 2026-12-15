import test from 'node:test';import assert from 'node:assert/strict';
import {shellModes} from '../src/shell-fem.js';import {revolveMesh,PROPS} from '../src/props.js';import {buildObject,strike} from '../src/impact.js';

test('shell elements give the textbook modes of a free square plate within 1.5%',()=>{
  const N=16,a=.3,h=.003,E=70e9,nu=.3,rho=2700,nodes=[],quads=[];
  for(let j=0;j<=N;j++)for(let i=0;i<=N;i++)nodes.push(i*a/N,j*a/N,0);
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){const k=j*(N+1)+i;quads.push(k,k+1,k+N+2,k+N+1);}
  const r=shellModes({nodes:Float64Array.from(nodes),quads:Int32Array.from(quads),thickness:h},{young:E,poisson:nu,density:rho},{count:5,irregularity:0});
  const k=Math.sqrt(E*h**3/(12*(1-nu*nu))/(rho*h))/(2*Math.PI*a*a);
  [13.47,19.60,24.27,34.80,34.80].forEach((l,i)=>assert.ok(Math.abs(r.modes[i].hz/(l*k)-1)<.015,`mode ${i}: ${r.modes[i].hz} vs ${l*k}`));
});

test('shell elements give the bending modes of a free cylinder (Rayleigh) within 1.5%',()=>{
  const R=.05,h=.002,E=200e9,nu=.29,rho=7850,D=E*h**3/(12*(1-nu*nu));
  const r=shellModes(revolveMesh({profile:[[R,0],[R,.2]],around:32,thickness:h}),{young:E,poisson:nu,density:rho},{count:6,irregularity:0});
  const ray=n=>Math.sqrt(D/(rho*h*R**4)*n*n*(n*n-1)**2/(n*n+1))/(2*Math.PI);
  assert.ok(Math.abs(r.modes[0].hz/ray(2)-1)<.015,`n=2: ${r.modes[0].hz} vs ${ray(2)}`);
  assert.ok(r.modes.some(m=>Math.abs(m.hz/ray(3)-1)<.02),'n=3 present');
});

test('striking a mug: a harder striker makes a shorter contact and a brighter, louder sound',()=>{
  const mug=buildObject(PROPS.mug),point=[.04,0,.095];
  const soft=strike(mug,{point,striker:{material:'knuckle',radius:.012,mass:.06},speed:.8,seconds:.3});
  const hard=strike(mug,{point,striker:{material:'steel',radius:.004,mass:.02},speed:.8,seconds:.3});
  const harder=strike(mug,{point,striker:{material:'steel',radius:.004,mass:.02},speed:2,seconds:.3});
  const peak=a=>a.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
  assert.ok(mug.modes.length>10&&mug.modes[0].hz>1000&&mug.modes[0].hz<4000,`first mode ${mug.modes[0].hz}`);
  assert.ok(hard.contactMs<soft.contactMs/3,`${hard.contactMs} vs ${soft.contactMs}`);
  assert.ok(peak(hard.audio)>3*peak(soft.audio));assert.ok(peak(harder.audio)>1.5*peak(hard.audio));
  assert.ok(soft.audio.every(Number.isFinite));
  // the ring dies away
  const rms=(a,s,e)=>{let q=0;for(let i=s;i<e;i++)q+=a[i]*a[i];return Math.sqrt(q/(e-s));};
  assert.ok(rms(hard.audio,12000,14400)<.05*rms(hard.audio,0,2400));
});

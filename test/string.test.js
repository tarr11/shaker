import {pinnedEquilibrium} from '../src/string-contact.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stringConfig, pluckShape, modalDisplacement, measuredFrequency} from '../src/string-physics.js';
test('string speed, pitch and stability follow physical properties',()=>{
  for(const segments of [60,120,240]) {
    const c=stringConfig({segments}),high=stringConfig({tension:4*c.tension/3});
    assert.ok(c.lambda2+4*c.bendingLambda2<=.81);assert.equal(c.samples,48000);
    assert.ok(Math.abs(c.speed**2-c.tension/c.density)<1e-9);
    assert.ok(Math.abs(high.fundamental/c.fundamental-Math.sqrt(4/3))<1e-12);
  }
  assert.throws(()=>stringConfig({pluck:0}));assert.throws(()=>stringConfig({tension:-1}));
});
test('held finite-contact solution converges to the continuum reference and releases from rest',()=>{
  const c=stringConfig();
  assert.equal(pluckShape(0,c),0);assert.equal(pluckShape(c.length,c),0);
  assert.equal(pluckShape(c.pluck*c.length,c),c.amplitude);
  const errors=[];
  for(const segments of [60,120,240]){const cfg=stringConfig({segments});let difference=0,norm=0;for(let i=1;i<100;i++){const x=i/100*cfg.length,a=pluckShape(x,cfg),b=modalDisplacement(x,0,cfg);difference+=(a-b)**2;norm+=b*b;}errors.push(Math.sqrt(difference/norm));}
  assert.ok(errors[1]<errors[0]&&errors[2]<errors[1]&&errors[2]<.001);
  for(const x of [.1,.37,.73].map(a=>a*c.length))assert.ok(Math.abs((modalDisplacement(x,1e-8,c)-modalDisplacement(x,-1e-8,c))/2e-8)<1e-7);
  for(const t of [0,.001,.01])assert.ok(Math.abs(modalDisplacement(c.length,t,c))<1e-16);
});
test('modal reference satisfies the damped string PDE',()=>{
  const c=stringConfig(),x=.3,t=.003,h=1e-5,k=1e-7;
  const u=(x,t)=>modalDisplacement(x,t,c,1),center=u(x,t);
  const tt=(u(x,t+k)-2*center+u(x,t-k))/(k*k);
  const tx=(u(x,t+k)-u(x,t-k))/(2*k);
  const xx=(u(x+h,t)-2*center+u(x-h,t))/(h*h);
  assert.ok(Math.abs((tt+2*c.damping*tx-c.speed*c.speed*xx+c.bendingRigidity/c.density*(Math.PI/c.length)**4*center)/tt)<1e-6);
});
test('pitch measurement finds a spectral peak without a target frequency',()=>{
  const rate=48000,f=327.1759;
  const samples=Float32Array.from({length:rate},(_,i)=>Math.exp(-i/rate)*(.7*Math.sin(2*Math.PI*f*i/rate)+.2*Math.sin(4*Math.PI*f*i/rate)));
  assert.ok(Math.abs(measuredFrequency(samples,rate)-f)<.01);
});

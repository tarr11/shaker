import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config, C, SIGMA, exactPressure, wav } from '../src/physics.js';
test('analytic radial pulse satisfies initial conditions, symmetry and wave equation', () => {
  for (const r of [0, .1, .48, .96]) {
    assert.ok(Math.abs(exactPressure(r, 0) - Math.exp(-r*r/(2*SIGMA*SIGMA))) < 1e-12);
    assert.equal(exactPressure(r, .001), exactPressure(r, -.001));
  }
  const r=.7,t=.0012,h=1e-5,k=1e-8,p=exactPressure(r,t);
  const drr=(exactPressure(r+h,t)-2*p+exactPressure(r-h,t))/(h*h);
  const dr=(exactPressure(r+h,t)-exactPressure(r-h,t))/(2*h);
  const dtt=(exactPressure(r,t+k)-2*p+exactPressure(r,t-k))/(k*k);
  assert.ok(Math.abs(dtt-C*C*(drr+2*dr/r))/Math.abs(dtt)<1e-5);
  assert.ok(Math.abs(exactPressure(1e-7,t)-exactPressure(0,t)) < 1e-8);
});
test('all supported grids satisfy the 3D CFL bound and keep wall returns outside recording', () => {
  for (const n of [64,96,128]) {
    const cfg=config(n);
    assert.ok(C*cfg.dt/cfg.dx < 1/Math.sqrt(3));
    // Account for 6 sigma of the source tail, nearest wall and furthest mic.
    const earliestReturn=(cfg.length-.96-6*SIGMA)/C;
    assert.ok(cfg.steps*cfg.dt<earliestReturn);
    assert.equal(cfg.sampleRate,Math.round(cfg.sampleRate));
  }
});
test('float WAV preserves raw pressure samples, channels and physical sample rate', () => {
  const samples=new Float32Array([.02,-.12,.03,.09]);
  const buffer=wav(samples,16503),v=new DataView(buffer);
  assert.equal(v.getUint16(20,true),3);
  assert.equal(v.getUint16(22,true),2);
  assert.equal(v.getUint32(24,true),16503);
  assert.deepEqual(new Float32Array(buffer,44),samples);
});

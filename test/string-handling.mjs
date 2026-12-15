import {selectSetup,measurements} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');await page.waitForFunction(()=>window.soundlab?.ready());
  const peg=page.locator('[data-setup=coupled] [data-action="tune"]'),grip=page.locator('[data-setup=coupled] [data-action="pluck"]'),canvas=page.locator('#coupled-scene');
  assert.equal(await page.locator('[data-control="coupled-tension"],[data-control="coupled-pluck"],[data-control="coupled-pull"]').count(),0);
  await peg.scrollIntoViewIfNeeded();const box=await peg.boundingBox(),rect=await canvas.boundingBox(),cx=rect.x+Number(await peg.getAttribute('data-center-x')),cy=rect.y+Number(await peg.getAttribute('data-center-y')),x=box.x+box.width/2,y=box.y+box.height/2,r=Math.hypot(x-cx,y-cy),angle=Math.atan2(y-cy,x-cx),turns=Number(await peg.getAttribute('data-turns'));
  const yaw=await canvas.getAttribute('data-yaw');await page.mouse.move(x,y);await page.mouse.down();for(let i=1;i<=32;i++)await page.mouse.move(cx+r*Math.cos(angle+2*Math.PI*i/32),cy+r*Math.sin(angle+2*Math.PI*i/32));await page.mouse.up();
  const tuning=await page.evaluate(async()=>{const {tuningState}=await import('/src/tuning.js');const p=document.querySelector('[data-setup=coupled] [data-action=tune]'),turns=Number(p.dataset.turns);return {turns,actual:Number(p.dataset.tension),expected:tuningState(turns).tension};});
  assert.ok(Math.abs(tuning.turns-turns-1)<1e-6);assert.ok(Math.abs(tuning.actual-tuning.expected)<1e-9);assert.equal(await canvas.getAttribute('data-yaw'),yaw);
  const b=await grip.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+30,b.y+b.height/2-30,{steps:12});
  const held={pluck:Number(await grip.getAttribute('data-pluck')),amplitude:Number(await grip.getAttribute('data-amplitude'))};assert.ok(held.pluck>.2);assert.ok(held.amplitude>.001);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing recorded take',{},{timeout:180000});await page.waitForFunction(()=>Number(document.querySelector('#coupled-scene').dataset.time)>.05);
  const cfg=await page.evaluate(()=>window.soundlab.coupledResult().cfg);assert.ok(Math.abs(cfg.tension-tuning.actual)<1e-9);assert.ok(Math.abs(cfg.pluck-held.pluck)<1e-9);assert.ok(Math.abs(cfg.amplitude-held.amplitude)<1e-9);await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled playback finished');
  // Signed and zero excitation exercise the actual shaders, not just input code.
  const polarity=await page.evaluate(async()=>{
    const options={duration:.02,stringModes:8,plateModes:2};const a=await window.soundlab.runCoupled(options),b=await window.soundlab.runCoupled({...options,amplitude:-.001}),zero=await window.soundlab.runCoupled({...options,amplitude:0}),stringZero=await window.soundlab.runString({duration:.01,amplitude:0});
    return {opposite:a.displacement.every((x,i)=>x===-b.displacement[i])&&a.boardDisplacement.every((x,i)=>x===-b.boardDisplacement[i]),sameEnergy:a.energy.every((x,i)=>x===b.energy[i]),zero:zero.energy.every(x=>x===0)&&zero.analysis.relativeBalanceError===0,stringZero:stringZero.displacement.every(x=>x===0)&&stringZero.analysis.frequency===0&&stringZero.analysis.relativeError===0};
  });assert.ok(polarity.opposite&&polarity.sameEnergy&&polarity.zero&&polarity.stringZero);
  await mkdir('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/handling-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await peg.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'test-artifacts/handling-mobile.png',fullPage:true});
  await grip.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');assert.match(await page.locator('#coupled-status').textContent(),/cancelled/);
  assert.deepEqual(errors,[]);console.log('Actual circular peg winding, physical tension, 3D string pull, automatic release/audio/animation, signed and zero GPU states, cancellation and mobile layout passed.');
}finally{await browser.close();}

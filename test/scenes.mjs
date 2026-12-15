import {selectSetup,measurements} from './bench-helpers.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');
  await page.waitForFunction(()=>window.soundlab?.ready());await selectSetup(page,'string');await measurements(page);
  await page.evaluate(()=>{const original=AudioContext.prototype.createBufferSource;AudioContext.prototype.createBufferSource=function(){const source=original.call(this);window.sceneAudio={source,context:this};const originalStart=source.start.bind(source);source.start=when=>{window.sceneAudio.start=when;originalStart(when);};return source;};});
  await page.click('#string-run');
  await page.waitForFunction(()=>document.querySelector('#string-status').textContent==='String recording ready',{},{timeout:120000});
  await page.locator('[data-control="string-speed"]').focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  await page.click('#string-listen');
  await page.waitForFunction(()=>Number(document.querySelector('#string-shape').dataset.time)>.05);
  const sync=await page.evaluate(()=>{
    const {source,context}=window.sceneAudio,stamp=context.getOutputTimestamp();
    const rendered=Number(document.querySelector('#string-shape').dataset.time);
    return {rate:source.playbackRate.value,rendered,frame:Number(document.querySelector('#string-shape').dataset.frame),expected:Math.max(0,(stamp.contextTime-window.sceneAudio.start)*source.playbackRate.value-.35),clock:stamp.contextTime,disabled:document.querySelector('#string-speed').disabled};
  });
  assert.equal(sync.rate,.25);assert.ok(sync.frame>0);assert.ok(sync.disabled);assert.ok(Math.abs(sync.rendered-sync.expected)<.02,`Audio/visual drift: ${JSON.stringify(sync)}`);
  await page.click('#string-listen');
  await page.waitForFunction(()=>document.querySelector('#string-status').textContent==='String playback stopped');
  await page.locator('#string-time').fill('1200');await page.locator('#string-time').dispatchEvent('input');
  const frame=await page.locator('#string-shape').getAttribute('data-frame');assert.equal(frame,'1200');
  // Change camera framing at the same simulation time.
  const canvas=page.locator('#string-shape'),before=await canvas.screenshot();
  await page.locator('.bench-camera button[data-focus=instrument]').click();
  await page.waitForTimeout(450);
  const after=await canvas.screenshot();assert.ok(!before.equals(after));assert.equal(await canvas.getAttribute('data-frame'),frame);
  await selectSetup(page,'air');await page.click('#run');await page.waitForFunction(()=>document.querySelector('#status').textContent==='Recording ready',{},{timeout:120000});
  assert.ok(await page.evaluate(()=>window.soundlab.getResult().volumeFrames.some(x=>Math.abs(x)>.01)));
  await page.locator('.bench-camera button[data-focus=airPoint]').click();
  await page.locator('[data-control="air-speed"]').focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
  await page.click('#animate');
  await page.waitForFunction(()=>document.querySelector('#listen').textContent==='■ Stop listening');
  assert.equal(await page.evaluate(()=>window.sceneAudio.source.playbackRate.value),Math.fround(.1));
  await page.waitForFunction(()=>{const t=Number(document.querySelector('#field').dataset.time);return t>.0001&&t<.0043;},{},{timeout:10000});
  await page.click('#listen');await page.waitForFunction(()=>document.querySelector('#listen').textContent==='▶ Listen · stereo');
  await page.locator('#time').fill('20');await page.locator('#time').dispatchEvent('input');
  assert.equal(await page.locator('#field').getAttribute('data-frame'),'20');
  const field=page.locator('#field');await field.focus();const oldYaw=await field.getAttribute('data-yaw');await page.keyboard.press('ArrowRight');assert.equal(await field.getAttribute('data-yaw'),oldYaw);
  await mkdir('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/scenes-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'test-artifacts/scenes-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);console.log('Camera framing, scrubbing, shared audio/visual speed, animated playback and stop checks passed.',sync);
}finally{await browser.close();}

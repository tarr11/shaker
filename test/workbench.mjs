import {benchMenu,measurements,selectSetup} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5174');await page.waitForFunction(()=>window.soundlab?.ready());await mkdir('test-artifacts',{recursive:true});
 async function fits(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight));}
 await fits();assert.equal(await page.locator('.bench-stage canvas:visible').count(),1);assert.equal(await page.locator('.tape-monitor:visible').count(),0);
 assert.equal(await page.locator('#bench-menu-toggle').isVisible(),false);
 await page.screenshot({path:'test-artifacts/workbench-desktop.png'});
 // The exposed center of the cable on the desktop overview opens its 3D view.
 await page.locator('#coupled-scene').tap({position:{x:744,y:552}});
 assert.equal(await page.locator('#coupled-scene').getAttribute('data-focus'),'cable');
 assert.equal(await page.locator('#bench-menu-toggle').isVisible(),true);
 await page.waitForTimeout(450);
 await benchMenu(page);
 await page.locator('#coupled-scene').tap({position:{x:30,y:30}});
 assert.equal(await page.locator('#bench-menu-panel').isVisible(),false);
 assert.equal(await page.locator('#bench-menu-toggle').isVisible(),false);
 await page.waitForTimeout(450);
 await page.locator('[data-setup=coupled] .grip-target').tap();
 assert.equal(await page.locator('#coupled-scene').getAttribute('data-focus'),'instrument');
 assert.equal(await page.evaluate(()=>window.soundlab.coupledResult()),undefined);
 await page.locator('#coupled-scene').tap({position:{x:30,y:30}});
 await page.waitForTimeout(450);
 assert.equal(await page.locator('#coupled-scene').getAttribute('data-focus'),'bench');
 await page.click('.bench-camera button[data-focus=recorder]');await page.waitForTimeout(450);assert.equal(await page.locator('#coupled-scene').getAttribute('data-focus'),'recorder');await page.screenshot({path:'test-artifacts/workbench-recorder.png'});
 // A background drag leaves the selected camera angle in place.
 const scene=page.locator('#coupled-scene');
 assert.ok(Number(await scene.getAttribute('data-pitch'))<0);
 const yaw=await scene.getAttribute('data-yaw'),pitch=await scene.getAttribute('data-pitch');
 await page.mouse.move(30,30);await page.mouse.down();await page.mouse.move(105,70,{steps:4});await page.mouse.up();
 assert.equal(await scene.getAttribute('data-yaw'),yaw);assert.equal(await scene.getAttribute('data-pitch'),pitch);
 await scene.tap({position:{x:30,y:30}});await page.waitForTimeout(450);
 assert.equal(await scene.getAttribute('data-focus'),'bench');
 assert.ok(Number(await scene.getAttribute('data-pitch'))<0);
 await measurements(page);assert.equal(await page.locator('#bench-diagnostics').isVisible(),true);assert.equal(await scene.isVisible(),true);await page.click('#bench-close-diagnostics');await scene.tap({position:{x:30,y:30}});await page.waitForTimeout(450);
 await page.setViewportSize({width:844,height:390});await fits();await page.waitForTimeout(100);await page.screenshot({path:'test-artifacts/workbench-landscape.png'});
 // Record from the landscape bench; the world recorder, not a floating canvas, writes.
 await page.click('#coupled-run');
 assert.equal(await page.locator('.bench-compute-meter').isVisible(),true);
 await page.waitForFunction(()=>{const p=document.querySelector('.bench-compute-meter progress');return p.getAttribute('aria-label')==='Compute progress'&&p.value>0&&p.value<1;},{},{timeout:180000});
 await page.waitForFunction(()=>document.querySelector('.bench-shell').classList.contains('bench-recording'),{},{timeout:180000});
 assert.equal(await page.locator('.tape-monitor:visible').count(),0);assert.match(await page.locator('.bench-meter-label').textContent(),/Writing take/);assert.equal(await page.locator('#bench-setup').isEnabled(),false);
 await page.waitForFunction(()=>{
   const {time,airSample,airPoints}=document.querySelector('#coupled-scene').dataset;
   return Number(time)>.1&&Number(airSample)>4800&&Number(airPoints)>0;
 });await page.screenshot({path:'test-artifacts/workbench-recording.png'});
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled recording ready',{},{timeout:180000});
 assert.equal(await page.locator('.bench-compute-meter').isVisible(),false);
 const microphone=await page.evaluate(()=>{
   const {airMics,plateAcceleration,cfg}=window.soundlab.coupledResult();
   return {modeSamples:plateAcceleration.length,cfg,measurements:airMics.map(({distance,firstSample,peak,pressure})=>({
     distance,firstSample,peak,silentBefore:pressure.slice(0,firstSample).every(sample=>sample===0),
   }))};
 });
 assert.equal(microphone.modeSamples,microphone.cfg.samples*microphone.cfg.plateModes**2);
 const [hole,near,far]=microphone.measurements;
 assert.equal(hole.distance,.05);assert.ok(hole.firstSample<near.firstSample&&hole.peak>0);
 for(const mic of [near,far]){
   assert.ok(mic.silentBefore&&mic.peak>0);
   assert.ok(Math.abs(mic.firstSample/48000-mic.distance/343)<1/48000);
 }
 assert.ok(far.firstSample>near.firstSample);console.log('Soundboard microphone:',microphone.measurements);
 const inspection=page.locator('#coupled-pressure-timeline'),scrub=inspection.getByRole('slider');
 assert.equal(await page.locator('.bench-viewport .object-handle:visible').count(),0);
 assert.equal(await page.locator('.bench-viewport #coupled-pressure-timeline').count(),0);
 assert.equal(await inspection.isVisible(),false);
 assert.ok(Number(await scene.getAttribute('data-time'))>0);
 await page.screenshot({path:'test-artifacts/workbench-pressure.png'});
 await measurements(page);
 assert.equal(await inspection.isVisible(),true);
 await scrub.fill('66');
 const readout=inspection.locator('.pressure-readout');
 assert.equal(await readout.getAttribute('data-sample'),'66');
 const readings=await page.evaluate(()=>window.soundlab.coupledResult().airMics.filter(m=>m.distance>=.25).map(m=>m.pressure[66]));
 assert.notEqual(readings[0],0);assert.equal(readings[1],0);
 assert.equal(Number(await readout.getAttribute('data-pressure')),readings[0]);
 const micHeight=page.locator('[data-control=coupled-mic]');
 assert.equal(await micHeight.isVisible(),true);
 await micHeight.focus();await page.keyboard.press('End');
 assert.equal(Number(await readout.getAttribute('data-pressure')),readings[1]);
 await scene.tap({position:{x:30,y:30}});
 assert.equal(await inspection.isVisible(),false);
 assert.equal(await page.locator('.bench-viewport .object-handle:visible').count(),0);
 assert.equal(await page.getByRole('button',{name:'Air pressure',exact:true}).count(),0);

 await page.evaluate(()=>{const original=AudioContext.prototype.createBufferSource;AudioContext.prototype.createBufferSource=function(){return window.benchSource=original.call(this);};});
 await page.click('#coupled-mic-listen');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing the soundboard microphone');
 assert.ok(await page.evaluate(()=>{
   const mic=window.soundlab.coupledResult().airMics.find(m=>m.distance===.5),audio=window.benchSource.buffer.getChannelData(0);
   return mic.pressure.every((p,i)=>audio[16800+i]===p/8);
 }));
 const during=await page.waitForFunction(()=>{
   const {airSample,airPoints}=document.querySelector('#coupled-scene').dataset;
   return +airSample>1600&&+airPoints>0&&+airSample;
 });
 const previousAirSample=await during.jsonValue();
 await page.waitForFunction(previous=>{
   const {airSample,airPoints}=document.querySelector('#coupled-scene').dataset;
   return +airSample>previous&&+airPoints>0;
 },previousAirSample);
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Microphone playback finished');


 await benchMenu(page);await page.click('.bench-action-group[data-setup=coupled] .tape-play');await page.waitForFunction(()=>document.querySelector('.bench-state').textContent.startsWith('Playing take'));
 assert.ok(await page.evaluate(()=>{const t=window.soundlab.coupledResult().recording,b=window.benchSource.buffer;return t.audio.every((v,i)=>b.getChannelData(0)[16800+i]===v);}));
 await page.waitForFunction(()=>Number(document.querySelector('#coupled-scene').dataset.time)>.1);await page.click('.bench-action-group[data-setup=coupled] .tape-rewind');assert.equal(await scene.getAttribute('data-time'),'0');await benchMenu(page,false);
 // Inspecting by clicking actual world geometry uses the translated camera's ray.
 if(!process.env.SOUNDLAB_URL?.startsWith('https:')){const hit=await page.evaluate(async()=>{const {recorderPoint}=await import('/src/bench-camera.js');const {Scene}=await import('/src/scene.js');const canvas=document.querySelector('#coupled-scene'),r=canvas.getBoundingClientRect();const camera=Object.create(Scene.prototype);Object.assign(camera,{bench:true,kind:'coupled',canvas,target:[1.05,-.1,.25],yaw:.12,pitch:-.48,zoom:1});const p=camera.project(recorderPoint([0,-40,0]));return {x:r.left+p[0],y:r.top+p[1]};});
 await page.mouse.click(hit.x,hit.y);await page.waitForTimeout(450);assert.equal(await scene.getAttribute('data-focus'),'recorder');}
 // Cover the physical opening and repeat the same pluck for the A/B readout.
 await page.locator('.bench-camera button[data-focus=bench]').click();
 await page.getByRole('button',{name:'Cover hole',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Open hole',exact:true}).isVisible(),true);
 await page.click('#coupled-run');
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled recording ready',{},{timeout:180000});
 const sealed=await page.evaluate(()=>{
   const take=window.soundlab.coupledResult();
   return {mode:take.cfg.cavity,zeroFlow:take.holeFlow.every(value=>value===0),
     peak:take.cavityPressure.reduce((p,x)=>Math.max(p,Math.abs(x)),0),balance:take.analysis.relativeBalanceError};
 });
 assert.equal(sealed.mode,'covered');assert.ok(sealed.zeroFlow&&sealed.peak>0&&sealed.balance<.005);
 await measurements(page);
 await page.selectOption('#coupled-mic-position','0.05');
 assert.match(await page.locator('#cavity-comparison').textContent(),/5 cm above hole.*covered 0 L\/s/);
 assert.match(await page.locator('#coupled-mic-listen').textContent(),/Hole mic/);
 await page.click('#compare-open');
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing the open-hole microphone');
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Microphone playback finished');
 await page.click('#compare-covered');
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing the covered-hole microphone');
 assert.ok(await page.evaluate(()=>{
   const mic=window.soundlab.coupledResult().airMics.find(m=>m.distance===.05);
   return mic.pressure.every((p,i)=>window.benchSource.buffer.getChannelData(0)[16800+i]===p/8);
 }));
 await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Microphone playback finished');
 await measurements(page,false);
 // Physical tuning remains editable after moving the camera.
 await page.click('.bench-camera button[data-focus=instrument]');await page.waitForTimeout(450);const peg=page.locator('[data-setup=coupled] .peg-target'),before=Number(await peg.getAttribute('data-tension'));await peg.focus();await page.keyboard.press('ArrowUp');assert.ok(Number(await peg.getAttribute('data-tension'))>before);
 assert.equal(await page.locator('.bench-action-group[data-setup=coupled] .tape-play').isEnabled(),true);
 await selectSetup(page,'string');assert.equal(await page.locator('#string-shape').isVisible(),true);assert.equal(await scene.isVisible(),false);
 await selectSetup(page,'air');assert.equal(await page.locator('#field').isVisible(),true);assert.equal(await page.locator('.bench-camera button[data-focus=recorder]').isVisible(),false);
 await selectSetup(page,'coupled');await page.click('.bench-camera button[data-focus=bench]');await page.waitForTimeout(450);await page.setViewportSize({width:390,height:844});await fits();await page.screenshot({path:'test-artifacts/workbench-portrait.png'});
 // Durable reel restores into the same bench after reload.
 await page.reload();await page.waitForFunction(()=>window.soundlab?.ready());await page.waitForFunction(()=>document.querySelector('.bench-action-group[data-setup=coupled] .tape-play').disabled===false);await fits();
 assert.deepEqual(errors,[]);console.log('One-screen 3D bench, camera inspection/picking, world-space controls, landscape recording, exact WAV playback, saved reels, setup switching and portrait fit passed.');
}finally{await browser.close();}

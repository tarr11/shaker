import {measurements,benchMenu} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');await page.waitForFunction(()=>window.soundlab?.ready());await measurements(page);
  const mechanics=await page.evaluate(async()=>{
    const base={release:0,stringLosses:false,lossFactor:0,holeRadiation:false,airLosses:false,duration:.15,stringModes:16,plateModes:4,damping:0,plateDamping:0};
    const coupled=await window.soundlab.runCoupled(base),uncoupled=await window.soundlab.runCoupled({...base,bridgeStiffness:0}),damped=await window.soundlab.runCoupled({...base,damping:1,plateDamping:1.5});
    let change=0,norm=0;for(let i=0;i<coupled.cfg.samples;i++){change+=(coupled.displacement[i]-uncoupled.displacement[i])**2;norm+=uncoupled.displacement[i]**2;}
    const boardPeak=coupled.boardDisplacement.reduce((a,x)=>Math.max(a,Math.abs(x)),0),boardWithoutBridge=uncoupled.boardDisplacement.reduce((a,x)=>Math.max(a,Math.abs(x)),0);
    return {lossless:coupled.analysis,uncoupled:uncoupled.analysis,damped:damped.analysis,stringReaction:Math.sqrt(change/norm),boardPeak,boardWithoutBridge};
  });
  console.log('Mechanics:',JSON.stringify(mechanics));
  assert.ok(mechanics.lossless.relativeBalanceError<.001);assert.ok(mechanics.damped.relativeBalanceError<.001);assert.equal(mechanics.lossless.dissipatedFraction,0);assert.ok(mechanics.damped.dissipatedFraction>.05);assert.ok(mechanics.lossless.peakPlateFraction>.001);assert.ok(mechanics.stringReaction>.1);assert.equal(mechanics.boardWithoutBridge,0);assert.ok(mechanics.boardPeak>0);
  const comparison=await page.evaluate(async()=>{
    const {coupledConfig,referenceCoupled}=await import('/src/coupled-physics.js');const opts={release:0,duration:.025,stringModes:8,plateModes:3,damping:0,plateDamping:0};const ref=referenceCoupled(coupledConfig(opts),32);const errors=[];
    for(const substeps of [1,2,4]){const r=await window.soundlab.runCoupled({...opts,substeps});let delta=0,norm=0;for(let i=0;i<r.cfg.samples;i++){delta+=(r.displacement[i]-ref.displacement[i])**2;norm+=ref.displacement[i]**2;}errors.push(Math.sqrt(delta/norm));}
    return errors;
  });
  console.log('Independent RK4 comparison:',comparison);assert.ok(comparison.every((x,i)=>i===0||x<comparison[i-1]));assert.ok(comparison[2]<.03);
  await page.click('#coupled-run');await page.waitForFunction(()=>/ready|failed/.test(document.querySelector('#coupled-status').textContent),{},{timeout:240000});assert.equal(await page.locator('#coupled-status').textContent(),'Coupled recording ready');
  const standard=await page.evaluate(()=>window.soundlab.coupledResult().analysis);assert.ok(standard.relativeBalanceError<.005);
  await page.evaluate(()=>{const original=AudioContext.prototype.createBufferSource;AudioContext.prototype.createBufferSource=function(){const s=original.call(this);window.coupledAudio={source:s,context:this};return s;};});
  await page.click('#coupled-listen');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing recorded take');await page.waitForFunction(()=>Number(document.querySelector('#coupled-scene').dataset.time)>.05);
  const audio=await page.evaluate(()=>{const r=window.soundlab.coupledResult(),b=window.coupledAudio.source.buffer,offset=Math.round(.35*r.cfg.sampleRate);return b.numberOfChannels===1&&r.recording.tracks[0].audio.every((x,i)=>b.getChannelData(0)[offset+i]===Math.fround(x+r.recording.tracks[1].audio[i]));});assert.ok(audio);
  await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled playback finished');
  await benchMenu(page);
  await page.locator('#coupled-time').fill('900');await page.locator('#coupled-time').dispatchEvent('input');
  await benchMenu(page,false);
  const download=page.waitForEvent('download');await page.click('#coupled-data');assert.equal((await download).suggestedFilename(),'soundlab-string-board.json');
  // Board-view magnification changes only the view and keeps this recording valid.
  await benchMenu(page);
  const view=page.getByRole('spinbutton',{name:'Close-up display motion percent'});await view.fill('100');await view.dispatchEvent('input');assert.equal(await page.locator('#coupled-listen').isEnabled(),true);
  await mkdir('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/coupled-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await view.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await measurements(page,false);const boxes=await page.locator('[data-setup=coupled] .object-handle:not([hidden])').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};}));for(let i=0;i<boxes.length;i++)for(let j=0;j<i;j++){const a=boxes[i],b=boxes[j];assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,`Coupled controls overlap: ${i},${j}`);}
  await page.screenshot({path:'test-artifacts/coupled-mobile.png',fullPage:true});
  await measurements(page);await page.click('#coupled-lossless');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Lossless energy check recorded',{},{timeout:240000});const fullLossless=await page.evaluate(()=>window.soundlab.coupledResult().analysis);assert.equal(fullLossless.dissipatedFraction,0);assert.ok(fullLossless.relativeBalanceError<.005);console.log('Full-length lossless check:',JSON.stringify(fullLossless));
  await measurements(page,false);await page.locator('.bench-camera button[data-focus=instrument]').click();await page.locator('input[data-control="coupled-thickness"]').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#coupled-listen').isEnabled(),false);
  assert.deepEqual(errors,[]);await writeFile('test-artifacts/coupled-results.json',JSON.stringify({mechanics,comparison,standard,fullLossless,audio},null,2));console.log('Coupled UI, synchronized playback, exact recorded PCM samples, 3D controls, exports and mobile layout passed.');
}finally{await browser.close();}

import {selectSetup,measurements} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');
  await page.waitForFunction(()=>window.soundlab?.ready(),{},{timeout:30000});await selectSetup(page,'string');await measurements(page);
  await page.click('#string-convergence');
  await page.waitForFunction(()=>/ready|failed/.test(document.querySelector('#string-status').textContent),{},{timeout:180000});
  assert.equal(await page.locator('#string-status').textContent(),'String recording ready');
  const report=await page.evaluate(()=>{
    const r=window.soundlab.stringResult();let endpoints=0;for(let i=0;i<r.frameCount;i++)endpoints=Math.max(endpoints,Math.abs(r.frames[i*(r.cfg.segments+1)]),Math.abs(r.frames[i*(r.cfg.segments+1)+r.cfg.segments]));
    return {cfg:r.cfg,frequency:r.analysis.frequency,expected:r.analysis.expectedFrequency,error:r.analysis.relativeError,finite:r.displacement.every(Number.isFinite)&&r.bridgeForce.every(Number.isFinite),endpoints,bridgePeak:r.bridgeForce.reduce((v,x)=>Math.max(v,Math.abs(x)),0),rows:[...document.querySelectorAll('#string-validation tbody tr')].map(x=>x.textContent),convergence:document.querySelector('#string-validation').textContent.includes('errors decrease')};
  });
  console.log(JSON.stringify(report,null,2));
  assert.ok(report.finite);assert.equal(report.endpoints,0);assert.ok(report.bridgePeak>0);assert.ok(Math.abs(report.frequency/report.expected-1)<.001);assert.ok(report.error<.1);assert.ok(report.convergence);
  // Check physical response, not a tuned oscillator: quadrupling tension doubles pitch.
  const scaling=await page.evaluate(async()=>{
    const low=await window.soundlab.runString({tension:25,duration:.5});
    const high=await window.soundlab.runString({tension:100,duration:.5});
    const double=await window.soundlab.runString({tension:25,amplitude:.002,duration:.5});
    let maxDifference=0;for(let i=0;i<low.displacement.length;i++)maxDifference=Math.max(maxDifference,Math.abs(double.displacement[i]-2*low.displacement[i]));
    return {ratio:high.analysis.frequency/low.analysis.frequency,maxDifference};
  });
  assert.ok(Math.abs(scaling.ratio-2)<.002);assert.ok(scaling.maxDifference<1e-7);
  await page.evaluate(() => {
    const original=AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource=function(){const source=original.call(this);window.stringAudio={source,context:this};return source;};
  });
  await page.click('#string-listen');
  await page.waitForFunction(()=>document.querySelector('#string-status').textContent==='Playing recorded take');
  const audio=await page.evaluate(async()=>{
    const {source,context}=window.stringAudio,r=window.soundlab.stringResult(),buffer=source.buffer;
    const offset=Math.round(.35*r.cfg.sampleRate);
    const exact=r.recording.audio.every((x,i)=>buffer.getChannelData(0)[offset+i]===x);
    const offline=new OfflineAudioContext(1,Math.ceil(buffer.duration*48000),48000);
    const s=offline.createBufferSource();s.buffer=buffer;s.connect(offline.destination);s.start();
    const rendered=await offline.startRendering();
    return {exact,state:context.state,peak:rendered.getChannelData(0).reduce((m,x)=>Math.max(m,Math.abs(x)),0)};
  });
  assert.ok(audio.exact);assert.equal(audio.state,'running');assert.ok(audio.peak>.005);
  await page.waitForFunction(()=>document.querySelector('#string-status').textContent==='String playback finished');
  const download=page.waitForEvent('download');await page.click('#string-data');assert.equal((await download).suggestedFilename(),'soundlab-string.json');
  await mkdir('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/string-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'test-artifacts/string-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);await writeFile('test-artifacts/string-results.json',JSON.stringify({report,scaling,audio},null,2));
}finally{await browser.close();}

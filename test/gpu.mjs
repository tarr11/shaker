import {selectSetup,measurements,benchMenu} from './bench-helpers.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.SOUNDLAB_URL || 'http://localhost:5173');
  await page.waitForFunction(()=>window.soundlab?.ready() || (document.querySelector('#status')?.textContent !== 'Checking WebGPU…'),{},{timeout:30000});
  assert.equal(await page.evaluate(()=>window.soundlab.ready()),true);
  await selectSetup(page,'air');await measurements(page);await page.click('#converge');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Recording ready',{},{timeout:180000});
  const rows=await page.locator('tbody tr').allTextContents();
  assert.equal(rows.length,3);
  assert.equal(await page.locator('#verdict').textContent(),'Errors decrease ✓');
  const result=await page.evaluate(()=>{
    const r=window.soundlab.getResult();
    return {cfg:r.cfg,mics:r.microphones.map(m=>({error:m.relativeError,time:m.peak.time,expectedTime:m.expectedPeak.time,amplitude:m.peak.amplitude,expectedAmplitude:m.expectedPeak.amplitude})),volume:r.volumeFrames.some(x=>Math.abs(x)>.01)&&r.volumeFrames.every(Number.isFinite),finite:r.samples.every(Number.isFinite),frames:r.frames.some(x=>Math.abs(x)>.01)};
  });
  assert.equal(result.volume,true);assert.equal(result.finite,true);assert.equal(result.frames,true);
  for(const m of result.mics){assert.ok(m.error<.04,`waveform error ${m.error}`);assert.ok(Math.abs(m.time-m.expectedTime)<result.cfg.dt);assert.ok(Math.abs(m.amplitude/m.expectedAmplitude-1)<.04);}
  const speed=.48/(result.mics[1].time-result.mics[0].time);
  assert.ok(Math.abs(speed/343-1)<.03,`speed ${speed}`);
  const attenuation=result.mics[1].amplitude/result.mics[0].amplitude;
  assert.ok(Math.abs(attenuation-.5)<.02,`amplitude ratio ${attenuation}`);
  await benchMenu(page);
  await page.locator('#time').fill('20');await page.locator('#time').dispatchEvent('input');
  const download=page.waitForEvent('download');await page.click('#wav');assert.equal((await download).suggestedFilename(),'soundlab-pulse.wav');
  // Observe the real output graph, including channel routing and rendered sound.
  await page.evaluate(() => {
    const original = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const source = original.call(this);
      const analyser = this.createAnalyser();
      analyser.fftSize = 2048;
      const connect = source.connect.bind(source);
      source.connect = destination => { connect(analyser); analyser.connect(destination); return destination; };
      window.audioProbe = { context: this, source, analyser };
      return source;
    };
  });
  await page.click('#listen');
  await page.waitForFunction(() => document.querySelector('#listen').textContent === '■ Stop listening');
  assert.equal(await page.locator('#status').textContent(), 'Playing three pulses · stereo');
  const playback = await page.evaluate(async () => {
    const {source, context} = window.audioProbe, buffer = source.buffer;
    const r = window.soundlab.getResult(), rate = r.cfg.sampleRate;
    const exactCopies = r.microphones.every((mic, ch) => [0.35, 1.10, 1.85].every(t => {
      const offset = Math.round(t * rate), data = buffer.getChannelData(ch);
      return mic.recorded.every((sample, i) => data[offset + i] === sample);
    }));
    const offline = new OfflineAudioContext(2, Math.ceil(buffer.duration * 48000), 48000);
    const renderedSource = offline.createBufferSource(); renderedSource.buffer = buffer;
    renderedSource.connect(offline.destination); renderedSource.start();
    const rendered = await offline.startRendering();
    return { state: context.state, duration: buffer.duration, exactCopies,
      peaks: [0,1].map(ch => rendered.getChannelData(ch).reduce((p,x)=>Math.max(p,Math.abs(x)),0)),
      leadInSilent: buffer.getChannelData(0).slice(0,Math.round(.35*rate)).every(x=>x===0) };
  });
  assert.equal(playback.state, 'running');
  assert.ok(playback.duration > 2);
  assert.ok(playback.exactCopies && playback.leadInSilent);
  assert.ok(playback.peaks[0] > .09 && playback.peaks[1] > .04);
  await page.waitForFunction(() => {
    const {analyser} = window.audioProbe, data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    return data.some(x => Math.abs(x) > .001);
  }, {}, {timeout: 5000});
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Playback finished · three pulses');
  await page.click('#listen');
  await page.waitForFunction(() => document.querySelector('#listen').textContent === '■ Stop listening');
  await page.click('#listen');
  await page.waitForFunction(() => document.querySelector('#listen').textContent === '▶ Listen · stereo');
  console.log('Audio verification:', JSON.stringify(playback));
  assert.deepEqual(errors,[]);
  await mkdir('test-artifacts',{recursive:true});
  await page.screenshot({path:'test-artifacts/desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'test-artifacts/mobile.png',fullPage:true});
  const report={backend:'Chromium WebGPU / SwiftShader software adapter',rows,result,speed,attenuation};
  await writeFile('test-artifacts/gpu-results.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close(); }

import {selectSetup,measurements} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');await page.waitForFunction(()=>window.soundlab?.ready());await measurements(page);
  await page.click('#coupled-run');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled recording ready',{},{timeout:180000});
  await page.locator('#coupled-time').fill('1000');await page.locator('#coupled-time').dispatchEvent('input');
  const check=await page.evaluate(()=>{
    const r=window.soundlab.coupledResult(),canvas=document.querySelector('#coupled-bridge'),i=1000*r.frameEvery;
    return {force:Number(canvas.dataset.force),board:Number(canvas.dataset.boardMotion),string:Number(canvas.dataset.stringMotion),gain:Number(canvas.dataset.gain),expectedBoard:r.boardDisplacement[i],expectedForce:r.bridgeForce[i],k:r.cfg.bridgeStiffness};
  });
  assert.ok(Math.abs(check.board-check.expectedBoard)<1e-9);assert.ok(Math.abs(check.force-check.expectedForce)<1e-5);
  assert.ok(Math.abs(check.force-check.k*(check.string-check.board))<1e-10);
  const control=page.getByRole('spinbutton',{name:'Close-up display motion percent'});await control.fill('1');await control.dispatchEvent('input');const small=Number(await page.locator('#coupled-bridge').getAttribute('data-gain'));await control.fill('100');await control.dispatchEvent('input');const large=Number(await page.locator('#coupled-bridge').getAttribute('data-gain'));assert.ok(large>small);
  assert.equal(await page.locator('#coupled-bridge').getAttribute('data-force'),String(check.force));
  await page.click('#coupled-listen');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Playing recorded take');
  await page.waitForFunction(()=>Number(document.querySelector('#coupled-scene').dataset.time)>.1);const before=await page.locator('#coupled-bridge').getAttribute('data-force');await page.waitForFunction(value=>document.querySelector('#coupled-bridge').dataset.force!==value,before);
  await page.click('#coupled-listen');await page.waitForFunction(()=>document.querySelector('#coupled-status').textContent==='Coupled playback finished');
  await page.locator('#coupled-time').fill('1000');await page.locator('#coupled-time').dispatchEvent('input');
  await mkdir('test-artifacts',{recursive:true});await page.locator('.coupled-experiment').screenshot({path:'test-artifacts/bridge-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.locator('#coupled-bridge').scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('.coupled-experiment').screenshot({path:'test-artifacts/bridge-mobile.png'});
  assert.deepEqual(errors,[]);console.log('Bridge detail matches recorded motion and force; shared magnification, camera, playback and mobile layout pass.',check);
}finally{await browser.close();}

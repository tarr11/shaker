import {selectSetup,measurements} from './bench-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-vulkan','--disable-vulkan-surface']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.SOUNDLAB_URL||'http://localhost:5173');await page.waitForFunction(()=>window.soundlab?.ready());await selectSetup(page,'string');
  assert.equal(await page.locator('[data-control="tension"],[data-control="pluck"],[data-control="amplitude"]').count(),0);
  const control=id=>page.locator(`[data-control="${id}"]`),peg=page.locator('[data-setup=string] [data-action="tune"]'),grip=page.locator('[data-setup=string] [data-action="pluck"]');
  async function exact(id,label,v){await control(id).click();const editor=page.getByRole('spinbutton',{name:`Exact ${label}`});await editor.fill(String(v));await editor.press('Enter');}
  await peg.focus();await page.keyboard.press('Home');assert.ok(Math.abs(Number(await peg.getAttribute('data-tension'))-20)<1e-8);await page.keyboard.press('PageUp');const tension=Number(await peg.getAttribute('data-tension'));assert.ok(tension>20);
  await page.locator('#string-shape').focus();await page.keyboard.press('+');
  await exact('damping','drag',.5);
  await grip.focus();await page.keyboard.press('Space');for(let i=0;i<10;i++)await page.keyboard.press('ArrowRight');for(let i=0;i<5;i++)await page.keyboard.press('ArrowUp');
  assert.ok(Math.abs(Number(await grip.getAttribute('data-pluck'))-.3)<1e-10);assert.ok(Math.abs(Number(await grip.getAttribute('data-amplitude'))-.00125)<1e-10);
  assert.equal(await page.locator('#string-listen').isEnabled(),false);await page.keyboard.press('Space');
  await page.waitForFunction(()=>document.querySelector('#string-status').textContent==='String playback finished',{},{timeout:180000});
  const cfg=await page.evaluate(()=>window.soundlab.stringResult().cfg);assert.ok(Math.abs(cfg.tension-tension)<1e-9);assert.ok(Math.abs(cfg.pluck-.3)<1e-9);assert.ok(Math.abs(cfg.amplitude-.00125)<1e-9);assert.equal(cfg.damping,.5);
  await grip.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowUp');assert.equal(await page.locator('#string-listen').isEnabled(),false);await page.keyboard.press('Escape');
  assert.match(await page.locator('#string-status').textContent(),/cancelled/);
  const before=await peg.boundingBox();await page.locator('.bench-camera button[data-focus=instrument]').click();await page.waitForTimeout(450);const after=await peg.boundingBox();assert.ok(Math.abs(before.x-after.x)>1);
  await selectSetup(page,'air');await page.locator('#field').focus();await page.keyboard.press('+');await control('resolution').focus();await page.keyboard.press('End');assert.equal(await control('resolution').getAttribute('aria-valuenow'),'128');
  await mkdir('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/controls-desktop.png',fullPage:true});
  await selectSetup(page,'string');await page.setViewportSize({width:390,height:844});await peg.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await exact('damping','drag',1.2);assert.equal(await control('damping').getAttribute('aria-valuenow'),'1.2');await page.screenshot({path:'test-artifacts/controls-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);console.log('Physical tuner, keyboard pluck/release, actual solver parameters, cancellation, remaining controls and mobile editing passed.');
}finally{await browser.close();}

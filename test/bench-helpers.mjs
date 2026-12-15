export async function benchMenu(page,open=true){
  if(open&&!await page.locator('#bench-menu-toggle').isVisible()){
    const focus=await page.locator('#bench-setup').inputValue()==='air'?'airPoint':'instrument';
    await page.locator(`.bench-camera button[data-focus=${focus}]`).click();
  }
  if(await page.locator('#bench-menu-panel').isVisible()!==open)await page.click('#bench-menu-toggle');
}
export async function selectSetup(page,name){await benchMenu(page);await page.selectOption('#bench-setup',name);await benchMenu(page,false);}
export async function measurements(page,open=true){
  if(await page.locator('#bench-diagnostics').isVisible()===open)return;
  await benchMenu(page);await page.click('#bench-measurements');await benchMenu(page,false);
}

// Like pocketbase/tests/network_browser.cjs, use Playwright on NODE_PATH.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function check(browser,width,theme){
  const page=await browser.newPage({viewport:{width,height:width===320?520:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e));
  page.setDefaultTimeout(3500);
  const loc=selector=>page.locator(selector);
  const action=key=>loc('[data-act="'+key+'"]:visible').first().click();
  const field=name=>loc('#editor [name="'+name+'"]');
  const submit=()=>loc('button[form=editor]').click();
  const confirm=()=>loc('#confirm-remove').click();
  const undo=()=>loc('#toast button').click();
  async function shot(name){
    if(process.env.CAPTURE_DIR)await page.screenshot({path:process.env.CAPTURE_DIR+'/bl-'+name+'-'+width+'-'+theme+'.png'});
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('body,.panel,.entry,.modal-actions,dialog[open],.modal-body,#toast')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName));
    assert.deepEqual(overflow,[]);
  }
  try{
    await page.goto(process.env.PREVIEW_URL||pathToFileURL(__dirname+'/index.html').href);
    if(theme==='light')await action('theme');
    const totals=await loc('.totals').innerText();
    await action('nav:Logbook');
    await loc('#kind').selectOption('Sightings');
    assert.equal(await loc('.compact').count(),0);
    assert.equal(await loc('.entry').count(),1);
    await action('edit:6');
    await shot('delete-editor');
    await field('bus').fill('draft');
    await action('remove:6');
    assert.match(await loc('#remove-summary').innerText(),/#1122/);
    await page.keyboard.press('Escape');
    assert.equal(await field('bus').inputValue(),'draft');
    await action('remove:6');
    await action('keep-entry');
    assert.equal(await field('bus').inputValue(),'draft');
    await action('remove:6');
    await shot('delete-confirm');
    await confirm();
    assert.equal(await loc('.entry').count(),0);
    await shot('delete-undo');
    await undo();
    assert.equal(await loc('.entry:focus').count(),1);
    assert.match(await loc('.entry').innerText(),/#1122/);
    await loc('#kind').selectOption('All');
    await action('group:By vehicle');
    await loc('#search').fill('#1122');
    assert.equal(await loc('.entry').count(),2);
    await action('edit:6');
    await action('remove:6');
    await confirm();
    assert.equal(await loc('.entry').count(),1);
    assert.match(await loc('.entry').innerText(),/10 Dec/);
    await action('nav:Overview');
    assert.equal(await loc('.totals').innerText(),totals);
    await action('reset');
    await action('edit:6');
    await action('remove:6');
    await confirm();
    assert.equal(await loc('[data-act="edit:6"]').count(),0);
    await undo();
    assert.equal(await loc('[data-act="edit:6"]').count(),1);

    // An overnight ride can change classification without losing either exit field.
    await action('nav:Logbook');
    await action('edit:19');
    const stop=await field('to').inputValue();
    await loc('.radios label').last().click();
    await submit();
    await action('edit:19');
    await loc('.radios label').first().click();
    assert.equal(await field('end').inputValue(),'00:10');
    assert.equal(await field('to').inputValue(),stop);
    assert.equal(await field('overnight').isChecked(),true);
    await submit();
    assert.match(await loc('[data-act="edit:19"]').innerText(),/15 min/);
    await action('nav:Routes');
    await loc('#search').fill('Детелинара');
    assert.equal(await loc('.route-list button').count(),2);
    await loc('#routes-city').selectOption('Belgrade');
    await action('add');
    assert.equal(await field('city').inputValue(),'Belgrade');
    assert.equal(await loc('.remove-entry').count(),0);
    if(width===320){
      await page.setViewportSize({width,height:360});
      await submit();
      await shot('invalid');
      for(const item of [field('line'),loc('#error')]){
        assert(await item.evaluate(el=>{
          const box=el.getBoundingClientRect(),area=el.closest('.modal-body').getBoundingClientRect();
          return box.top>=area.top-1&&box.bottom<=area.bottom+1;
        }));
      }
      await page.setViewportSize({width,height:520});
    }
    await field('line').fill('95');
    await submit();
    await loc('#parallel').click();
    await action('nav:Logbook');
    assert.equal(await loc('.compact .open-entry').count(),2);
    await shot('open-rows');
    await action('edit:1');
    await action('remove:1');
    await confirm();
    assert.equal(await loc('.compact .open-entry').count(),1);
    await undo();
    assert.equal(await loc('.compact .open-entry').count(),2);
    if(width===390&&theme==='dark'){
      // Empty the synthetic logbook through the UI, then create a sighting from scratch.
      const count=await loc('#results [data-act^="edit:"]').count();
      for(let i=0;i<count;i++){
        await loc('#results [data-act^="edit:"]').first().click();
        await loc('.remove-entry').click();
        await confirm();
      }
      assert.match(await loc('#results').innerText(),/No entries yet/);
      await loc('#results [data-act=add]').click();
      await loc('.radios label').last().click();
      await field('bus').fill('555');
      await submit();
      const row=loc('.entry').filter({hasText:'#555'});
      assert.equal(await row.count(),1);
      await row.click();
      await loc('.remove-entry').click();
      await page.keyboard.press('Tab');
      assert(await loc('#confirm-remove').evaluate(button=>button===document.activeElement));
      await page.keyboard.press('Enter');
      assert.equal(await row.count(),0);
      assert.equal(await loc('#toast button:focus').count(),1);
      await page.keyboard.press('Enter');
      assert.equal(await row.count(),1);
      await row.click();
      await loc('.remove-entry').click();
      await confirm();
      await action('reset');
      assert.equal(await loc('#toast button').count(),0);
      assert.equal(await row.count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log('Passed',width,theme);
  }finally{await page.close()}
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
  try{
    for(const width of [320,390,1280])for(const theme of ['dark','light'])await check(browser,width,theme);
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

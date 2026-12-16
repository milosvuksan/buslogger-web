// Regression cases from the first-time rider's walkthrough.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function run(browser,width,theme){
  const mobile=width<620;
  const page=await browser.newPage({viewport:{width,height:width===320?568:844},isMobile:mobile,hasTouch:mobile});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(3500);
  const $=s=>page.locator(s);
  const act=key=>$('[data-act="'+key+'"]:visible').first().click();
  const field=name=>$('#editor [name="'+name+'"]');
  const save=()=>$('button[form=editor]').click();
  const sighting=()=>$('.radios label').last().click();
  const period=name=>mobile?$('#stats-period').selectOption(name):act('period:'+name);
  const check=async name=>{
    await page.mouse.move(0,0);
    const over=await page.evaluate(()=>[...document.querySelectorAll('body,.wrap,.panel,.entry,.rank,.modal-head,.modal-body,.modal-actions,.commute,.repeat,.vehicle-history,dialog[open]')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName));
    assert.deepEqual(over,[],name);
    if(process.env.CAPTURE_DIR)await page.screenshot({path:process.env.CAPTURE_DIR+'/bl-'+name+'-'+width+'-'+theme+'.png'});
  };
  try{
    await page.goto(process.env.PREVIEW_URL||pathToFileURL(__dirname+'/index.html').href);
    if(theme==='light')await act('theme');
    await check('commute-start');
    if(width>=991){
      await $('.repeat-direct').first().click();
      assert.equal(await field('line').inputValue(),'3A');
      await act('dismiss');
    }
    await act('add');await sighting();await field('bus').fill('7777');
    assert.match(await $('#kind-note').innerText(),/leave your active ride open/);
    await check('sighting-note');
    await save();
    assert.match(await $('.feature').innerText(),/1124/);
    assert.match(await $('.recent').innerText(),/7777/);
    await act('edit:1');await sighting();
    assert.match(await $('#kind-note').innerText(),/close this ride/);
    await act('dismiss');
    await act('close:1');await act('exit:Dunavski park');await save();
    await act('add');await sighting();
    assert(await $('#kind-note').isHidden());
    await act('dismiss');
    await act('add');await field('line').fill('3A');
    const before=(await field('bus').boundingBox()).y;
    await field('from').fill('Dunavski');
    await $('[data-key=from] .station-choice').first().click();
    assert.match(await field('from').inputValue(),/Dunavski park/);
    assert(await field('from').evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1));
    if(width!==320)assert(Math.abs((await field('bus').boundingBox()).y-before)<2);
    await check('stop-wrap');
    await field('bus').fill('9876');await save();
    await act('nav:Stats');await period('This week');
    const park=$('.stops .rank').filter({hasText:'Dunavski park'});
    assert.equal(await park.count(),1);
    assert.equal(await park.locator('span').innerText(),'2');
    await act('nav:Routes');
    await $('#search').fill('Дунавски');
    assert.equal(await $('.route-list mark').innerText(),'Dunavski park');
    await check('route-match');
    await act('route:0');
    assert.equal(await $('.rail mark').innerText(),'Dunavski park');
    await check('stop-match');
    await act('dismiss');await act('reset');
    await act('commutes');await check('commutes');
    await $('.commute').filter({hasText:'4B'}).first().click();
    assert.equal(await field('line').inputValue(),'4B');
    assert.equal(await field('from').inputValue(),'Železnička stanica');
    assert.equal(await field('toward').inputValue(),'Liman IV');
    assert.equal(await field('bus').inputValue(),'');
    assert.equal(await field('end').inputValue(),'');
    assert.equal(await field('start').inputValue(),'08:36');
    await field('bus').fill('555');
    await check('repeat-draft');
    await save();
    await check('transfer');
    await page.keyboard.press('Escape');
    assert.equal(await field('bus').inputValue(),'555');
    await $('#timing summary').click();await field('start').fill('07:50');await save();
    assert(await $('#transfer-confirm').isDisabled());
    await $('#transfer-back').click();
    await field('start').fill('08:33');await save();await $('#transfer-confirm').click();
    assert.equal(await $('.compact').count(),0);
    assert.match(await $('.feature').innerText(),/555/);
    assert.match(await $('.recent [data-act="edit:1"]').innerText(),/15 min/);
    await act('nav:Stats');
    await period('This month');
    await act('ranking:Vehicles');
    await $('.rankings button.rank').filter({hasText:'#1122'}).click();
    await check('vehicle-history');
    assert.equal(await $('#results .entry').count(),2);
    assert.match(await $('#results').innerText(),/Sighting/);
    await $('#kind').selectOption('Sightings');
    assert.equal(await $('#results .entry').count(),1);
    await act('back-stats');
    assert.equal(await $('[data-act="ranking:Vehicles"]').getAttribute('aria-pressed'),'true');
    assert.equal(await $('#stats-period').inputValue(),'This month');
    assert.equal(await $('.rankings button.rank:focus').count(),1);
    await act('reset');
    await act('add');await field('line').fill('4B');await save();await $('#parallel').click();
    await act('add');await field('line').fill('8A');await save();
    await $('#transfer select').selectOption({index:1});
    await $('#transfer-confirm').click();
    assert.equal(await $('.compact').count(),1);
    assert.match(await $('.compact').innerText(),/4B/);
    assert.match(await $('.recent [data-act="edit:1"]').innerText(),/18 min/);
    assert.deepEqual(errors,[]);
    console.log('Rider walkthrough passed',width,theme);
  }finally{await page.close()}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  try{
    for(const width of [390,1440,320])for(const theme of ['dark','light'])await run(browser,width,theme);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

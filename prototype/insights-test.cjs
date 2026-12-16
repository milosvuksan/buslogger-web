// Exercise the review prototype with synthetic trips and simulated device locations.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function exercise(browser,width,theme){
  const page=await browser.newPage({viewport:{width,height:width===320?568:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e));
  page.setDefaultTimeout(4000);
  const $=s=>page.locator(s);
  const act=a=>$('[data-act="'+a+'"]:visible').first().click();
  const field=name=>$('#editor [name="'+name+'"]');
  const save=()=>$('button[form=editor]').click();
  const period=p=>width<=790?$('#stats-period').selectOption(p):act('period:'+p);
  const from='[data-key=from] ';
  const stops=$(from+'.station-choice');
  const firstLine=()=>$('.frequent strong').first().innerText();
  async function check(name){
    await page.mouse.move(0,0);
    if(process.env.CAPTURE_DIR)await page.screenshot({path:process.env.CAPTURE_DIR+'/bl-'+name+'-'+width+'-'+theme+'.png'});
    const over=await page.evaluate(()=>[...document.querySelectorAll('body,.wrap,.panel,.rank,.segment,.entry,.modal-head,.modal-body,.map-tools,.station-list,.map-footer,.near-head,dialog[open]')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName));
    assert.deepEqual(over,[],name+' overflow');
  }
  try{
    await page.goto(process.env.PREVIEW_URL||pathToFileURL(__dirname+'/index.html').href);
    if(theme==='light')await act('theme');
    await act('nav:Stats');
    assert.equal(await $('.periods > :visible').count(),1);
    assert.deepEqual(await $('.stat-grid strong').allTextContents(),['66','28h 3m','34','27 min']);
    assert.match(await firstLine(),/3A/);
    assert.deepEqual((await $('.frequent strong').allTextContents()).slice(1),['Nov 2026','Tuesday','08:00 – 08:59']);
    assert.equal(await $('.log-stats strong').first().innerText(),'67');
    await check('overview-stats');
    await act('rhythm:Month');
    assert.equal(await $('.Month .high span').innerText(),'22');
    await act('rhythm:Hour');
    assert.equal(await $('.Hour .high span').innerText(),'17');
    await $('.activity summary').click();
    assert.equal(await $('.heat td').count(),168);
    await $('.heat').scrollIntoViewIfNeeded();
    await check('heat');
    await act('station-view:Pairs');
    assert.match(await $('.stops .rank').first().innerText(),/Petrovaradin → Detelinara/);
    await act('metric:Time');
    await act('ranking:Vehicles');
    assert.match(await $('.rankings .rank').first().innerText(),/#1124/);
    await check('ranks');
    await $('.log-stats summary').click();
    await $('.breakdowns').scrollIntoViewIfNeeded();
    await check('fleet');
    await period('This year');
    assert.equal(await $('.stat-grid strong').first().innerText(),'64');
    await period('Last 7 days');
    assert.equal(await $('.stat-grid strong').nth(1).innerText(),'6h 25m');
    await $('#filter').selectOption('Belgrade');
    await period('This week');
    assert.match(await $('.insights').innerText(),/No rides/);
    await act('reset');
    await act('add');
    const initial=await stops.allTextContents();
    await field('line').fill('3');
    assert.equal(await stops.count(),2);
    await field('line').fill('3a');
    assert.notDeepEqual(await stops.allTextContents(),initial);
    await check('nearby');
    await $(from+'.more-near').click();
    assert.equal(await stops.count(),5);
    for(const label of await stops.locator('small').allTextContents())assert.match(label,/3A$/);
    await field('line').fill('X404');
    assert.equal(await stops.count(),0);
    await $(from+'.map-open').click();
    assert.equal(await $('.map-stop').count(),0);
    await $('#picker select').selectOption('all');
    assert(await $('.map-stop').count()>0);
    await $('.map-stop').first().click();
    await $('.use-stop').click();
    assert.equal(await $('.warning').count(),1);
    await $(from+'.map-open').click();
    await page.keyboard.press('Escape');
    assert.equal(await field('line').inputValue(),'X404');
    await field('from').fill('');
    await field('line').fill('');
    assert.deepEqual(await stops.allTextContents(),initial);
    await field('line').fill('3A');
    await field('from').fill('позоришни');
    await stops.first().click();
    assert.match(await field('from').inputValue(),/Pozorišni/);
    await field('line').fill('95X');
    assert.equal(await $('.warning').count(),1);
    await field('line').fill('3A');
    await $(from+'.map-open').click();
    await $('.zoom button').first().click();
    await $('.zoom button').last().click();
    await $("#picker input").fill("pothodnik");
    await $('.map-stop').first().click();
    await check('select-stop');
    await $('.use-stop').click();
    assert.match(await field('from').inputValue(),/Pothodnik/);
    await save();
    await $('#transfer-confirm').click();
    await $('.feature [data-act^="close:"]').click();
    await check('close-log');
    await $('.map-open').click();
    assert.equal(await $('#picker-title').innerText(),'Choose exit stop');
    await $('#picker input').fill('pozorisni');
    await $('.station-list .station-choice').first().click();
    await $('.use-stop').click();
    await save();
    assert.match(await $('.recent .entry').first().innerText(),/Pozorišni/);
    await act('add');
    await field('city').selectOption('Belgrade');
    await field('mode').selectOption('Tram');
    await field('line').fill('13');
    assert.match(await stops.first().innerText(),/13/);
    await field('line').fill('');
    await field('mode').selectOption('BG Voz');
    await field('line').fill('BG:1');
    await $('.radios label').last().click();
    assert.equal(await $('.map-open:visible').count(),1);
    await $(from+'.map-open').click();
    assert.equal(await $('#picker-title').innerText(),'Choose sighting stop');
    await $('#picker input').fill('земун');
    await $('.station-list .station-choice').first().click();
    await check('rail');
    await $('.use-stop').click();
    await save();
    assert.match(await $('.recent .entry').first().innerText(),/Zemun/);
    if(width===390){
      await act('add');
      await page.evaluate(allow=>{
        Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){
          if(allow)ok({coords:{longitude:19.84,latitude:45.25}});else fail();
        }}});
      },theme==='light');
      await $(from+'.locate').click();
      assert.match(await $(from+'.location-note').innerText(),theme==='light'?/Your location/:/unavailable/);
      if(theme==='light'){
        assert.notDeepEqual(await stops.allTextContents(),initial);
        await $(from+'.locate').click();
        assert.deepEqual(await stops.allTextContents(),initial);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Passed stats and stop selection',width,theme);
  }finally{await page.close()}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  try{
    for(const width of [390,1280,320,820])for(const theme of ['dark','light'])await exercise(browser,width,theme);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

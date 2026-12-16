import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const origin=process.env.WORLD_TEST_ORIGIN || 'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/js/d4da-analytics.js',r=>r.fulfill({body:'',contentType:'text/javascript'}));
  await page.goto(origin+'/?seed=mesh-controls');await page.waitForFunction(()=>window.SimulatteWorld?.isStarted()&&document.querySelector('#about-view'));
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const snapshot=async()=>{await settle();return page.evaluate(()=>{
    const c=D4DAScenes;
    return {theme:c.scene.themeId,variant:c.scene.variant,atmosphere:c.scene.atmosphereIndex,
      mission:document.querySelector('.scene-mission').textContent,
      highlighted:[...document.querySelectorAll('.mesh-project.is-theme-match')].map(x=>x.dataset.nodeId).sort(),
      expectedHighlights:[...(D4DARouteConfig.projectThemes[c.scene.themeId]?.nodeIds||[])].sort()};
  });};
  const check=s=>{assert.equal(s.mission,'We aim to develop understanding, not fluency.');assert.deepEqual(s.highlighted,s.expectedHighlights);};
  const step=dir=>page.evaluate(dir=>D4DAScenes.step(dir,false),dir);
  assert.equal(await page.locator('.scene-controls, .scene-featured, .scene-line').count(),0);
  const first=await snapshot();check(first);
  assert.equal(await page.locator('#project-list').count(),0);assert.equal(await page.locator('.mesh-project').count(),6);assert.equal(await page.locator('[data-node-id]').count(),6);
  await step(1);const second=await snapshot();check(second);assert.notEqual(second.theme,first.theme);
  await step(1);const third=await snapshot();check(third);assert.notEqual(third.theme,second.theme);
  await step(-1);assert.deepEqual(await snapshot(),second);
  await step(-1);assert.deepEqual(await snapshot(),first);
  await step(1);assert.deepEqual(await snapshot(),second);
  // Phase changes do not independently rotate the unified text.
  await page.evaluate(()=>D4DAScenes.update(2));await settle();assert.equal((await snapshot()).mission,second.mission);
  await page.evaluate(()=>{window.savedMesh=document.querySelector('#mesh-projects');window.savedLink=document.querySelector('.mesh-project');});
  for(const method of ['Home','Back']){
    await page.locator('.scene-header h1 a').click();await page.locator('#about-view').waitFor({state:'visible'});
    if(method==='Home')await page.locator('.site-header .site-brand').click();else await page.goBack();
    await page.waitForFunction(()=>document.body.dataset.route==='home');
    assert.equal(await page.evaluate(()=>savedMesh===document.querySelector('#mesh-projects')&&savedLink===document.querySelector('.mesh-project')),true);
    assert.equal(await page.locator('.mesh-project:visible').count(),6);assert.equal(await page.locator('#project-list').count(),0);
    check(await snapshot());
  }
  await page.screenshot({path:'/tmp/d4da-mesh-controls-desktop.png'});
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  mobile.on('pageerror',e=>errors.push(e.message));await mobile.route('**/js/d4da-analytics.js',r=>r.fulfill({body:'',contentType:'text/javascript'}));
  await mobile.goto(origin+'/?seed=touch-controls');await mobile.waitForFunction(()=>window.SimulatteWorld?.isStarted());
  assert.equal(await mobile.locator('.scene-controls, .scene-featured, .scene-line').count(),0);
  assert.equal(await mobile.locator('.scene-mission').textContent(),'We aim to develop understanding, not fluency.');
  assert.equal(await mobile.locator('.mesh-project:visible').count(),6);assert.equal(await mobile.locator('#project-list').count(),0);
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await mobile.screenshot({path:'/tmp/d4da-mesh-controls-mobile.png'});
  await mobile.setViewportSize({width:320,height:700});
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const project=mobile.locator('.mesh-project').first();
  const destination=await project.evaluate(link=>link.href);
  await mobile.route(url=>url.href===destination,r=>r.fulfill({contentType:'text/html',body:'<title>Mesh destination probe</title>'}));
  await Promise.all([mobile.waitForURL(destination),project.tap()]);
  assert.equal(await mobile.title(),'Mesh destination probe');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS',scenes:[first.theme,second.theme,third.theme],checks:['one set of 6 anchors; no duplicate menu','mission stays fixed while highlights track the scene','scene controller retains seeded history','phase changes do not rotate text','Home/Back preserve mesh DOM','reduced-motion mesh touch navigation'],errors}));
} finally {await browser.close();}

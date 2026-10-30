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
  const snapshot=async()=>{await settle();await page.waitForFunction(()=>{const e=document.querySelector('#scene-explanation');return e.textContent===e.dataset.caption;});return page.evaluate(()=>{
    const controller=D4DAScenes,identity=D4DARouteConfig.projectThemes[controller.scene.themeId]?.phrase||'',explanation=controller.explanation(SimulatteWorldRuntime.isWormholeActive());
    return {theme:controller.scene.themeId,variant:controller.scene.variant,atmosphere:controller.scene.atmosphereIndex,line:document.querySelector('#scene-explanation').textContent,expected:identity&&controller.scene.themeId!=='depth'?identity+' — '+explanation:explanation,highlighted:[...document.querySelectorAll('.mesh-project.is-theme-match')].map(x=>x.dataset.nodeId).sort(),expectedHighlights:[...(D4DARouteConfig.projectThemes[controller.scene.themeId]?.nodeIds||[])].sort()};
  });};
  const check=s=>{assert.equal(s.line,s.expected);assert.deepEqual(s.highlighted,s.expectedHighlights);};
  const first=await snapshot();check(first);
  assert.equal(await page.locator('#project-list').count(),0);assert.equal(await page.locator('.mesh-project').count(),12);assert.equal(await page.locator('[data-node-id]').count(),12);
  await page.getByRole('button',{name:'Next scene'}).click();const second=await snapshot();check(second);assert.notEqual(second.theme,first.theme);
  await page.getByRole('button',{name:'Next scene'}).click();const third=await snapshot();check(third);assert.notEqual(third.theme,second.theme);
  await page.getByRole('button',{name:'Previous scene'}).click();assert.deepEqual(await snapshot(),second);
  await page.getByRole('button',{name:'Previous scene'}).click();assert.deepEqual(await snapshot(),first);
  await page.getByRole('button',{name:'Next scene'}).click();assert.deepEqual(await snapshot(),second);
  // Phase changes do not independently rotate the unified text.
  await page.evaluate(()=>D4DAScenes.update(2));await settle();assert.equal((await snapshot()).line,second.line);
  await page.evaluate(()=>{window.savedMesh=document.querySelector('#mesh-projects');window.savedLink=document.querySelector('.mesh-project');});
  for(const method of ['Home','Back']){
    await page.locator('.scene-header h1 a').click();await page.locator('#about-view').waitFor({state:'visible'});
    if(method==='Home')await page.locator('.site-header .site-brand').click();else await page.goBack();
    await page.waitForFunction(()=>document.body.dataset.route==='home');
    assert.equal(await page.evaluate(()=>savedMesh===document.querySelector('#mesh-projects')&&savedLink===document.querySelector('.mesh-project')),true);
    assert.equal(await page.locator('.mesh-project:visible').count(),12);assert.equal(await page.locator('#project-list').count(),0);
    check(await snapshot());
  }
  await page.screenshot({path:'/tmp/d4da-mesh-controls-desktop.png'});
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  mobile.on('pageerror',e=>errors.push(e.message));await mobile.route('**/js/d4da-analytics.js',r=>r.fulfill({body:'',contentType:'text/javascript'}));
  await mobile.goto(origin+'/?seed=touch-controls');await mobile.waitForFunction(()=>window.SimulatteWorld?.isStarted());
  await mobile.getByRole('button',{name:'Next scene'}).tap();await mobile.waitForFunction(()=>D4DAScenes.scene.themeId!==null);
  await mobile.getByRole('button',{name:'Previous scene'}).tap();await mobile.waitForFunction(()=>D4DAScenes.scene.themeId===null);
  assert.equal(await mobile.locator('.mesh-project:visible').count(),12);assert.equal(await mobile.locator('#project-list').count(),0);
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await mobile.screenshot({path:'/tmp/d4da-mesh-controls-mobile.png'});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS',scenes:[first.theme,second.theme,third.theme],checks:['one set of 12 anchors; no duplicate menu','unified text tracks scene and highlights','Forward/Back restore seeded variant and atmosphere','phase changes do not rotate text','Home/Back preserve mesh DOM','reduced-motion touch controls'],errors}));
} finally {await browser.close();}

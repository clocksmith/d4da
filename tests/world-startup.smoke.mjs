import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

const server = spawn(process.execPath, ['scripts/serve-world.mjs'], { env: {...process.env, PORT:'0'}, stdio:['ignore','pipe','pipe'] });
let output = '';
const origin = await new Promise((resolve,reject) => {
  const timeout=setTimeout(()=>reject(new Error('Local server did not start: '+output)),5000);
  server.stdout.on('data',bytes=>{output+=bytes;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timeout);resolve(match[0]);}});
  server.once('error',reject);
});
let browser;
try {
  browser=await chromium.launch({headless:true,channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[], failures=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>{if(request.url().startsWith(origin))failures.push(request.url());});
  await page.route('**/js/d4da-analytics.js',route=>route.fulfill({body:'',contentType:'text/javascript'}));
  await page.addInitScript(()=>{const timer=setTimeout;window.setTimeout=(callback,delay,...args)=>timer(callback,callback?.name==='cycle'?20:delay,...args);});
  await page.goto(origin+'/?seed=startup-regression');
  await page.waitForFunction(()=>window.SimulatteWorld?.isStarted());
  await page.evaluate(()=>Promise.all([SimulatteWorld.start(),SimulatteWorld.start(),SimulatteWorld.ensureLoaded()]));
  assert.equal(await page.locator('script[src="/js/simulatte-world-runtime.js"]').count(),1);
  assert.equal(await page.locator('.mesh-project').count(),12);
  assert.equal(await page.locator('.scene-header h1 a').getAttribute('href'),'/about/');
  const before=await page.evaluate(()=>SimulatteWorldRuntime.diagnostics.state.rotation);
  await page.mouse.move(1200,680);await page.mouse.down();await page.mouse.move(1150,650,{steps:4});await page.mouse.up();
  assert.notEqual(await page.evaluate(()=>SimulatteWorldRuntime.diagnostics.state.rotation),before);
  // Leave project hover/focus before forcing the automatic scene clock.
  await page.mouse.move(0,0);await page.evaluate(()=>document.activeElement?.blur());
  const seen=new Set();
  for(let i=0;i<6;i++){
    const current=await page.locator('#hero-tree').getAttribute('data-theme');seen.add(current);
    await page.evaluate(()=>D4DAScenes.update(60));
    await page.waitForFunction(previous=>document.querySelector('#hero-tree').dataset.theme!==previous,current,{timeout:10000});
  }
  assert.equal(seen.size,6,'one shuffled pass contains five themes and neutral');
  assert.ok(await page.evaluate(()=>SimulatteWorldRuntime.diagnostics.state.cameraRoll!==0),'wormhole ends the pass inverted');
  await page.reload();await page.waitForFunction(()=>window.SimulatteWorld?.isStarted());
  await page.mouse.click(1200,680);
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  console.log('PASS fresh assets, single startup owner, first interaction, shuffled pass, end-pass inversion, reload');

  const failed=await browser.newPage();const failedErrors=[],logs=[];
  failed.on('pageerror',error=>failedErrors.push(error.message));failed.on('console',message=>logs.push(message.text()));
  await failed.route('**/js/d4da-route-config.js',route=>route.abort('failed'));
  await failed.route('**/js/d4da-analytics.js',route=>route.fulfill({body:'',contentType:'text/javascript'}));
  await failed.goto(origin+'/');
  await failed.waitForFunction(()=>document.querySelector('#shell-fallback')?.textContent.includes('could not start'));
  await failed.mouse.click(1000,650);
  assert.equal(await failed.evaluate(()=>Boolean(window.SimulatteWorldRuntime)),false);
  assert.deepEqual(failedErrors,[]);assert.ok(logs.some(x=>x.includes('Failed loading required asset')));
  console.log('PASS missing config stops before runtime/input binding; no partial-state cascade');

  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const mobileErrors=[];mobile.on('pageerror',e=>mobileErrors.push(e.message));
  await mobile.route('**/js/d4da-analytics.js',route=>route.fulfill({body:'',contentType:'text/javascript'}));
  await mobile.goto(origin+'/?seed=mobile&scene=agents');await mobile.waitForFunction(()=>window.SimulatteWorld?.isStarted());
  assert.equal(await mobile.locator('.mesh-project').count(),12);
  assert.equal(await mobile.locator('#field').evaluate(e=>getComputedStyle(e).touchAction),'pan-y pinch-zoom');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await mobile.locator('.scene-step').count(),2);
  assert.equal(await mobile.evaluate(()=>D4DAScenes.scene.elapsed===D4DAScenes.scene.duration),true);
  await mobile.getByRole('link',{name:'Design 4 Depth and Adaptability'}).tap();
  await mobile.locator('#about-title').waitFor();
  assert.deepEqual(mobileErrors,[]);
  console.log('PASS mobile reduced-motion startup, touch policy, all targets and title-to-About');
} finally {
  await browser?.close();
  server.kill();await once(server,'exit');
}

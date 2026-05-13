import { initDevice } from './engine/device.js';
import { Scene } from './engine/scene.js';
import { Renderer } from './engine/renderer.js';
import { Input } from './engine/input.js';
import { IntentApp } from './app/intent-app.js';
import { HeuristicRuntime } from './app/runtime.js';
import { WorkerRuntime } from './app/worker-runtime.js';
import { randomIntentPrompt } from './app/random-prompts.js';
import { DreamRuntime } from './dream/runtime.js';
import { ensureAllProceduralTextures } from './textures/procedural.js';
import { KNOWN_GOOD_INTENTS } from './dream/examples.js';
import { GALLERY_IDS, GALLERY_OPTIONS, applyCameraPreset, build as buildGallery } from './scenes/gallery.js';
import { AudioController } from './engine/audio-controller.js';
import { CameraPath, Easing } from './engine/spline.js';
import { DynamicResolutionScaler } from './engine/dynamic-resolution.js';

const SCENES = [
  'demo',
  'primitives',
  'spec-demo',
  'gallery',
];

const canvas = document.getElementById('view');
const errorEl = document.getElementById('error');
const selectEl = document.getElementById('scene-select');
const gallerySelectEl = document.getElementById('gallery-select');
const cameraPresetSelectEl = document.getElementById('camera-preset-select');
const exampleSelectEl = document.getElementById('intent-example-select');
const debugViewSelectEl = document.getElementById('debug-view-select');
const cameraReadout = document.getElementById('camera-readout');
const seedReadout = document.getElementById('seed-readout');
const copyCameraBtn = document.getElementById('copy-camera-btn');
const copySeedBtn = document.getElementById('copy-seed-btn');
const renderDebug = document.getElementById('render-debug');
const randomIntentBtn = document.getElementById('random-intent-btn');
const mosaicGrid = document.getElementById('mosaic-grid');
const mosaicLoader = document.getElementById('mosaic-loader');
const mosaicStatus = document.getElementById('mosaic-status');

const params = new URLSearchParams(location.search);
const requestedScene = params.get('scene');
const requestedGallery = requestedScene?.startsWith('gallery/') ? requestedScene.slice('gallery/'.length) : params.get('gallery');
const galleryId = GALLERY_IDS.includes(requestedGallery) ? requestedGallery : GALLERY_IDS[0];
const cameraPresetId = ['hero', 'wide'].includes(params.get('camera')) ? params.get('camera') : 'hero';
const sceneName = requestedScene?.startsWith('gallery/') ? 'gallery' : (SCENES.includes(requestedScene) ? requestedScene : SCENES[0]);
const initialIntentExample = KNOWN_GOOD_INTENTS.find((x) => x.id === params.get('intentExample'));
const initialIntent = params.get('intent') || initialIntentExample?.intent || '';
const currentViewValue = sceneName === 'gallery' ? `gallery/${galleryId}` : sceneName;
const VIEW_OPTIONS = [
  { value: 'demo', label: 'Compose' },
  { value: 'primitives', label: 'Primitive lab' },
  { value: 'spec-demo', label: 'Spec demo' },
  ...GALLERY_OPTIONS.map((g) => ({ value: `gallery/${g.id}`, label: `Gallery - ${g.label}` })),
];

seedMosaic(mosaicGrid);

selectEl.innerHTML = VIEW_OPTIONS.map(
  (item) => `<option value="${item.value}"${item.value === currentViewValue ? ' selected' : ''}>${item.label}</option>`,
).join('');
selectEl.addEventListener('change', () => {
  const next = new URLSearchParams();
  const value = selectEl.value;
  if (value.startsWith('gallery/')) {
    next.set('scene', 'gallery');
    next.set('gallery', value.slice('gallery/'.length));
    next.set('camera', cameraPresetSelectEl.value || cameraPresetId);
  } else {
    next.set('scene', value);
  }
  location.search = `?${next.toString()}`;
});

gallerySelectEl.innerHTML = GALLERY_OPTIONS.map(
  (g) => `<option value="${g.id}"${g.id === galleryId ? ' selected' : ''}>${g.label}</option>`,
).join('');
gallerySelectEl.disabled = sceneName !== 'gallery';
gallerySelectEl.addEventListener('change', () => {
  location.search = `?scene=gallery&gallery=${gallerySelectEl.value}&camera=${cameraPresetSelectEl.value || cameraPresetId}`;
});
cameraPresetSelectEl.value = cameraPresetId;
cameraPresetSelectEl.disabled = sceneName !== 'gallery';
cameraPresetSelectEl.addEventListener('change', () => {
  if (sceneName === 'gallery') applyCameraPreset(window.__grid.scene, gallerySelectEl.value || galleryId, cameraPresetSelectEl.value);
});

exampleSelectEl.innerHTML = '<option value="">known-good intent</option>' + KNOWN_GOOD_INTENTS.map(
  (x) => `<option value="${x.id}"${x.id === initialIntentExample?.id ? ' selected' : ''}>${x.id.replace(/_/g, ' ')}</option>`,
).join('');

function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
}

async function main() {
  fitCanvas();
  addEventListener('resize', fitCanvas);

  const { device, context, format } = await initDevice(canvas);
  const renderer = new Renderer(device, context, format, canvas);
  await renderer.init();

  ensureAllProceduralTextures(renderer.textureCache);

  const scene = new Scene(device, format);
  const input = new Input(canvas);

  try {
    if (sceneName === 'gallery') {
      buildGallery(scene, galleryId);
      applyCameraPreset(scene, galleryId, cameraPresetId);
    } else {
      const sceneModule = await import(`./scenes/${sceneName}.js`);
      sceneModule.build(scene);
    }
  } catch (e) {
    console.warn(`scene "${sceneName}" failed:`, e);
    const fallback = await import('./scenes/demo.js');
    fallback.build(scene);
  }

  const els = {
    panel: document.getElementById('intent-panel'),
    intent: document.getElementById('intent'),
    runBtn: document.getElementById('run-btn'),
    stopBtn: document.getElementById('stop-btn'),
    attachBtn: document.getElementById('attach-btn'),
    voiceBtn: document.getElementById('voice-btn'),
    specBtn: document.getElementById('spec-btn'),
    fileInput: document.getElementById('file-input'),
    dropZone: document.getElementById('drop-zone'),
    status: document.getElementById('intent-status'),
    progressStrip: document.getElementById('progress-strip'),
    attachments: document.getElementById('intent-attachments'),
    specPreview: document.getElementById('spec-preview'),
    trace: document.getElementById('intent-trace'),
    toggle: document.getElementById('intent-toggle'),
    loadingOverlay: mosaicLoader,
    loadingText: mosaicStatus,
  };

  const useHeuristic = params.get('runtime') === 'heuristic';
  const doppler = resolveDopplerOptions(params);
  const fallbackRuntime = useHeuristic ? new HeuristicRuntime() : new DreamRuntime({ device, doppler });
  const runtime = new WorkerRuntime({ kind: useHeuristic ? 'heuristic' : 'dream', fallback: fallbackRuntime, options: { doppler } });
  const intentApp = new IntentApp({ scene, runtime, els, autoRun: params.get('autoRun') !== '0', autoRunDelayMs: 850 });

  const audio = new AudioController();
  audio.armOnUserGesture();
  audio.applySceneAudio(scene.audio);

  const dynamicRes = new DynamicResolutionScaler({ targetMs: 16.7 });
  const dynamicResEnabled = params.get('dynamicRes') === '1';

  let cameraPath = null;
  function ensureCameraPathFromScene() {
    cameraPath = null;
    const cam = (scene.paths || []).find((p) => p.kind === 'camera' && Array.isArray(p.points) && p.points.length >= 2);
    if (!cam) return;
    cameraPath = new CameraPath({
      positions: cam.points,
      duration: cam.duration ?? 8,
      easing: Easing[cam.easing] || Easing.inOutCubic,
    });
    if (params.get('autoPath') === '1') cameraPath.start();
  }
  ensureCameraPathFromScene();

  window.__grid = { scene, intentApp, runtime, renderer, audio, dynamicRes, cameraPath: () => cameraPath, refreshScenePath: ensureCameraPathFromScene };

  if (initialIntent) {
    els.intent.value = initialIntent;
    els.panel.classList.remove('collapsed');
    intentApp.run({ manual: true });
  }

  exampleSelectEl.addEventListener('change', () => {
    const ex = KNOWN_GOOD_INTENTS.find((x) => x.id === exampleSelectEl.value);
    if (!ex) return;
    intentApp.setIntentText(ex.intent, 'preset');
    els.panel.classList.remove('collapsed');
    updateSeedReadout();
  });
  randomIntentBtn?.addEventListener('click', () => {
    intentApp.setIntentText(randomIntentPrompt(), 'random');
    els.intent.focus();
    updateSeedReadout();
  });
  els.intent.addEventListener('input', updateSeedReadout);
  updateSeedReadout();

  debugViewSelectEl.value = scene.render.debugView || 'final';
  debugViewSelectEl.addEventListener('change', () => scene.setRender({ ...scene.render, debugView: debugViewSelectEl.value }));
  if (params.get('debug') === '1') renderDebug?.classList.remove('hidden');

  copyCameraBtn.addEventListener('click', () => {
    const p = scene.camera.position;
    copyText(JSON.stringify({
      position: roundVec(p),
      yaw: Number(scene.camera.yaw.toFixed(4)),
      pitch: Number(scene.camera.pitch.toFixed(4)),
    }));
  });
  copySeedBtn.addEventListener('click', () => copyText(String(intentApp.buildIntentPacket().seed)));

  let last = performance.now();
  let readoutAccum = 0;
  let frameMs = 16.7;
  let firstFrame = true;
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    frameMs = (now - last) || frameMs;
    last = now;
    const aspect = canvas.width / canvas.height;
    if (cameraPath?.playing) {
      const sample = cameraPath.update(dt);
      if (sample) {
        scene.camera.position[0] = sample.position[0];
        scene.camera.position[1] = sample.position[1];
        scene.camera.position[2] = sample.position[2];
        scene.camera.lookAt(sample.target);
      }
    }
    scene.camera.update(input, dt, aspect);
    audio.update(scene, dt);
    if (dynamicResEnabled) dynamicRes.update(frameMs);
    renderer.render(scene);
    if (firstFrame) {
      firstFrame = false;
      mosaicLoader?.classList.remove('is-active');
      if (mosaicStatus) mosaicStatus.textContent = 'ready';
    }
    readoutAccum += dt;
    if (cameraReadout && readoutAccum > 0.1) {
      readoutAccum = 0;
      const p = scene.camera.position;
      cameraReadout.textContent = `cam ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${p[2].toFixed(1)} · yaw ${(scene.camera.yaw).toFixed(2)} pitch ${(scene.camera.pitch).toFixed(2)}`;
      if (renderDebug && !renderDebug.classList.contains('hidden')) {
        const st = renderer.stats;
        const drScale = dynamicResEnabled ? ` · res ${dynamicRes.scale.toFixed(2)}` : '';
        const audioState = audio.armed ? 'armed' : 'pending';
        renderDebug.textContent = `draws ${st.drawCalls}\ntris ${st.triangles}\ninstances ${st.instances}\ngpu ${(st.gpuBytes / (1024 * 1024)).toFixed(1)} MB\nframe ${frameMs.toFixed(1)}ms${drScale}\naudio ${audioState}`;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function seedMosaic(root) {
  if (!root || root.childElementCount) return;
  for (let i = 0; i < 160; i++) {
    const tile = document.createElement('span');
    tile.style.setProperty('--i', String((i * 37) % 160));
    root.appendChild(tile);
  }
}

function updateSeedReadout() {
  if (!seedReadout || !window.__grid?.intentApp) return;
  seedReadout.textContent = `seed ${window.__grid.intentApp.buildIntentPacket().seed}`;
}

function roundVec(v) {
  return [Number(v[0].toFixed(3)), Number(v[1].toFixed(3)), Number(v[2].toFixed(3))];
}

function resolveDopplerOptions(searchParams) {
  const enabled = searchParams.get('doppler') === '1' || searchParams.get('runtime') === 'doppler';
  if (!enabled) return { enabled: false };
  return {
    enabled: true,
    moduleUrl: searchParams.get('dopplerModule') || '/__doppler/src/index-browser.js',
    model: searchParams.get('dopplerModel') || '/__doppler/models/local/gemma-3-270m-it-q4k-ehf16-af32',
    maxTokens: Number(searchParams.get('dopplerMaxTokens') || 360),
    timeoutMs: Number(searchParams.get('dopplerTimeoutMs') || 12000),
  };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

main().catch((e) => {
  errorEl.textContent = e.message;
  console.error(e);
});

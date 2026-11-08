// Shell: theme, navigation, hash router, and the page-level API the audits use.
import { h, clear, mount } from './dom.js';
import { loadIndex } from './data.js';
import { state, update, filtersFromQuery } from './state.js';
import { renderExplore } from './views/explore.js';
import { renderDetail } from './views/detail.js';
import { renderHistory, historyController } from './views/history.js';
import { renderDevice } from './views/device.js';
import { renderJudge } from './views/judge.js';
import { renderAbout } from './views/about.js';
import { renderModels } from './views/models.js';
import { announce, liveRegion } from './a11y/announce.js';

const THEMES = ['auto', 'light', 'dark'];
const main = document.getElementById('main');
const nav = document.getElementById('nav');
const themeButton = document.getElementById('theme-toggle');
const footer = document.getElementById('footer');
let indexData = null;

function readTheme() {
  try { return localStorage.getItem('bx-theme') || 'auto'; } catch { return 'auto'; }
}

export function applyTheme(choice) {
  const root = document.documentElement;
  const resolved = choice === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  root.dataset.theme = resolved;
  root.dataset.themeChoice = choice;
  themeButton.textContent = `Theme: ${choice}`;
  themeButton.setAttribute('aria-label', `Theme ${choice}, currently ${resolved}. Activate to change.`);
  try { localStorage.setItem('bx-theme', choice); } catch { /* storage may be unavailable */ }
  update({ theme: resolved });
  document.dispatchEvent(new CustomEvent('bx-theme', { detail: { resolved, choice } }));
}

themeButton.addEventListener('click', () => {
  const next = THEMES[(THEMES.indexOf(readTheme()) + 1) % THEMES.length];
  applyTheme(next);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (readTheme() === 'auto') applyTheme('auto'); });

const ROUTES = [
  { name: 'explore', href: '#/explore', label: 'Explore' },
  { name: 'models', href: '#/models', label: 'Models' },
  { name: 'history', href: '#/history', label: 'History' },
  { name: 'device', href: '#/device', label: 'Test my device' },
  { name: 'judge', href: '#/judge', label: 'Judge' },
  { name: 'about', href: '#/about', label: 'About' },
];

function parseHash() {
  const hash = location.hash || '#/explore';
  const [pathPart, query = ''] = hash.slice(1).split('?');
  const segments = pathPart.split('/').filter(Boolean);
  if (segments[0] === 'row' && segments[1]) return { name: 'row', params: { id: decodeURIComponent(segments.slice(1).join('/')) }, query };
  const name = ROUTES.some(r => r.name === segments[0]) ? segments[0] : 'explore';
  return { name, params: {}, query };
}

function navigate(href) {
  location.hash = href;
}

function renderNav(active) {
  mount(nav, ROUTES.filter(r => !['device', 'judge'].includes(r.name)).map(r => h('a', { href: r.href, class: r.name === active || (active === 'row' && r.name === 'explore') ? 'bx-nav-active' : null, 'aria-current': r.name === active ? 'page' : null }, r.label)));
}

let initialRoute = true;

async function route() {
  const parsed = parseHash();
  update({ route: parsed });
  renderNav(parsed.name);
  if (!indexData) {
    mount(main, h('p', { class: 'bx-muted', role: 'status' }, 'Loading evidence index…'));
    try { indexData = await loadIndex(); } catch (error) {
      mount(main, h('h1', { class: 'bx-h1', id: 'view-title' }, 'Dataset missing'), h('p', null, `data/index.json could not be loaded (${error.message}). Run npm run build:data.`));
      return;
    }
    renderFooter();
  }
  if (parsed.name === 'explore') {
    const { filters, metric, chart } = filtersFromQuery(parsed.query);
    update({ filters, metric, chart });
  }
  if (parsed.name !== 'history' && historyController.renderer) { /* history canvas stays dormant off-route */ }
  switch (parsed.name) {
    case 'row': await renderDetail(main, indexData, parsed.params.id, { navigate }); break;
    case "history": renderHistory(main, indexData, { navigate, query: parsed.query }); break;
    case 'device': renderDevice(main, indexData); break;
    case 'judge': renderJudge(main); break;
    case 'about': await renderAbout(main, indexData); break;
    case 'models': await renderModels(main, indexData, { navigate }); break;
    default: renderExplore(main, indexData, { navigate });
  }
  const title = main.querySelector("#view-title");
  if (title) {
    title.setAttribute("tabindex", "-1");
    document.title = `${title.textContent} · Bench Explorer`;
    // Move focus to the new heading on in-page navigation only; on first load the
    // document keeps its natural tab start so the skip link comes first.
    if (!initialRoute) title.focus({ preventScroll: false });
  }
  initialRoute = false;
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderFooter() {
  mount(footer, 
    h('span', null, `Built ${indexData.builtAt.slice(0, 16).replace('T', ' ')} UTC from `),
    h('a', { href: `https://github.com/${indexData.repos.doppler.slug}/commit/${indexData.repos.doppler.commit}`, target: '_blank', rel: 'noopener' }, `doppler ${indexData.repos.doppler.commit?.slice(0, 9)}`),
    ' and ',
    h('a', { href: `https://github.com/${indexData.repos.doe.slug}/commit/${indexData.repos.doe.commit}`, target: '_blank', rel: 'noopener' }, `fawn ${indexData.repos.doe.commit?.slice(0, 9)}`),
    ' · ', h('a', { href: '#/about' }, 'About the tests'));
}

window.benchExplorer = {
  ready: new Promise(resolve => { window.addEventListener('bx-ready', () => resolve(true), { once: true }); }),
  suspendRendering: () => historyController.suspend?.(),
  resumeRendering: () => historyController.resume?.(),
  rendererChoice: () => historyController.choice,
  isSuspended: () => historyController.suspended,
  history: historyController,
  state,
  applyTheme,
};

liveRegion();
applyTheme(readTheme());
window.addEventListener('hashchange', route);
route().then(() => { window.dispatchEvent(new Event('bx-ready')); announce(document.title); });

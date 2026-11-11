// The navigation shared by the pages of this site, and the links between them.

const PAGES = [
  // The front page: the demo's conversation and inspection, with run identity.
  { id: 'ask', label: 'Ask', href: './', previewHref: './index-preview.html', what: 'Ask a model and look inside the answer' },
  { id: 'run', label: 'Benchmark', href: './benchmark.html', what: 'Benchmark this device with one fixed workload' },
  { id: 'explore', label: 'Explore', href: './explore.html', what: 'Open and compare saved runs', flag: 'views.experimental' },
  { id: 'compare', label: 'Compare', href: './compare.html', what: 'Put benchmark results side by side' },
];

// A link to another page that keeps a visitor's preview choices, and adds the
// preview a page needs when its switch is off.
export function pageHref(id, flags, search = globalThis.location?.search ?? '') {
  const page = PAGES.find((item) => item.id === id);
  const asked = new Set((new URLSearchParams(search).get('preview') ?? '').split(',').map((name) => name.trim()).filter(Boolean));
  if (page.flag && flags?.[page.flag] && !flags[page.flag].enabled) asked.add(page.flag);
  const query = new URLSearchParams();
  if (asked.size) query.set('preview', [...asked].join(','));
  // A visitor testing the preview runtime keeps it from page to page.
  const runtime = new URLSearchParams(search).get('runtime');
  if (runtime && /^[a-z-]+$/.test(runtime)) query.set('runtime', runtime);
  const text = query.toString().replace(/%2C/g, ',');
  // The front page comes in two builds, one per runtime; the visitor's choice picks the build.
  const href = runtime === 'preview' && page.previewHref ? page.previewHref : page.href;
  return text ? `${href}?${text}` : href;
}

export function mountNav(current, flags) {
  const nav = document.createElement('nav');
  nav.className = 'site';
  nav.setAttribute('aria-label', 'Sections');
  const brand = document.createElement('span');
  brand.className = 'brand';
  brand.textContent = 'Doppler';
  nav.append(brand);
  for (const page of PAGES) {
    const link = document.createElement('a');
    link.href = pageHref(page.id, flags);
    const preview = page.flag && flags?.[page.flag]?.source === 'preview';
    const off = page.flag && flags?.[page.flag] && !flags[page.flag].enabled;
    link.textContent = `${page.label}${preview || off ? ' (preview)' : ''}`;
    link.title = page.what;
    if (page.id === current) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  const note = document.createElement('span');
  note.className = 'note';
  note.textContent = 'Prototype. Nothing is uploaded.';
  nav.append(note);
  document.querySelector('main').prepend(nav);
}

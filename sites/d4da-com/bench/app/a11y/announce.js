// One polite live region for the whole page. Charts and views announce through it.
let region = null;
let timer = 0;

export function liveRegion() {
  if (!region) {
    region = document.createElement('div');
    region.id = 'bx-live';
    region.className = 'bx-visually-hidden';
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    document.body.append(region);
  }
  return region;
}

export function announce(message) {
  const node = liveRegion();
  clearTimeout(timer);
  // Clearing first makes repeated identical messages re-announce.
  node.textContent = '';
  timer = setTimeout(() => { node.textContent = message; }, 30);
}

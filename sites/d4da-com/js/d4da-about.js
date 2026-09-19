let installed = false;

export function mountAboutEffects() {
  if (installed) return;
  installed = true;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  
  let frame = 0;
  let pointer = null;
  let activePortrait = null;
  
  function resetPortrait() {
    if (!activePortrait) return;
    activePortrait.removeAttribute('data-prism-active');
    activePortrait.style.removeProperty('--photo-rx');
    activePortrait.style.removeProperty('--photo-ry');
    activePortrait = null;
  }
  
  function hide() {
    pointer = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    resetPortrait();
  }
  
  function paint() {
    frame = 0;
    if (!pointer || !finePointer.matches || reducedMotion.matches) return hide();
    const { x, y, portrait } = pointer;
    if (portrait !== activePortrait) {
      resetPortrait();
      activePortrait = portrait;
    }
    if (!activePortrait) return;
    const rect = activePortrait.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (y - rect.top) / rect.height));
    const angle = Math.atan2(py - 0.5, px - 0.5) * 180 / Math.PI + 90;
    activePortrait.style.setProperty('--prism-x', (px * 100).toFixed(2) + '%');
    activePortrait.style.setProperty('--prism-y', (py * 100).toFixed(2) + '%');
    activePortrait.style.setProperty('--prism-angle', angle.toFixed(2) + 'deg');
    activePortrait.style.setProperty('--photo-rx', ((0.5 - py) * 3).toFixed(2) + 'deg');
    activePortrait.style.setProperty('--photo-ry', ((px - 0.5) * 3).toFixed(2) + 'deg');
    activePortrait.setAttribute('data-prism-active', '');
  }
  
  document.addEventListener('pointermove', event => {
    if (document.body.dataset.route !== 'about' || event.pointerType === 'touch' ||
        !finePointer.matches || reducedMotion.matches) return hide();
    pointer = {
      x: event.clientX,
      y: event.clientY,
      portrait: event.target instanceof Element
        ? event.target.closest('.about-person')?.querySelector('.about-portrait') || null
        : null,
    };
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('scroll', hide, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  finePointer.addEventListener('change', hide);
  reducedMotion.addEventListener('change', hide);
  
  window.addEventListener('d4da:routechange', hide);
}

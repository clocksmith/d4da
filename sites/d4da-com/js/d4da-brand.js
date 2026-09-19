// Shared wordmark behavior for the world navigation and standalone pages.
const mounted = new WeakSet();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let exponentLeft = false;

export function mountBrand(root) {
  if (!root || mounted.has(root)) return;
  mounted.add(root);
  root.classList.add('tree-root');
  root.setAttribute('aria-label', 'D4DA home');
  root.innerHTML = [
    '<span class="tree-root-hex" aria-hidden="true">0x</span>',
    '<span class="tree-root-d tree-root-d1" aria-hidden="true">D</span>',
    '<span class="tree-root-four" aria-hidden="true">',
    '<span class="tree-root-four-base">4</span>',
    '<span class="tree-root-four-sup">4</span></span>',
    '<span class="tree-root-d tree-root-d2" aria-hidden="true">D</span>',
    '<span class="tree-root-a" aria-hidden="true">A</span>',
  ].join('');
  const four = root.querySelector('.tree-root-four');
  const exponent = root.querySelector('.tree-root-four-sup');
  const letterA = root.querySelector('.tree-root-a');
  let angle = 0;
  let lastTime = 0;
  let frame = 0;
  let hovered = false;
  let focused = false;

  function tick(now) {
    frame = 0;
    if (!root.isConnected || document.hidden || reducedMotion.matches) {
      angle = 0;
      lastTime = 0;
      letterA.style.transform = '';
      return;
    }
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
    lastTime = now;
    if (hovered || focused) {
      angle += 360 * dt;
    } else {
      const difference = Math.round(angle / 360) * 360 - angle;
      if (Math.abs(difference) < 0.5) {
        angle = 0;
        lastTime = 0;
        letterA.style.transform = 'rotateY(0deg)';
        return;
      }
      angle += difference * Math.min(1, dt * 4);
    }
    letterA.style.transform = 'rotateY(' + angle + 'deg)';
    frame = requestAnimationFrame(tick);
  }

  function start() {
    if (reducedMotion.matches || frame) return;
    lastTime = 0;
    frame = requestAnimationFrame(tick);
  }

  four.addEventListener('pointerenter', () => {
    exponentLeft = !exponentLeft;
    exponent.classList.toggle('is-left', exponentLeft);
  });
  letterA.addEventListener('pointerenter', () => { hovered = true; start(); });
  letterA.addEventListener('pointerleave', () => { hovered = false; });
  root.addEventListener('focus', () => { focused = true; start(); });
  root.addEventListener('blur', () => { focused = false; });
}

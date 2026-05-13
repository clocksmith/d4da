// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const width = params.width ?? 300;
    const height = params.height ?? 200;
    const padding = 8;

    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.style.display = 'block';

    function render(points, w, h) {
      // Remove existing circles
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      const pts = points ?? [];
      if (pts.length === 0) return;

      const xs = pts.map(function (p) { return p.x ?? p[0] ?? 0; });
      const ys = pts.map(function (p) { return p.y ?? p[1] ?? 0; });
      const xMin = Math.min(...xs);
      const xMax = Math.max(...xs);
      const yMin = Math.min(...ys);
      const yMax = Math.max(...ys);
      const xRange = xMax - xMin || 1;
      const yRange = yMax - yMin || 1;
      const usableW = w - padding * 2;
      const usableH = h - padding * 2;
      const r = params.radius ?? 4;
      const color = params.color ?? '#0066cc';

      for (let i = 0; i < pts.length; i++) {
        const cx = padding + ((xs[i] - xMin) / xRange) * usableW;
        const cy = padding + usableH - ((ys[i] - yMin) / yRange) * usableH;
        const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', cx);
        circle.setAttribute('cy', cy);
        circle.setAttribute('r', r);
        circle.setAttribute('fill', color);
        svg.appendChild(circle);
      }
    }

    render(params.points, width, height);
    root.appendChild(svg);

    return {
      update(params) {
        const w = params.width ?? 300;
        const h = params.height ?? 200;
        svg.setAttribute('width', w);
        svg.setAttribute('height', h);
        svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
        render(params.points, w, h);
      },
      destroy() {
        svg.remove();
      }
    };
  }
};

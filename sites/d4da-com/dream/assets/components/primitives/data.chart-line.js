// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const width = params.width ?? 300;
    const height = params.height ?? 200;
    const padding = 4;

    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.style.display = 'block';

    const polyline = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', params.color ?? '#0066cc');
    polyline.setAttribute('stroke-width', params.strokeWidth ?? 2);
    polyline.setAttribute('stroke-linejoin', 'round');
    polyline.setAttribute('stroke-linecap', 'round');
    svg.appendChild(polyline);

    function render(values) {
      const pts = values ?? [];
      if (pts.length === 0) {
        polyline.setAttribute('points', '');
        return;
      }
      const max = Math.max(...pts, 1);
      const min = Math.min(...pts, 0);
      const range = max - min || 1;
      const usableW = width - padding * 2;
      const usableH = height - padding * 2;
      const step = pts.length > 1 ? usableW / (pts.length - 1) : 0;

      const points = [];
      for (let i = 0; i < pts.length; i++) {
        const x = padding + i * step;
        const y = padding + usableH - ((pts[i] - min) / range) * usableH;
        points.push(x + ',' + y);
      }
      polyline.setAttribute('points', points.join(' '));
    }

    render(params.values);
    root.appendChild(svg);

    return {
      update(params) {
        const w = params.width ?? 300;
        const h = params.height ?? 200;
        svg.setAttribute('width', w);
        svg.setAttribute('height', h);
        svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
        polyline.setAttribute('stroke', params.color ?? '#0066cc');
        polyline.setAttribute('stroke-width', params.strokeWidth ?? 2);
        render(params.values);
      },
      destroy() {
        svg.remove();
      }
    };
  }
};

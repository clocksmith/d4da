// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const container = doc.createElement('div');
    container.style.display = 'flex';
    container.style.alignItems = 'flex-end';
    container.style.gap = '4px';
    container.style.height = (params.height ?? 200) + 'px';
    container.style.padding = '8px 0';

    function render(values, labels) {
      container.innerHTML = '';
      const items = values ?? [];
      if (items.length === 0) return;
      const max = Math.max(...items, 1);
      const barLabels = labels ?? [];
      const barColor = params.color ?? '#0066cc';

      for (let i = 0; i < items.length; i++) {
        const col = doc.createElement('div');
        col.style.display = 'flex';
        col.style.flexDirection = 'column';
        col.style.alignItems = 'center';
        col.style.flex = '1';
        col.style.minWidth = '0';
        col.style.height = '100%';
        col.style.justifyContent = 'flex-end';

        const bar = doc.createElement('div');
        const pct = (items[i] / max) * 100;
        bar.style.width = '100%';
        bar.style.height = pct + '%';
        bar.style.background = barColor;
        bar.style.borderRadius = '2px 2px 0 0';
        bar.style.minHeight = '2px';
        col.appendChild(bar);

        if (barLabels[i] != null) {
          const lbl = doc.createElement('div');
          lbl.textContent = String(barLabels[i]);
          lbl.style.fontSize = '0.7em';
          lbl.style.marginTop = '4px';
          lbl.style.textAlign = 'center';
          lbl.style.overflow = 'hidden';
          lbl.style.textOverflow = 'ellipsis';
          lbl.style.whiteSpace = 'nowrap';
          lbl.style.width = '100%';
          col.appendChild(lbl);
        }

        container.appendChild(col);
      }
    }

    render(params.values, params.labels);
    root.appendChild(container);

    return {
      update(params) {
        container.style.height = (params.height ?? 200) + 'px';
        render(params.values, params.labels);
      },
      destroy() {
        container.remove();
      }
    };
  }
};

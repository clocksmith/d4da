// Pure DOM primitive. No side effects, no semantic knowledge.
const statusColors = {
  success: '#2e7d32',
  warning: '#f57f17',
  error: '#c62828',
  info: '#1565c0',
  neutral: '#757575'
};

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const row = doc.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '8px';
    row.style.padding = '6px 0';

    const dot = doc.createElement('span');
    dot.style.display = 'inline-block';
    dot.style.width = '8px';
    dot.style.height = '8px';
    dot.style.borderRadius = '50%';
    dot.style.flexShrink = '0';
    const status = params.status ?? 'neutral';
    dot.style.background = statusColors[status] ?? statusColors.neutral;
    row.appendChild(dot);

    const label = doc.createElement('span');
    label.textContent = params.label ?? '';
    label.style.flex = '1';
    label.style.fontSize = '14px';
    row.appendChild(label);

    let value = null;
    if (params.value != null) {
      value = doc.createElement('span');
      value.textContent = String(params.value);
      value.style.fontSize = '14px';
      value.style.color = '#666';
      row.appendChild(value);
    }

    root.appendChild(row);

    return {
      update(params) {
        const s = params.status ?? 'neutral';
        dot.style.background = statusColors[s] ?? statusColors.neutral;
        label.textContent = params.label ?? '';

        if (params.value != null) {
          if (!value) {
            value = doc.createElement('span');
            value.style.fontSize = '14px';
            value.style.color = '#666';
            row.appendChild(value);
          }
          value.textContent = String(params.value);
        } else if (value) {
          value.remove();
          value = null;
        }
      },
      destroy() {
        row.remove();
      }
    };
  }
};

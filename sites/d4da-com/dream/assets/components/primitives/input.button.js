// Pure DOM primitive. No side effects, no semantic knowledge.
const variantStyles = {
  primary: { background: '#0066cc', color: '#ffffff', border: 'none' },
  secondary: { background: '#e0e0e0', color: '#333333', border: 'none' },
  ghost: { background: 'transparent', color: '#0066cc', border: '1px solid #0066cc' }
};

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('button');
    el.type = params.type ?? 'button';
    el.textContent = params.label ?? '';
    if (params.disabled) el.disabled = true;

    const v = variantStyles[params.variant] ?? variantStyles.primary;
    el.style.background = v.background;
    el.style.color = v.color;
    el.style.border = v.border;
    el.style.padding = '8px 16px';
    el.style.borderRadius = '4px';
    el.style.cursor = params.disabled ? 'not-allowed' : 'pointer';
    el.style.fontSize = '14px';

    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.label ?? '';
        el.disabled = !!params.disabled;
        const v = variantStyles[params.variant] ?? variantStyles.primary;
        el.style.background = v.background;
        el.style.color = v.color;
        el.style.border = v.border;
        el.style.cursor = params.disabled ? 'not-allowed' : 'pointer';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

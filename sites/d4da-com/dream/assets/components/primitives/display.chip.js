// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('span');
    el.textContent = params.label ?? '';
    el.style.display = 'inline-block';
    el.style.padding = '4px 12px';
    el.style.borderRadius = '16px';
    el.style.fontSize = '0.85em';
    el.style.lineHeight = '1.4';
    el.style.background = params.color ?? '#e0e0e0';
    el.style.color = params.textColor ?? '#333';
    el.style.border = 'none';
    el.style.whiteSpace = 'nowrap';
    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.label ?? '';
        el.style.background = params.color ?? '#e0e0e0';
        el.style.color = params.textColor ?? '#333';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

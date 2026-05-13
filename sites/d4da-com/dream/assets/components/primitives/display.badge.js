// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('span');
    el.textContent = params.count != null ? String(params.count) : '';
    el.style.display = 'inline-flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.minWidth = '20px';
    el.style.height = '20px';
    el.style.padding = '0 6px';
    el.style.borderRadius = '10px';
    el.style.fontSize = '0.75em';
    el.style.fontWeight = '600';
    el.style.lineHeight = '1';
    el.style.background = params.color ?? '#e53935';
    el.style.color = params.textColor ?? '#ffffff';
    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.count != null ? String(params.count) : '';
        el.style.background = params.color ?? '#e53935';
        el.style.color = params.textColor ?? '#ffffff';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

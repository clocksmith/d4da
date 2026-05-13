// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('span');
    el.textContent = params.name ?? '';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', params.label ?? params.name ?? 'icon');
    el.style.display = 'inline-flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.fontSize = (params.size ?? 24) + 'px';
    el.style.width = (params.size ?? 24) + 'px';
    el.style.height = (params.size ?? 24) + 'px';
    el.style.lineHeight = '1';
    if (params.color) el.style.color = params.color;
    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.name ?? '';
        el.setAttribute('aria-label', params.label ?? params.name ?? 'icon');
        el.style.fontSize = (params.size ?? 24) + 'px';
        el.style.width = (params.size ?? 24) + 'px';
        el.style.height = (params.size ?? 24) + 'px';
        el.style.color = params.color ?? '';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

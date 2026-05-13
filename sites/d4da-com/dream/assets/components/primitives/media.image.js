// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('img');
    el.src = params.src ?? '';
    el.alt = params.alt ?? '';
    if (params.width) el.style.width = typeof params.width === 'number' ? params.width + 'px' : params.width;
    if (params.height) el.style.height = typeof params.height === 'number' ? params.height + 'px' : params.height;
    el.style.objectFit = params.fit ?? 'cover';
    el.style.display = 'block';
    if (params.borderRadius) el.style.borderRadius = params.borderRadius;
    root.appendChild(el);

    return {
      update(params) {
        el.src = params.src ?? '';
        el.alt = params.alt ?? '';
        el.style.width = params.width ? (typeof params.width === 'number' ? params.width + 'px' : params.width) : '';
        el.style.height = params.height ? (typeof params.height === 'number' ? params.height + 'px' : params.height) : '';
        el.style.objectFit = params.fit ?? 'cover';
        el.style.borderRadius = params.borderRadius ?? '';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

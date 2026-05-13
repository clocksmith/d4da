// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    el.style.position = 'relative';
    el.style.width = params.width ?? '100%';
    el.style.height = params.height ?? 'auto';
    root.appendChild(el);

    return {
      update(params) {
        el.style.width = params.width ?? '100%';
        el.style.height = params.height ?? 'auto';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

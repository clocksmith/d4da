// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    el.style.display = 'grid';
    el.style.gridTemplateColumns = 'repeat(' + (params.columns ?? 1) + ', 1fr)';
    el.style.gap = (params.gap ?? 0) + 'px';
    root.appendChild(el);

    return {
      update(params) {
        el.style.gridTemplateColumns = 'repeat(' + (params.columns ?? 1) + ', 1fr)';
        el.style.gap = (params.gap ?? 0) + 'px';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

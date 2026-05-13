// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.gap = (params.gap ?? 0) + 'px';
    el.style.alignItems = params.align ?? 'stretch';
    el.style.flexWrap = params.wrap ? 'wrap' : 'nowrap';
    root.appendChild(el);

    return {
      update(params) {
        el.style.gap = (params.gap ?? 0) + 'px';
        el.style.alignItems = params.align ?? 'stretch';
        el.style.flexWrap = params.wrap ? 'wrap' : 'nowrap';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

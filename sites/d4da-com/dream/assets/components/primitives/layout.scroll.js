// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    const dir = params.direction ?? 'vertical';
    if (dir === 'horizontal') {
      el.style.overflowX = 'auto';
      el.style.overflowY = 'hidden';
      if (params.maxWidth) el.style.maxWidth = params.maxWidth + 'px';
    } else {
      el.style.overflowY = 'auto';
      el.style.overflowX = 'hidden';
      if (params.maxHeight) el.style.maxHeight = params.maxHeight + 'px';
    }
    root.appendChild(el);

    return {
      update(params) {
        const dir = params.direction ?? 'vertical';
        el.style.overflowX = dir === 'horizontal' ? 'auto' : 'hidden';
        el.style.overflowY = dir === 'vertical' ? 'auto' : 'hidden';
        el.style.maxHeight = dir === 'vertical' && params.maxHeight ? params.maxHeight + 'px' : '';
        el.style.maxWidth = dir === 'horizontal' && params.maxWidth ? params.maxWidth + 'px' : '';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

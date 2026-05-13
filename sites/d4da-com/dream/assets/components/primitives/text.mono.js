// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const block = params.block ?? false;
    let el = doc.createElement(block ? 'pre' : 'code');
    el.textContent = params.text ?? '';
    el.style.fontFamily = 'monospace';
    root.appendChild(el);

    return {
      update(params) {
        const newBlock = params.block ?? false;
        const tag = newBlock ? 'pre' : 'code';
        if (el.tagName.toLowerCase() !== tag) {
          const next = doc.createElement(tag);
          next.textContent = params.text ?? '';
          next.style.fontFamily = 'monospace';
          el.replaceWith(next);
          el = next;
        } else {
          el.textContent = params.text ?? '';
        }
      },
      destroy() {
        el.remove();
      }
    };
  }
};

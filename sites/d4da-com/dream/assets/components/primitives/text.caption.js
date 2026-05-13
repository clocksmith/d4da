// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('small');
    el.textContent = params.text ?? '';
    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.text ?? '';
      },
      destroy() {
        el.remove();
      }
    };
  }
};

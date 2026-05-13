// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('label');
    el.textContent = params.text ?? '';
    el.style.fontWeight = 'bold';
    el.style.textTransform = 'uppercase';
    el.style.fontSize = '0.75em';
    el.style.letterSpacing = '0.05em';
    if (params.htmlFor) el.htmlFor = params.htmlFor;
    root.appendChild(el);

    return {
      update(params) {
        el.textContent = params.text ?? '';
        if (params.htmlFor) el.htmlFor = params.htmlFor;
      },
      destroy() {
        el.remove();
      }
    };
  }
};

// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const level = Math.max(1, Math.min(6, params.level ?? 2));
    let el = doc.createElement('h' + level);
    el.textContent = params.text ?? '';
    root.appendChild(el);

    return {
      update(params) {
        const newLevel = Math.max(1, Math.min(6, params.level ?? 2));
        const tag = 'h' + newLevel;
        if (el.tagName.toLowerCase() !== tag) {
          const next = doc.createElement(tag);
          next.textContent = params.text ?? '';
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

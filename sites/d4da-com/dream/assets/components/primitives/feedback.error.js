// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    el.style.padding = '12px 16px';
    el.style.borderRadius = '4px';
    el.style.background = '#fdecea';
    el.style.border = '1px solid #f5c6cb';
    el.style.color = '#b71c1c';
    el.style.fontSize = '14px';
    el.style.lineHeight = '1.5';

    let title = null;
    if (params.title) {
      title = doc.createElement('div');
      title.textContent = params.title;
      title.style.fontWeight = '600';
      title.style.marginBottom = '4px';
      el.appendChild(title);
    }

    const message = doc.createElement('div');
    message.textContent = params.message ?? 'An error occurred';
    el.appendChild(message);

    root.appendChild(el);

    return {
      update(params) {
        message.textContent = params.message ?? 'An error occurred';

        if (params.title) {
          if (!title) {
            title = doc.createElement('div');
            title.style.fontWeight = '600';
            title.style.marginBottom = '4px';
            el.insertBefore(title, message);
          }
          title.textContent = params.title;
        } else if (title) {
          title.remove();
          title = null;
        }
      },
      destroy() {
        el.remove();
      }
    };
  }
};

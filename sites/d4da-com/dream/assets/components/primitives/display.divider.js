// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    let vertical = params.orientation === 'vertical';
    let el;

    function create(isVertical) {
      if (isVertical) {
        const d = doc.createElement('div');
        d.style.display = 'inline-block';
        d.style.width = '1px';
        d.style.alignSelf = 'stretch';
        d.style.minHeight = params.size ?? '100%';
        d.style.background = params.color ?? '#e0e0e0';
        return d;
      }
      const hr = doc.createElement('hr');
      hr.style.border = 'none';
      hr.style.borderTop = '1px solid ' + (params.color ?? '#e0e0e0');
      hr.style.margin = (params.spacing ?? 8) + 'px 0';
      return hr;
    }

    el = create(vertical);
    root.appendChild(el);

    return {
      update(params) {
        const newVertical = params.orientation === 'vertical';
        if (newVertical !== vertical) {
          const next = create(newVertical);
          el.replaceWith(next);
          el = next;
          vertical = newVertical;
        } else if (vertical) {
          el.style.background = params.color ?? '#e0e0e0';
          el.style.minHeight = params.size ?? '100%';
        } else {
          el.style.borderTop = '1px solid ' + (params.color ?? '#e0e0e0');
          el.style.margin = (params.spacing ?? 8) + 'px 0';
        }
      },
      destroy() {
        el.remove();
      }
    };
  }
};

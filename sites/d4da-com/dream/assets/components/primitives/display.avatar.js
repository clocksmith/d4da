// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const size = params.size ?? 40;
    const wrapper = doc.createElement('div');
    wrapper.style.display = 'inline-flex';
    wrapper.style.alignItems = 'center';
    wrapper.style.justifyContent = 'center';
    wrapper.style.width = size + 'px';
    wrapper.style.height = size + 'px';
    wrapper.style.borderRadius = '50%';
    wrapper.style.overflow = 'hidden';
    wrapper.style.background = params.background ?? '#ccc';
    wrapper.style.color = params.color ?? '#fff';
    wrapper.style.fontSize = (size * 0.4) + 'px';
    wrapper.style.fontWeight = '600';
    wrapper.style.flexShrink = '0';

    let img = null;
    let initials = null;

    if (params.src) {
      img = doc.createElement('img');
      img.src = params.src;
      img.alt = params.alt ?? '';
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = 'cover';
      wrapper.appendChild(img);
    } else {
      initials = doc.createElement('span');
      initials.textContent = (params.initials ?? '?').slice(0, 2).toUpperCase();
      wrapper.appendChild(initials);
    }

    root.appendChild(wrapper);

    return {
      update(params) {
        const sz = params.size ?? 40;
        wrapper.style.width = sz + 'px';
        wrapper.style.height = sz + 'px';
        wrapper.style.fontSize = (sz * 0.4) + 'px';
        wrapper.style.background = params.background ?? '#ccc';
        wrapper.style.color = params.color ?? '#fff';

        if (params.src) {
          if (!img) {
            if (initials) { initials.remove(); initials = null; }
            img = doc.createElement('img');
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'cover';
            wrapper.appendChild(img);
          }
          img.src = params.src;
          img.alt = params.alt ?? '';
        } else {
          if (img) { img.remove(); img = null; }
          if (!initials) {
            initials = doc.createElement('span');
            wrapper.appendChild(initials);
          }
          initials.textContent = (params.initials ?? '?').slice(0, 2).toUpperCase();
        }
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

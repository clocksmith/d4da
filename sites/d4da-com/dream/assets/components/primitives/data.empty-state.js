// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrapper = doc.createElement('div');
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = 'center';
    wrapper.style.justifyContent = 'center';
    wrapper.style.padding = '32px 16px';
    wrapper.style.textAlign = 'center';
    wrapper.style.color = '#888';

    let icon = null;
    if (params.icon) {
      icon = doc.createElement('div');
      icon.textContent = params.icon;
      icon.style.fontSize = '48px';
      icon.style.marginBottom = '12px';
      wrapper.appendChild(icon);
    }

    const msg = doc.createElement('p');
    msg.textContent = params.message ?? 'No data available';
    msg.style.margin = '0';
    msg.style.fontSize = '1em';
    wrapper.appendChild(msg);

    let sub = null;
    if (params.subtitle) {
      sub = doc.createElement('p');
      sub.textContent = params.subtitle;
      sub.style.margin = '8px 0 0';
      sub.style.fontSize = '0.85em';
      sub.style.color = '#aaa';
      wrapper.appendChild(sub);
    }

    root.appendChild(wrapper);

    return {
      update(params) {
        msg.textContent = params.message ?? 'No data available';

        if (params.icon) {
          if (!icon) {
            icon = doc.createElement('div');
            icon.style.fontSize = '48px';
            icon.style.marginBottom = '12px';
            wrapper.insertBefore(icon, msg);
          }
          icon.textContent = params.icon;
        } else if (icon) {
          icon.remove();
          icon = null;
        }

        if (params.subtitle) {
          if (!sub) {
            sub = doc.createElement('p');
            sub.style.margin = '8px 0 0';
            sub.style.fontSize = '0.85em';
            sub.style.color = '#aaa';
            wrapper.appendChild(sub);
          }
          sub.textContent = params.subtitle;
        } else if (sub) {
          sub.remove();
          sub = null;
        }
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

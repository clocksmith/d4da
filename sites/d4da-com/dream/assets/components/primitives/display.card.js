// Pure DOM primitive. No side effects, no semantic knowledge.
const elevationShadow = {
  0: 'none',
  1: '0 1px 3px rgba(0,0,0,0.12), 0 1px 2px rgba(0,0,0,0.08)',
  2: '0 3px 6px rgba(0,0,0,0.15), 0 2px 4px rgba(0,0,0,0.10)',
  3: '0 10px 20px rgba(0,0,0,0.15), 0 3px 6px rgba(0,0,0,0.10)',
  4: '0 15px 25px rgba(0,0,0,0.15), 0 5px 10px rgba(0,0,0,0.05)'
};

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const card = doc.createElement('div');
    card.style.borderRadius = '8px';
    card.style.border = '1px solid #e0e0e0';
    card.style.overflow = 'hidden';
    const elev = Math.max(0, Math.min(4, params.elevation ?? 1));
    card.style.boxShadow = elevationShadow[elev];

    let header = null;
    if (params.title) {
      header = doc.createElement('div');
      header.style.padding = '12px 16px';
      header.style.fontWeight = '600';
      header.style.borderBottom = '1px solid #e0e0e0';
      header.textContent = params.title;
      card.appendChild(header);
    }

    const body = doc.createElement('div');
    body.style.padding = params.padding ?? '16px';
    card.appendChild(body);

    root.appendChild(card);

    return {
      update(params) {
        const elev = Math.max(0, Math.min(4, params.elevation ?? 1));
        card.style.boxShadow = elevationShadow[elev];

        if (params.title) {
          if (!header) {
            header = doc.createElement('div');
            header.style.padding = '12px 16px';
            header.style.fontWeight = '600';
            header.style.borderBottom = '1px solid #e0e0e0';
            card.insertBefore(header, body);
          }
          header.textContent = params.title;
        } else if (header) {
          header.remove();
          header = null;
        }
        body.style.padding = params.padding ?? '16px';
      },
      destroy() {
        card.remove();
      }
    };
  }
};

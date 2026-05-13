// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrapper = doc.createElement('div');

    const label = doc.createElement('label');
    label.textContent = params.label ?? '';
    label.style.display = 'block';
    label.style.marginBottom = '4px';
    label.style.fontSize = '0.85em';
    label.style.fontWeight = '600';
    wrapper.appendChild(label);

    const select = doc.createElement('select');
    if (params.name) select.name = params.name;
    if (params.disabled) select.disabled = true;
    select.style.display = 'block';
    select.style.width = '100%';
    select.style.padding = '6px 8px';
    select.style.border = '1px solid #ccc';
    select.style.borderRadius = '4px';
    select.style.fontSize = '14px';
    select.style.boxSizing = 'border-box';

    function renderOptions(options, selected) {
      select.innerHTML = '';
      const items = options ?? [];
      for (let i = 0; i < items.length; i++) {
        const opt = doc.createElement('option');
        const item = items[i];
        if (typeof item === 'string') {
          opt.value = item;
          opt.textContent = item;
        } else {
          opt.value = item.value ?? '';
          opt.textContent = item.label ?? item.value ?? '';
        }
        if (selected !== undefined && opt.value === selected) opt.selected = true;
        select.appendChild(opt);
      }
    }

    renderOptions(params.options, params.value);
    wrapper.appendChild(select);
    root.appendChild(wrapper);

    return {
      update(params) {
        label.textContent = params.label ?? '';
        select.disabled = !!params.disabled;
        if (params.name) select.name = params.name;
        renderOptions(params.options, params.value);
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

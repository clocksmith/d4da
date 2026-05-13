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

    const input = doc.createElement('input');
    input.type = params.inputType ?? 'text';
    input.placeholder = params.placeholder ?? '';
    input.value = params.value ?? '';
    if (params.disabled) input.disabled = true;
    if (params.name) input.name = params.name;
    input.style.display = 'block';
    input.style.width = '100%';
    input.style.padding = '6px 8px';
    input.style.border = '1px solid #ccc';
    input.style.borderRadius = '4px';
    input.style.fontSize = '14px';
    input.style.boxSizing = 'border-box';
    wrapper.appendChild(input);

    root.appendChild(wrapper);

    return {
      update(params) {
        label.textContent = params.label ?? '';
        input.placeholder = params.placeholder ?? '';
        input.value = params.value ?? '';
        input.disabled = !!params.disabled;
        if (params.name) input.name = params.name;
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

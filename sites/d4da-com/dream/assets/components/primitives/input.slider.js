// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrapper = doc.createElement('div');

    const label = doc.createElement('label');
    label.style.display = 'block';
    label.style.marginBottom = '4px';
    label.style.fontSize = '0.85em';
    label.style.fontWeight = '600';
    label.textContent = params.label ?? '';
    wrapper.appendChild(label);

    const input = doc.createElement('input');
    input.type = 'range';
    input.min = params.min ?? 0;
    input.max = params.max ?? 100;
    input.step = params.step ?? 1;
    input.value = params.value ?? params.min ?? 0;
    if (params.disabled) input.disabled = true;
    if (params.name) input.name = params.name;
    input.style.width = '100%';
    wrapper.appendChild(input);

    const valueDisplay = doc.createElement('span');
    valueDisplay.style.fontSize = '0.85em';
    valueDisplay.textContent = input.value;
    wrapper.appendChild(valueDisplay);

    input.addEventListener('input', function () {
      valueDisplay.textContent = input.value;
    });

    root.appendChild(wrapper);

    return {
      update(params) {
        label.textContent = params.label ?? '';
        input.min = params.min ?? 0;
        input.max = params.max ?? 100;
        input.step = params.step ?? 1;
        input.value = params.value ?? params.min ?? 0;
        input.disabled = !!params.disabled;
        valueDisplay.textContent = input.value;
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

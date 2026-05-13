// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrapper = doc.createElement('label');
    wrapper.style.display = 'inline-flex';
    wrapper.style.alignItems = 'center';
    wrapper.style.gap = '8px';
    wrapper.style.cursor = 'pointer';

    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.checked = !!params.checked;
    if (params.disabled) input.disabled = true;
    if (params.name) input.name = params.name;

    const track = doc.createElement('span');
    track.style.display = 'inline-block';
    track.style.width = '36px';
    track.style.height = '20px';
    track.style.borderRadius = '10px';
    track.style.background = input.checked ? '#0066cc' : '#ccc';
    track.style.position = 'relative';
    track.style.transition = 'background 0.2s';

    const thumb = doc.createElement('span');
    thumb.style.display = 'block';
    thumb.style.width = '16px';
    thumb.style.height = '16px';
    thumb.style.borderRadius = '50%';
    thumb.style.background = '#fff';
    thumb.style.position = 'absolute';
    thumb.style.top = '2px';
    thumb.style.left = input.checked ? '18px' : '2px';
    thumb.style.transition = 'left 0.2s';
    track.appendChild(thumb);

    // Hide the native checkbox visually
    input.style.position = 'absolute';
    input.style.opacity = '0';
    input.style.width = '0';
    input.style.height = '0';

    input.addEventListener('change', function () {
      track.style.background = input.checked ? '#0066cc' : '#ccc';
      thumb.style.left = input.checked ? '18px' : '2px';
    });

    wrapper.appendChild(input);
    wrapper.appendChild(track);

    const labelText = doc.createElement('span');
    labelText.textContent = params.label ?? '';
    wrapper.appendChild(labelText);

    root.appendChild(wrapper);

    return {
      update(params) {
        input.checked = !!params.checked;
        input.disabled = !!params.disabled;
        track.style.background = input.checked ? '#0066cc' : '#ccc';
        thumb.style.left = input.checked ? '18px' : '2px';
        labelText.textContent = params.label ?? '';
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const size = params.size ?? 24;
    const color = params.color ?? '#0066cc';
    const thickness = params.thickness ?? 3;

    const wrapper = doc.createElement('div');
    wrapper.style.display = 'inline-flex';
    wrapper.style.alignItems = 'center';
    wrapper.style.justifyContent = 'center';

    const spinner = doc.createElement('div');
    spinner.style.width = size + 'px';
    spinner.style.height = size + 'px';
    spinner.style.border = thickness + 'px solid #e0e0e0';
    spinner.style.borderTopColor = color;
    spinner.style.borderRadius = '50%';
    spinner.style.boxSizing = 'border-box';

    // Inject keyframes if not already present
    const animName = 'dream-spin';
    if (!doc.getElementById('dream-spin-style')) {
      const style = doc.createElement('style');
      style.id = 'dream-spin-style';
      style.textContent = '@keyframes ' + animName + ' { to { transform: rotate(360deg); } }';
      (doc.head || doc.documentElement).appendChild(style);
    }
    spinner.style.animation = animName + ' 0.8s linear infinite';

    wrapper.appendChild(spinner);
    root.appendChild(wrapper);

    return {
      update(params) {
        const sz = params.size ?? 24;
        const c = params.color ?? '#0066cc';
        const t = params.thickness ?? 3;
        spinner.style.width = sz + 'px';
        spinner.style.height = sz + 'px';
        spinner.style.border = t + 'px solid #e0e0e0';
        spinner.style.borderTopColor = c;
      },
      destroy() {
        wrapper.remove();
      }
    };
  }
};

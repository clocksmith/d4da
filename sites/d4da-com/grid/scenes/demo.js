export function build(scene) {
  scene.setSky({ top: [0.42, 0.6, 0.92], bottom: [0.96, 0.86, 0.7] });
  scene.setLight({ direction: [-0.4, -1, -0.3], color: [1, 0.96, 0.86], intensity: 1.2 });
  scene.setAmbient([0.22, 0.25, 0.32]);

  scene.terrain({
    size: 240,
    segments: 96,
    height: (x, z) => Math.sin(x * 0.06) * Math.cos(z * 0.06) * 4 + Math.sin((x + z) * 0.02) * 2,
    color: [0.32, 0.5, 0.28],
  });

  scene.box({ size: [3, 3, 3], position: [0, 1.5, 0], color: [0.85, 0.3, 0.25] });
  scene.box({ size: [2, 4, 2], position: [-6, 2, 4], color: [0.95, 0.75, 0.35] });
  scene.box({ size: [1.5, 1.5, 1.5], position: [5, 0.75, -3], color: [0.4, 0.45, 0.85] });
  scene.sphere({ radius: 1.4, position: [4, 1.6, 4], color: [0.4, 0.7, 0.95] });
  scene.sphere({ radius: 0.8, position: [-3, 1, -2], color: [0.95, 0.5, 0.7] });

  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = 14 + Math.random() * 5;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = 1 + Math.random() * 2.5;
    scene.box({ size: [0.5, h, 0.5], position: [x, h / 2, z], color: [0.55, 0.38, 0.22] });
  }

  scene.camera.position[0] = 14;
  scene.camera.position[1] = 9;
  scene.camera.position[2] = 18;
  scene.camera.lookAt([0, 1, 0]);
}

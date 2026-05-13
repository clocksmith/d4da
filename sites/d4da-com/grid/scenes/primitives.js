export function build(scene) {
  scene.setSky({ top: [0.16, 0.18, 0.28], bottom: [0.42, 0.32, 0.38] });
  scene.setLight({ direction: [-0.3, -1, -0.4], color: [1, 0.95, 0.85], intensity: 1.1 });
  scene.setAmbient([0.18, 0.2, 0.26]);

  scene.plane({ size: [60, 60], color: [0.18, 0.2, 0.22] });

  const palette = [
    [0.92, 0.36, 0.32],
    [0.95, 0.72, 0.32],
    [0.42, 0.78, 0.4],
    [0.32, 0.6, 0.92],
    [0.7, 0.45, 0.92],
    [0.95, 0.5, 0.7],
  ];
  const z = -3;
  scene.box({ size: [2, 2, 2], position: [-10, 1, z], color: palette[0] });
  scene.sphere({ radius: 1.2, position: [-6, 1.2, z], color: palette[1] });
  scene.cylinder({ radius: 1, height: 2.4, position: [-2, 1.2, z], color: palette[2] });
  scene.cone({ radius: 1.1, height: 2.4, position: [2, 1.2, z], color: palette[3] });
  scene.capsule({ radius: 0.8, length: 1.4, position: [6, 1.5, z], color: palette[4] });
  scene.torus({ majorRadius: 1, minorRadius: 0.32, position: [10, 1.2, z], rotation: [Math.PI / 2, 0, 0], color: palette[5] });

  scene.sphere({ radius: 0.6, position: [0, 6, 0], color: [1, 0.85, 0.4], material: 'emissive', emissiveStrength: 2.4 });

  const treeInstances = [];
  for (let i = 0; i < 800; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 14 + Math.random() * 12;
    const x = Math.cos(a) * r;
    const z2 = Math.sin(a) * r;
    const h = 0.8 + Math.random() * 1.6;
    treeInstances.push({
      position: [x, h, z2],
      scale: [0.3 + Math.random() * 0.2, h, 0.3 + Math.random() * 0.2],
      color: [0.18 + Math.random() * 0.15, 0.32 + Math.random() * 0.15, 0.2],
    });
  }
  scene.scatter({ shape: 'cone', radius: 1, height: 1, instances: treeInstances });

  const fireflies = [];
  for (let i = 0; i < 60; i++) {
    fireflies.push({
      position: [(Math.random() - 0.5) * 30, 1 + Math.random() * 4, (Math.random() - 0.5) * 30],
      scale: 0.08,
      color: [1, 0.9, 0.45],
    });
  }
  scene.scatter({ shape: 'sphere', radius: 1, instances: fireflies, material: 'emissive', emissiveStrength: 3 });

  scene.camera.position[0] = 6;
  scene.camera.position[1] = 4;
  scene.camera.position[2] = 14;
  scene.camera.lookAt([0, 1, 0]);
}

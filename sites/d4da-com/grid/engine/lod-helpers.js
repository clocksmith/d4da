export function projectedScreenSize(bboxRadius, distance, fovYRad, screenHeight) {
  if (distance <= 0) return screenHeight;
  return (bboxRadius / distance) * (screenHeight / (2 * Math.tan(fovYRad / 2)));
}

export function selectLOD(entry, position, camera, screenHeight) {
  if (!entry?.lods?.length) return entry;
  const dx = position[0] - camera.position[0];
  const dy = position[1] - camera.position[1];
  const dz = position[2] - camera.position[2];
  const distance = Math.hypot(dx, dy, dz);
  const radius = entry.bbox ? bboxRadius(entry.bbox) : 1;
  const sizePixels = projectedScreenSize(radius, distance, camera.fov, screenHeight);
  let best = entry.lods[0];
  for (const lod of entry.lods) {
    if (sizePixels >= (lod.minSize ?? 0) && sizePixels < (lod.maxSize ?? Infinity)) {
      best = lod;
    }
  }
  return best;
}

export function bboxRadius(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 6) return 1;
  const dx = bbox[3] - bbox[0];
  const dy = bbox[4] - bbox[1];
  const dz = bbox[5] - bbox[2];
  return 0.5 * Math.hypot(dx, dy, dz);
}

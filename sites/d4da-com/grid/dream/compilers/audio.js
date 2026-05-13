export function compileAudio(node, spec) {
  spec.audio = spec.audio || { ambient: [], zones: [] };
  if (node.params.ambient) {
    for (const layer of node.params.ambient) {
      spec.audio.ambient.push({
        id: layer.id,
        url: layer.url,
        gain: layer.gain ?? 0.5,
        position: layer.position || null,
      });
    }
  }
  if (node.params.zone) {
    spec.audio.zones.push({
      shape: node.params.zone.shape || 'sphere',
      center: node.params.zone.center || [0, 0, 0],
      size: node.params.zone.size ?? 8,
      preset: node.params.zone.preset || 'outdoor',
    });
  }
}

export const SCENE_PROFILE = {
  profileId: 'scene-authoring',
  version: '0.2.0',
  required: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera'],
  excludeWhenPresent: {
    'scene/sun': ['scene/moon'],
    'scene/moon': ['scene/sun'],
  },
  capacity: { meshes: 60, scatters: 6 },
  boosts: {
    'scene/sky': 0.6,
    'scene/ambient': 0.6,
    'scene/light': 0.6,
    'scene/ground': 0.5,
    'scene/camera': 0.5,
    'scene/scatter-trees': 0.15,
  },
};

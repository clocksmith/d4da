export const TEACHER_GRAPH_REDUCTIONS = [
  reduction('fortified_residence', 'fortified residence', {
    targetConceptIds: ['tree:structure.fortified'],
    anchors: ['castlelike', 'castle-like', 'citadel', 'stronghold', 'keep', 'fortress', 'defensive residence', 'fortified residence', 'royal residence', 'imperial residence'],
    supports: ['tower', 'towers', 'wall', 'walls', 'courtyard', 'rampart', 'ramparts', 'battlement', 'battlements', 'ridge', 'cliff', 'mountain'],
    requireSupportFor: ['residence', 'palace'],
    reductions: [
      ['residence', 'towers', 'walls', 'courtyard', 'fortified-structure'],
      ['fortified-structure', 'mountain-hint', 'castle'],
    ],
    examples: [
      'imperial residence with towers and a courtyard',
      'royal residence with defensive walls on a ridge',
      'castlelike palace with ramparts',
      'fortified residence above a river',
    ],
  }),
  reduction('defended_keep', 'defended keep', {
    targetConceptIds: ['tree:structure.fortified', 'tree:structure.wall', 'tree:structure.defense.moat', 'tree:structure.defense.drawbridge'],
    anchors: ['place to defend', 'defensive keep', 'fortified keep', 'castle with moat', 'castle with a moat', 'castle drawbridge'],
    supports: ['walls', 'wall', 'moat', 'drawbridge', 'keep', 'ramparts', 'battlements', 'ridge', 'hill'],
    requireSupportFor: ['defend', 'defensive'],
    reductions: [
      ['defense-function', 'keep', 'walls', 'defended-keep'],
      ['defended-keep', 'moat', 'drawbridge', 'castle'],
    ],
    examples: [
      'place to defend with walls around a keep on a ridge',
      'castle with a moat and drawbridge on a hill',
      'defensive keep with ramparts and a lowered bridge',
    ],
  }),
  reduction('industrial_waterfront', 'industrial waterfront', {
    targetConceptIds: ['tree:structure.industrial', 'tree:place.landform.water'],
    anchors: ['factory', 'refinery', 'power plant', 'smokestack', 'smokestacks', 'industrial building'],
    supports: ['canal', 'harbor', 'waterfront', 'river', 'dock', 'pier', 'smoke'],
    reductions: [
      ['industrial-building', 'water-edge', 'industrial-waterfront'],
      ['industrial-waterfront', 'factory', 'water-body'],
    ],
    examples: [
      'smokestacks beside a canal',
      'industrial plant on a foggy waterfront',
      'refinery next to a river',
    ],
  }),
  reduction('sci_fi_corridor', 'sci-fi corridor', {
    targetConceptIds: ['spaceship_corridor', 'tree:interior.room.corridor'],
    anchors: ['airlock', 'orbital station hallway', 'starship hallway', 'spaceship passage', 'metal corridor'],
    supports: ['warning lights', 'blue lights', 'bulkhead', 'hatch', 'terminal', 'reactor'],
    reductions: [
      ['interior', 'corridor', 'sci-fi-materials', 'spaceship-corridor'],
    ],
    examples: [
      'airlock hallway with blue warning lights',
      'orbital station hallway with terminals',
      'metal corridor inside a spacecraft',
    ],
  }),
  reduction('kitchen_indirect', 'kitchen interior', {
    targetConceptIds: ['kitchen', 'table', 'tree:interior.furniture.storage'],
    anchors: ['place to cook', 'cooking room', 'food prep room', 'preparation counter'],
    supports: ['counter', 'cabinet', 'cabinets', 'table', 'sink', 'stove', 'window', 'work surface', 'prep surface'],
    reductions: [
      ['interior', 'cooking-function', 'counter-storage', 'kitchen'],
    ],
    examples: [
      'place to cook with cabinets and a work surface',
      'cooking room with a counter under moonlight',
      'food prep room with shelves and a wooden table',
    ],
  }),
  reduction('library_indirect', 'library interior', {
    targetConceptIds: ['library', 'tree:interior.furniture.storage'],
    anchors: ['archive', 'reading room', 'room full of books', 'book room'],
    supports: ['shelves', 'shelf', 'books', 'candles', 'desk', 'floating pages'],
    reductions: [
      ['interior', 'book-storage', 'quiet-work-surface', 'library'],
    ],
    examples: [
      'archive room with shelves and candles',
      'reading room full of books',
      'book room with floating pages',
    ],
  }),
  reduction('market_street', 'street market', {
    targetConceptIds: ['tree:structure.market'],
    anchors: ['vendor booths', 'vendor stalls', 'street bazaar', 'open air market', 'night market'],
    supports: ['lanterns', 'rainy street', 'crowd', 'awnings', 'kiosk', 'stalls'],
    reductions: [
      ['urban-ground', 'temporary-stalls', 'pedestrian-flow', 'market'],
    ],
    examples: [
      'vendor booths and lanterns on a rainy street',
      'street bazaar with cloth awnings',
      'open air market under neon rain',
    ],
  }),
  reduction('underwater_ruins', 'underwater ruins', {
    targetConceptIds: ['underwater', 'coral_reef', 'ruins'],
    anchors: ['submerged ruins', 'sunken city', 'ocean floor ruins', 'flooded temple'],
    supports: ['coral', 'kelp', 'fish', 'reef', 'bubbles', 'seafloor'],
    reductions: [
      ['ruined-structure', 'ocean-floor', 'coral-growth', 'underwater-ruins'],
    ],
    examples: [
      'submerged ruins covered in coral',
      'sunken city on the ocean floor',
      'flooded temple with bioluminescent fish',
    ],
  }),
  reduction('minimal_void', 'minimal void', {
    targetConceptIds: ['void'],
    anchors: ['white nothingness', 'empty seamless space', 'minimal white gallery', 'infinite white room'],
    supports: ['single object', 'red door', 'monolith', 'quiet', 'shadowless'],
    reductions: [
      ['empty-space', 'white-materials', 'no-scatter', 'void'],
    ],
    examples: [
      'white nothingness with one red door',
      'empty seamless space with a single monolith',
      'minimal white gallery with no horizon',
    ],
  }),
  reduction('rail_station', 'rail station', {
    targetConceptIds: ['train_station', 'tree:vehicle.rail', 'tree:interior.furniture.seating'],
    anchors: ['train station', 'railway station', 'station platform', 'rail platform', 'terminal hall'],
    supports: ['rainy', 'night', 'tracks', 'clock', 'bench', 'benches', 'waiting hall', 'ticket booth', 'platform lights'],
    reductions: [
      ['urban-transport', 'platform-edge', 'tracks', 'rail-station'],
      ['rail-station', 'train', 'seating', 'terminal-shell'],
    ],
    examples: [
      'rainy train station platform at night with benches and a clock',
      'railway station with tracks and ticket booths',
      'terminal hall beside a rail platform',
    ],
  }),
  reduction('mountain_observatory', 'mountain observatory', {
    targetConceptIds: ['observatory', 'tree:structure.observatory', 'tree:place.landform.hill'],
    anchors: ['observatory', 'telescope dome', 'radio telescope', 'astronomy dome'],
    supports: ['dome', 'telescope', 'ridge', 'mountain', 'snowy ridge', 'stars', 'night sky', 'telescope array'],
    reductions: [
      ['science-structure', 'dome', 'telescope', 'observatory'],
      ['observatory', 'high-ground', 'clear-sky'],
    ],
    examples: [
      'observatory dome with telescope on a snowy ridge',
      'radio telescope on a mountain at night',
      'astronomy dome under stars',
    ],
  }),
  reduction('experiment_lab', 'experiment laboratory', {
    targetConceptIds: ['laboratory', 'tree:interior.room.laboratory', 'tree:machine.general'],
    anchors: ['experiment room', 'research lab', 'chemistry lab', 'laboratory', 'lab'],
    supports: ['glass tubes', 'test tubes', 'reactor', 'console', 'workbench', 'glowing machine'],
    reductions: [
      ['interior', 'science-function', 'glassware', 'laboratory'],
      ['laboratory', 'workbench', 'machine'],
    ],
    examples: [
      'experiment room with glass tubes and a glowing reactor',
      'research lab with consoles and test tubes',
      'chemistry lab with a workbench',
    ],
  }),
  reduction('lunar_outpost', 'lunar outpost', {
    targetConceptIds: ['lunar_outpost', 'tree:vehicle.rover', 'tree:vehicle.space'],
    anchors: ['lunar research outpost', 'lunar outpost', 'moon base', 'lunar base', 'moon habitat'],
    supports: ['airlock', 'airlocks', 'rover', 'crater', 'two moons', 'moons', 'antenna', 'habitat modules'],
    reductions: [
      ['offworld-terrain', 'habitat', 'airlock', 'lunar-outpost'],
      ['lunar-outpost', 'rover', 'space-vehicle'],
    ],
    examples: [
      'lunar research outpost with airlocks and a rover under two moons',
      'moon base with habitat modules and antenna',
      'lunar base beside a crater with a rover',
    ],
  }),
  reduction('learning_room', 'learning room', {
    targetConceptIds: ['tree:interior.room.classroom', 'tree:interior.furniture.table', 'tree:interior.furniture.seating'],
    anchors: ['place to learn', 'teaching room', 'school room', 'lecture room', 'training room'],
    supports: ['desks', 'chairs', 'chalkboard', 'whiteboard', 'books', 'teacher desk'],
    reductions: [
      ['interior', 'learning-function', 'desks', 'classroom'],
      ['classroom', 'board', 'seating-grid'],
    ],
    examples: [
      'place to learn with desks and a chalkboard',
      'lecture room with chairs and a whiteboard',
      'training room full of desks',
    ],
  }),
  reduction('dining_room_public', 'public dining room', {
    targetConceptIds: ['tree:interior.room.restaurant', 'tree:interior.furniture.table', 'tree:interior.furniture.seating'],
    anchors: ['place to eat', 'dining room', 'coffee shop', 'small cafe', 'diner'],
    supports: ['tables', 'chairs', 'counter', 'menu board', 'warm lights', 'booths'],
    reductions: [
      ['interior', 'dining-function', 'tables', 'restaurant'],
      ['restaurant', 'counter', 'warm-lighting'],
    ],
    examples: [
      'place to eat with tables and warm lights',
      'small cafe with a counter and menu board',
      'diner with booths and chairs',
    ],
  }),
  reduction('work_room', 'work room', {
    targetConceptIds: ['tree:interior.room.office', 'tree:interior.furniture.table', 'tree:machine.general'],
    anchors: ['place to work', 'workspace', 'cubicle farm', 'control room', 'conference room'],
    supports: ['desks', 'monitors', 'computer', 'terminal', 'server rack', 'chairs'],
    reductions: [
      ['interior', 'work-function', 'desks', 'office'],
      ['office', 'screens', 'task-lighting'],
    ],
    examples: [
      'place to work with desks and monitors',
      'control room with terminals and chairs',
      'cubicle farm under fluorescent lights',
    ],
  }),
  reduction('display_gallery', 'display gallery', {
    targetConceptIds: ['tree:interior.room.gallery', 'tree:structure.memorial'],
    anchors: ['place to display art', 'art gallery', 'exhibition hall', 'white gallery', 'museum room'],
    supports: ['paintings', 'frames', 'plinths', 'sculptures', 'spotlights', 'quiet'],
    reductions: [
      ['interior', 'display-function', 'frames', 'gallery'],
      ['gallery', 'plinths', 'spotlights'],
    ],
    examples: [
      'place to display art with paintings and plinths',
      'white gallery with framed paintings',
      'museum room with sculptures and spotlights',
    ],
  }),
  reduction('performance_stage', 'performance stage', {
    targetConceptIds: ['tree:interior.room.theater', 'tree:interior.furniture.seating'],
    anchors: ['place to perform', 'performance hall', 'theater stage', 'theatre stage', 'auditorium stage'],
    supports: ['curtains', 'red curtains', 'rows of seats', 'audience seats', 'spotlight', 'stage lights'],
    reductions: [
      ['interior', 'performance-function', 'stage-front', 'theater'],
      ['theater', 'curtains', 'audience-seating'],
    ],
    examples: [
      'place to perform with rows of seats and red curtains',
      'small theater stage with audience seats',
      'auditorium stage with curtains and spotlights',
    ],
  }),
];

export function reduction(id, label, opts) {
  return { id, label, ...opts };
}

export function teacherReductionTrainingExamples() {
  const rows = [];
  for (const trace of TEACHER_GRAPH_REDUCTIONS) {
    for (const text of trace.examples || []) {
      for (const conceptId of trace.targetConceptIds || []) rows.push({ text, conceptId, source: `teacher:${trace.id}` });
    }
    for (const phrase of [...(trace.anchors || []), ...(trace.supports || [])]) {
      for (const conceptId of trace.targetConceptIds || []) rows.push({ text: phrase, conceptId, source: `teacher:${trace.id}:phrase` });
    }
  }
  return rows;
}

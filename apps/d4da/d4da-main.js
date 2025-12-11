      const webglCanvasElement = document.getElementById("webglCanvas");
      const textBlockContainerElement =
        document.getElementById("textBlockContainer");
      
      // Expose DOM elements globally
      window.webglCanvasElement = webglCanvasElement;
      window.textBlockContainerElement = textBlockContainerElement;

      // --- CONFIGURATION CONSTANTS ---
      const FONT_SIZE_BASE = 16;
      const LINE_HEIGHT_MULTIPLIER = Math.PI * 0.8;
      const TEXT_BLOCK_MAX_WIDTH_VW = 81;
      const WORD_BLUR_DEFAULT = 4;
      const STAR_COUNT = 256;
      const STAR_BASE_SPEED = 100;
      const STAR_FAR_DEPTH = -1500;
      const STAR_NEAR_DEPTH = -50;
      const STAR_SIZE_MIN = 0.8;
      const STAR_SIZE_MAX = 2.2;
      const STAR_OPACITY_MIN = 0.05;
      const STAR_OPACITY_MAX = 0.3;
      const STAR_TWINKLE_SPEED_MIN = 0.5;
      const STAR_TWINKLE_SPEED_MAX = 1.5;
      const ORBITAL_PARTICLE_SPEED = 30;
      const ORBITAL_PARTICLE_LIFE = 1.0;
      const ORBITAL_EMISSION_RATE = 2;
      const MOVING_SHAPE_DURATION = 2.0;
      const MOVING_SHAPE_SIZE_VW = 10;
      const MOVING_SHAPE_MIN_SPEED = 300;
      const MOVING_SHAPE_MAX_SPEED = 600;
      const EFFECT_TRIGGER_WINDOW_MS = 3000;
      const ORBITAL_PARTICLE_GRAVITY = 0;
      const D4DA_FRAME_DURATION = 4.0;
      const D4DA_FRAME_MAX_DEPTH = 4;
      const SPIRAL_DURATION = 3.0;
      const SPIRAL_SPEED = 2;
      const SPDF_COMPLETION_DURATION = 4.0;
      const SPDF_COMPLETION_SHAPE_SIZE_VW = 15;

      // --- TEXT & MAPPING DATA ---
      const TEXT_CONTENT = [
        "you're traveling through another dimension, nearing a sharp cusp",
        "principal quantum rules vanish, 64-orbital atoms resonate gently",
        "shadow and substance conspire, and diffuse thoughts through mind",
        "repetitive lucid dreaming is fundamental, reason without concept",
      ];

      const WORD_DATA_MAP = {
        0: { text: "you're", effectTypeClickTrail: "starBurst" },
        1: {
          text: "traveling",
          isSequenceTrigger: true,
          sequence: ["travel_dimension", "travel_through_another"],
          effectTypeClickTrail: "lineTrail",
        },
        2: {
          text: "through",
          isSequenceTrigger: true,
          sequence: "travel_through_another",
          effectTypeClickTrail: "squareWave",
        },
        3: {
          text: "another",
          isSequenceTrigger: true,
          sequence: ["travel_dimension", "travel_through_another"],
          effectTypeClickTrail: "triangleSpin",
        },
        4: {
          text: "dimension,",
          isSequenceTrigger: true,
          sequence: ["d4da", "travel_dimension"],
          effectTypeClickTrail: "tesseractShape",
        },
        5: { text: "nearing", effectTypeClickTrail: "dotExpand" },
        6: { text: "a", effectTypeClickTrail: "singleLine" },
        7: {
          text: "sharp",
          isSpdf: true,
          spdf: "s",
          color: "#ff00ff",
          frequency: 660,
          isSequenceTrigger: true,
          sequence: ["spdf", "sharp_cusp"],
          effectTypeClickTrail: "orbitalShapeS",
        },
        8: {
          text: "cusp",
          isSequenceTrigger: true,
          sequence: "sharp_cusp",
          effectTypeClickTrail: "cuspShape",
        },
        9: {
          text: "principal",
          isSpdf: true,
          spdf: "p",
          color: "#00ff00",
          frequency: 550,
          isSequenceTrigger: true,
          sequence: "spdf",
          effectTypeClickTrail: "orbitalShapeP",
        },
        10: {
          text: "quantum",
          isSequenceTrigger: true,
          sequence: "quantum_vanish",
          effectTypeClickTrail: "fadeAway",
        },
        11: {
          text: "rules",
          isSequenceTrigger: true,
          sequence: "quantum_vanish",
          isUnblurTrigger: true,
          effectTypeClickTrail: "grid",
        },
        12: {
          text: "vanish,",
          isSequenceTrigger: true,
          sequence: "quantum_vanish",
          effectTypeClickTrail: "plusSign",
        },
        13: {
          text: "64-orbital",
          isSequenceTrigger: true,
          sequence: "orbital_resonate",
          effectTypeClickTrail: "orbitalShape64",
        },
        14: {
          text: "atoms",
          isSequenceTrigger: true,
          sequence: "orbital_resonate",
          effectTypeClickTrail: "orbitalShape",
        },
        15: {
          text: "resonate",
          isSequenceTrigger: true,
          sequence: ["d4da", "orbital_resonate"],
          effectTypeClickTrail: "orbitalShape",
        },
        16: { text: "gently", effectTypeClickTrail: "dreamySwirl" },
        17: {
          text: "shadow",
          isSequenceTrigger: true,
          sequence: "reality",
          effectTypeClickTrail: "spiralShape",
        },
        18: { text: "and", effectTypeClickTrail: "crossSign" },
        19: {
          text: "substance",
          isSequenceTrigger: true,
          sequence: ["reality", "substance_conspire"],
          effectTypeClickTrail: "blob",
        },
        20: {
          text: "conspire,",
          isSequenceTrigger: true,
          sequence: ["reality", "substance_conspire"],
          effectTypeClickTrail: "eyeShape",
        },
        21: { text: "and", effectTypeClickTrail: "wavePulse" },
        22: {
          text: "diffuse",
          isSpdf: true,
          spdf: "d",
          color: "#00ffff",
          frequency: 495,
          isSequenceTrigger: true,
          sequence: ["d4da", "diffuse_thoughts"],
          effectTypeClickTrail: "orbitalShapeD",
        },
        23: {
          text: "thoughts",
          isSequenceTrigger: true,
          sequence: "diffuse_thoughts",
          effectTypeClickTrail: "thoughtBubble",
        },
        24: { text: "through", effectTypeClickTrail: "lineTrail" },
        25: { text: "mind", effectTypeClickTrail: "brainShape" },
        26: {
          text: "repetitive",
          isSequenceTrigger: true,
          sequence: "repetitive_dreaming",
          effectTypeClickTrail: "repeatingDots",
        },
        27: {
          text: "lucid",
          isSequenceTrigger: true,
          sequence: ["mind", "lucid_concept", "repetitive_dreaming"],
          effectTypeClickTrail: "brainShape",
        },
        28: {
          text: "dreaming",
          isSequenceTrigger: true,
          sequence: "repetitive_dreaming",
          effectTypeClickTrail: "dreamySwirl",
        },
        29: { text: "is", effectTypeClickTrail: "tinyCircle" },
        30: {
          text: "fundamental,",
          isSpdf: true,
          spdf: "f",
          color: "#ffff00",
          frequency: 412,
          isSequenceTrigger: true,
          sequence: "mind",
          effectTypeClickTrail: "orbitalShapeF",
        },
        31: {
          text: "reason",
          isSequenceTrigger: true,
          sequence: ["d4da", "without_reason"],
          effectTypeClickTrail: "diamond",
        },
        32: {
          text: "without",
          isSequenceTrigger: true,
          sequence: ["mind", "without_reason"],
          effectTypeClickTrail: "fadeAway",
        },
        33: {
          text: "concept",
          isSequenceTrigger: true,
          sequence: ["mind", "lucid_concept"],
          effectTypeClickTrail: "lightbulb",
        },
      };

      const WORD_EFFECT_INDEX_METADATA = {
        0: {
          effect: "echo-tide",
          effectTrigger: "wordEchoTide",
          longHint: "Ripples echo outward when you linger.",
        },
        1: {
          effect: "warp-trace",
          effectTrigger: "wordWarpTrace",
          pattern: "aether",
          patternStep: 1,
          patternHint: "Kindle the dimensional prism.",
          patternTitle: "Aether Pattern",
          patternMessage: "You traced the aether triad. Glyph cache shimmers.",
          patternEffectTrigger: "patternAether",
          longHint: "Let the warp trace settle before you depart.",
        },
        2: {
          effect: "portal-slit",
          effectTrigger: "wordPortalSlit",
          longHint: "Hold the aperture until the slit sings back.",
        },
        3: {
          effect: "twin-gate",
          effectTrigger: "wordTwinGate",
          longHint: "Mirror gateways align when you hover softly.",
        },
        4: {
          effect: "dimension-fold",
          effectTrigger: "wordDimensionFold",
          pattern: "aether",
          patternStep: 2,
          patternHint: "Anchor the fold between portals.",
          longHint: "Allow the fold to breathe before it seals.",
        },
        5: {
          effect: "approach-radiance",
          effectTrigger: "wordApproachRadiance",
          longHint: "Radiance spikes as the vector narrows.",
        },
        6: {
          effect: "singularity-mote",
          effectTrigger: "wordSingularityMote",
          longHint: "A single mote warps every nearby line.",
        },
        7: {
          effect: "cusp-flare",
          effectTrigger: "wordCuspFlare",
          longHint: "Knife-light erupts from the cusp edge.",
        },
        8: {
          effect: "edge-knife",
          effectTrigger: "wordEdgeKnife",
          longHint: "Trace the knife edge; it remembers your hand.",
        },
        9: {
          effect: "principal-thread",
          effectTrigger: "wordPrincipalThread",
          sequence: "chrono",
          sequenceStep: 1,
          sequenceHint: "Prime the principal thread.",
          sequenceTitle: "Chrono Sequence",
          sequenceFinal: "Chrono lattice aligned. Forecast memory reopened.",
          sequenceGlyphTitle: "Chrono Resonance",
          sequenceGlyphBody: "Temporal telemetry now flows through the cache.",
          sequenceEffectTrigger: "sequenceChrono",
          longHint: "Hold the principal tone until it steadies.",
        },
        10: {
          effect: "quantum-shear",
          effectTrigger: "wordQuantumShear",
          sequence: "chrono",
          sequenceStep: 2,
          sequenceHint: "Sweep the quantum arc.",
          longHint: "Timelines shear clean when you sustain the cut.",
        },
        11: {
          effect: "edict-fracture",
          effectTrigger: "wordEdictFracture",
          longHint: "Edicts fracture into obedient shards.",
        },
        12: {
          effect: "vanish-cinder",
          effectTrigger: "wordVanishCinder",
          sequence: "chrono",
          sequenceStep: 3,
          sequenceHint: "Seal the vanishing edge.",
          longHint: "Cinders fade when you close the loop.",
        },
        13: {
          effect: "orbital-grid",
          effectTrigger: "wordOrbitalGrid",
          longHint: "Sixty-four shells spark across the mesh.",
        },
        14: {
          effect: "atom-halo",
          effectTrigger: "wordAtomHalo",
          longHint: "Atoms hum softly beneath a haloed glow.",
        },
        15: {
          effect: "resonance-flux",
          effectTrigger: "wordResonanceFlux",
          pattern: "aether",
          patternStep: 3,
          patternHint: "Calm the resonant wake.",
          patternMessage: "You traced the aether triad. Glyph cache shimmers.",
          longHint: "Feel the flux settle into harmonic order.",
        },
        16: {
          effect: "gossamer-drift",
          effectTrigger: "wordGossamerDrift",
          longHint: "Gossamer drift sways beneath a patient hand.",
        },
        17: {
          effect: "umbra-vein",
          effectTrigger: "wordUmbraVein",
          sequence: "constellation",
          sequenceStep: 1,
          sequenceHint: "Fix the shadow star for the field.",
          sequenceTitle: "Constellation Path",
          sequenceFinal: "You charted the dream constellation. Glyph cache illuminated.",
          sequenceGlyphTitle: "Dream Constellation",
          sequenceGlyphBody: "Shadow telemetry woven with lucid drift.",
          sequenceEffectTrigger: "sequenceConstellation",
          longHint: "Umbra veins flare when you hold steady.",
        },
        18: {
          effect: "bridge-link",
          effectTrigger: "wordBridgeLink",
          longHint: "Bridge links braid disparate fragments.",
        },
        19: {
          effect: "substrate-core",
          effectTrigger: "wordSubstrateCore",
          sequence: "constellation",
          sequenceStep: 2,
          sequenceHint: "Weave substance into the mesh.",
          longHint: "Substrate cores glow with balanced mass.",
        },
        20: {
          effect: "conspiracy-eye",
          effectTrigger: "wordConspiracyEye",
          sequence: "constellation",
          sequenceStep: 3,
          sequenceHint: "Let conspiracy haze the chart.",
          longHint: "Watchful eyes bloom when whispers converge.",
        },
        21: {
          effect: "liaison-pulse",
          effectTrigger: "wordLiaisonPulse",
          longHint: "Liaison pulses weave connective tissue.",
        },
        22: {
          effect: "diffuse-haze",
          effectTrigger: "wordDiffuseHaze",
          longHint: "Diffuse the haze until it thins to light.",
        },
        23: {
          effect: "thought-spool",
          effectTrigger: "wordThoughtSpool",
          longHint: "Thought filaments spool into lucid thread.",
        },
        24: {
          effect: "channel-thread",
          effectTrigger: "wordChannelThread",
          longHint: "Threads align when channeled with intent.",
        },
        25: {
          effect: "mind-grid",
          effectTrigger: "wordMindGrid",
          longHint: "Mind lattices ignite beneath your focus.",
        },
        26: {
          effect: "loop-residue",
          effectTrigger: "wordLoopResidue",
          longHint: "Loops leave resonant residue in their wake.",
        },
        27: {
          effect: "lucid-gleam",
          effectTrigger: "wordLucidGleam",
          sequence: "constellation",
          sequenceStep: 4,
          sequenceHint: "Open the lucid gate.",
          longHint: "Lucid gleams brighten with patient stares.",
        },
        28: {
          effect: "dream-swirl",
          effectTrigger: "wordDreamSwirl",
          longHint: "Dream currents swirl into nebular arcs.",
        },
        29: {
          effect: "axiom-ember",
          effectTrigger: "wordAxiomEmber",
          longHint: "Axiom embers flare with each inquiry.",
        },
        30: {
          effect: "strata-core",
          effectTrigger: "wordStrataCore",
          longHint: "Foundational strata pulse in layered beats.",
        },
        31: {
          effect: "reason-vector",
          effectTrigger: "wordReasonVector",
          longHint: "Vectors of reason orient the lattice.",
        },
        32: {
          effect: "hollow-aperture",
          effectTrigger: "wordHollowAperture",
          longHint: "A hollow aperture hums with absence.",
        },
        33: {
          effect: "fractal-idea",
          effectTrigger: "wordFractalIdea",
          sequence: "constellation",
          sequenceStep: 5,
          sequenceHint: "Lock the concept beacon.",
          longHint: "Ideas fractalize into endless tessellations.",
        },
      };

      const WORD_EFFECT_TRIGGER_MAP = {
        // Word effects (0-33)
        wordEchoTide: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.08)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 800);
        },
        wordWarpTrace: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'translateX(4px) skewX(-2deg)';
          setTimeout(() => word.el && (word.el.style.transform = ''), 600);
        },
        wordPortalSlit: (word) => {
          if (!word?.el) return;
          word.el.style.filter = 'brightness(1.5) contrast(1.3)';
          setTimeout(() => word.el && (word.el.style.filter = ''), 400);
        },
        wordTwinGate: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.05)';
          word.el.style.textShadow = '0 0 12px rgba(255,128,255,0.6), 0 0 8px rgba(128,255,255,0.4)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 700);
        },
        wordDimensionFold: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'rotateY(15deg) scale(1.1)';
          setTimeout(() => word.el && (word.el.style.transform = ''), 900);
        },
        wordApproachRadiance: (word) => {
          if (!word?.el) return;
          word.el.style.filter = 'brightness(1.6)';
          word.el.style.textShadow = '0 0 16px rgba(255,200,100,0.8)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.filter = '';
              word.el.style.textShadow = '';
            }
          }, 500);
        },
        wordSingularityMote: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(0.95)';
          word.el.style.filter = 'brightness(1.8) contrast(1.4)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 300);
        },
        wordCuspFlare: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.12)';
          word.el.style.textShadow = '0 0 14px rgba(255,200,150,0.9)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 450);
        },
        wordEdgeKnife: (word) => {
          if (!word?.el) return;
          word.el.style.filter = 'brightness(2) contrast(1.6)';
          word.el.style.transform = 'scaleX(1.1)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.filter = '';
              word.el.style.transform = '';
            }
          }, 350);
        },
        wordPrincipalThread: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'translateX(3px)';
          word.el.style.textShadow = '0 0 10px rgba(128,255,255,0.7)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 700);
        },
        wordQuantumShear: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'skewY(-3deg)';
          word.el.style.filter = 'brightness(1.4)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 400);
        },
        wordEdictFracture: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.06) rotate(1deg)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 600);
        },
        wordVanishCinder: (word) => {
          if (!word?.el) return;
          word.el.style.opacity = '0.7';
          word.el.style.filter = 'brightness(0.8) contrast(1.2)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.opacity = '';
              word.el.style.filter = '';
            }
          }, 550);
        },
        wordOrbitalGrid: (word) => {
          if (!word?.el) return;
          word.el.style.textShadow = '0 0 8px rgba(64,200,255,0.8), 2px 2px 4px rgba(128,255,255,0.5)';
          setTimeout(() => word.el && (word.el.style.textShadow = ''), 800);
        },
        wordAtomHalo: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.1)';
          word.el.style.textShadow = '0 0 14px rgba(255,220,120,0.9)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 850);
        },
        wordResonanceFlux: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.05) translateY(-2px)';
          word.el.style.filter = 'brightness(1.4)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 750);
        },
        wordGossamerDrift: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'translateY(-3px)';
          word.el.style.opacity = '0.9';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.opacity = '';
            }
          }, 900);
        },
        wordUmbraVein: (word) => {
          if (!word?.el) return;
          word.el.style.filter = 'brightness(0.85) contrast(1.3)';
          word.el.style.textShadow = '0 0 10px rgba(64,20,120,0.7)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.filter = '';
              word.el.style.textShadow = '';
            }
          }, 800);
        },
        wordBridgeLink: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scaleX(1.12)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 650);
        },
        wordSubstrateCore: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.08)';
          word.el.style.textShadow = '0 0 12px rgba(120,255,200,0.8)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 900);
        },
        wordConspiracyEye: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.15)';
          word.el.style.textShadow = '0 0 16px rgba(255,80,160,0.9)';
          word.el.style.filter = 'brightness(1.5)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
              word.el.style.filter = '';
            }
          }, 500);
        },
        wordLiaisonPulse: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.06)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 600);
        },
        wordDiffuseHaze: (word) => {
          if (!word?.el) return;
          word.el.style.filter = 'blur(0.5px) brightness(1.2)';
          setTimeout(() => word.el && (word.el.style.filter = ''), 1000);
        },
        wordThoughtSpool: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'rotate(2deg) scale(1.05)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 800);
        },
        wordChannelThread: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scaleY(1.1)';
          word.el.style.textShadow = '0 0 8px rgba(128,255,200,0.7)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 550);
        },
        wordMindGrid: (word) => {
          if (!word?.el) return;
          word.el.style.textShadow = '0 0 10px rgba(96,160,255,0.8), 0 0 6px rgba(96,255,224,0.6)';
          word.el.style.transform = 'scale(1.07)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.textShadow = '';
              word.el.style.transform = '';
            }
          }, 750);
        },
        wordLoopResidue: (word) => {
          if (!word?.el) return;
          word.el.style.opacity = '0.85';
          word.el.style.filter = 'brightness(1.2)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.opacity = '';
              word.el.style.filter = '';
            }
          }, 700);
        },
        wordLucidGleam: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.1)';
          word.el.style.textShadow = '0 0 14px rgba(200,180,255,0.9)';
          word.el.style.filter = 'brightness(1.5)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
              word.el.style.filter = '';
            }
          }, 700);
        },
        wordDreamSwirl: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'rotate(-1deg) scale(1.06)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 900);
        },
        wordAxiomEmber: (word) => {
          if (!word?.el) return;
          word.el.style.textShadow = '0 0 12px rgba(255,160,80,0.9), 0 0 6px rgba(120,40,20,0.7)';
          word.el.style.filter = 'brightness(1.4)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.textShadow = '';
              word.el.style.filter = '';
            }
          }, 500);
        },
        wordStrataCore: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scaleY(1.08)';
          word.el.style.filter = 'brightness(1.3)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 800);
        },
        wordReasonVector: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'translateX(3px) scale(1.05)';
          word.el.style.textShadow = '0 0 10px rgba(120,255,200,0.7)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
            }
          }, 650);
        },
        wordHollowAperture: (word) => {
          if (!word?.el) return;
          word.el.style.opacity = '0.8';
          word.el.style.transform = 'scale(0.98)';
          word.el.style.filter = 'brightness(1.1)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.opacity = '';
              word.el.style.transform = '';
              word.el.style.filter = '';
            }
          }, 750);
        },
        wordFractalIdea: (word) => {
          if (!word?.el) return;
          word.el.style.transform = 'scale(1.12) rotate(1deg)';
          word.el.style.textShadow = '0 0 16px rgba(255,220,120,0.9)';
          word.el.style.filter = 'brightness(1.6)';
          setTimeout(() => {
            if (word.el) {
              word.el.style.transform = '';
              word.el.style.textShadow = '';
              word.el.style.filter = '';
            }
          }, 800);
        },

        // Sequence effects
        sequenceChrono: () => {
          document.body.style.background = 'radial-gradient(circle at 50% 30%, rgba(128,255,255,0.15), black 65%)';
          setTimeout(() => {
            document.body.style.background = '';
          }, 3000);
        },
        sequenceConstellation: () => {
          document.body.style.background = 'radial-gradient(circle at 40% 40%, rgba(180,120,255,0.18), black 70%)';
          setTimeout(() => {
            document.body.style.background = '';
          }, 3000);
        },

        // Pattern effects
        patternAether: () => {
          document.body.style.transition = 'all 0.8s ease';
          document.body.style.background = 'radial-gradient(circle at 60% 50%, rgba(64,200,255,0.2), black 60%)';
          setTimeout(() => {
            document.body.style.background = '';
          }, 2500);
        },

        // Combo effects
        comboDiplodocus: () => {
          if (typeof window.pushD4DAParticles === 'function') {
            window.pushD4DAParticles();
          }
        },
        comboNebula: () => {
          if (typeof window.pushNebulaParticles === 'function') {
            window.pushNebulaParticles();
          }
        },

        // Achievement/Easter egg effects
        eggBrandGlow: () => {
          document.body.classList.add('brand-glow');
          setTimeout(() => {
            document.body.classList.remove('brand-glow');
          }, 6000);
        },
        eggDiagramFlare: () => {
          const canvas = document.getElementById('webglCanvas');
          if (canvas) {
            canvas.classList.add('diagram-flare-active');
            setTimeout(() => {
              canvas.classList.remove('diagram-flare-active');
            }, 4000);
          }
        },
        whisperGlow: (word) => {
          if (!word?.el) return;
          word.el.style.animation = 'none';
          setTimeout(() => {
            if (word.el) {
              word.el.style.textShadow = '0 0 18px rgba(212,164,77,0.9)';
              word.el.style.transform = 'scale(1.15)';
              setTimeout(() => {
                if (word.el) {
                  word.el.style.textShadow = '';
                  word.el.style.transform = '';
                  word.el.style.animation = '';
                }
              }, 1200);
            }
          }, 10);
        },
        lexiconHalf: () => {
          document.body.style.filter = 'brightness(1.15)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1500);
        },
        lexiconComplete: () => {
          document.body.style.background = 'radial-gradient(circle at 50% 50%, rgba(212,164,77,0.25), black 60%)';
          setTimeout(() => {
            document.body.style.background = '';
          }, 3500);
        },
        veilBreach: () => {
          document.body.style.background = 'radial-gradient(circle at 50% 20%, rgba(255,200,150,0.2), black 65%)';
          setTimeout(() => {
            document.body.style.background = '';
          }, 4000);
        },

        // Legacy sequence effects (from d4da-effects.js)
        legacySequenceD4DA: () => {
          if (typeof window.onD4DASequence === 'function') {
            window.onD4DASequence();
          }
        },
        legacySequenceReality: () => {
          document.body.style.filter = 'hue-rotate(15deg) brightness(1.1)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 2000);
        },
        legacySequenceMind: () => {
          document.body.style.filter = 'saturate(1.3) brightness(1.1)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 2000);
        },
        legacySequenceTravelDimension: () => {
          document.body.style.transform = 'scale(1.02)';
          setTimeout(() => {
            document.body.style.transform = '';
          }, 800);
        },
        legacySequenceQuantumVanish: () => {
          document.body.style.opacity = '0.7';
          setTimeout(() => {
            document.body.style.opacity = '';
          }, 600);
        },
        legacySequenceOrbitalResonate: () => {
          document.body.style.filter = 'brightness(1.15)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1800);
        },
        legacySequenceSubstanceConspire: () => {
          document.body.style.filter = 'contrast(1.2)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1500);
        },
        legacySequenceDiffuseThoughts: () => {
          document.body.style.filter = 'blur(0.5px)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1000);
        },
        legacySequenceLucidConcept: () => {
          document.body.style.filter = 'brightness(1.2) contrast(1.1)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 2000);
        },
        legacySequenceWithoutReason: () => {
          document.body.style.filter = 'invert(0.05)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1200);
        },
        legacySequenceSharpCusp: () => {
          document.body.style.filter = 'contrast(1.3)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 1500);
        },
        legacySequenceTravelThroughAnother: () => {
          document.body.style.transform = 'translateX(5px)';
          setTimeout(() => {
            document.body.style.transform = '';
          }, 800);
        },
        legacySequenceRepetitiveDreaming: () => {
          document.body.style.filter = 'saturate(0.7)';
          setTimeout(() => {
            document.body.style.filter = '';
          }, 2000);
        },
        legacyComboSpdf: () => {
          if (typeof window.onSpdfCombo === 'function') {
            window.onSpdfCombo();
          }
        },
      };

      // Expose map globally for external triggers
      window.WORD_EFFECT_TRIGGER_MAP = WORD_EFFECT_TRIGGER_MAP;

      class WordEffectEngine {
        constructor(options = {}) {
          this.panel = document.getElementById(options.panelId ?? "word-state-panel");
          this.toast = document.getElementById(options.toastId ?? "puzzle-toast");
          this.console = document.getElementById(options.consoleId ?? "puzzle-console");
          this.closeButton = document.getElementById(
            options.closeButtonId ?? "close-puzzle-console",
          );
          this.consoleTitleEl = document.getElementById("puzzle-console-title");
          this.consoleBodyEl = document.getElementById("puzzle-console-body");
          this.consoleDefaults = {
            title: this.consoleTitleEl?.textContent ?? "Sequence Unlocked",
            body:
              this.consoleBodyEl?.textContent ??
              "Maintain the resonance to reveal deeper strata.",
          };
          this.glyphCache = document.getElementById("glyph-cache");
          this.glyphTitleEl = this.glyphCache?.querySelector("#glyph-cache-title") ?? null;
          this.glyphBodyEl = this.glyphCache?.querySelector("#glyph-cache-body") ?? null;

          this.skipIntro = options.skipIntro ?? false;
          this.introShown = this.skipIntro;

          this.words = [];
          this.sequences = new Map();
          this.patterns = new Map();
          this.panelVisible = false;

          this.toastTimer = null;
          this.decayTimer = null;
          this.glyphTimer = null;
          this.comboHandles = new Map();
          this.longHoverTimers = new Map();
          this.comboBuffer = [];

          this.ledger = document.getElementById("achievement-ledger");
          this.ledgerList = this.ledger?.querySelector("#achievement-list") ?? null;
          this.ledgerStats = {
            sequences: this.ledger?.querySelector('[data-stat="sequences"]') ?? null,
            patterns: this.ledger?.querySelector('[data-stat="patterns"]') ?? null,
            combos: this.ledger?.querySelector('[data-stat="combos"]') ?? null,
            whispers: this.ledger?.querySelector('[data-stat="whispers"]') ?? null,
            eggs: this.ledger?.querySelector('[data-stat="eggs"]') ?? null,
            score: this.ledger?.querySelector('[data-stat="score"]') ?? null,
          };
          this.achievements = new Map();
          this.stats = {
            sequences: 0,
            patterns: 0,
            combos: 0,
            eggs: 0,
            whispers: 0,
            words: 0,
            score: 0,
          };
          this.uniqueWords = new Set();
          this.scoreWeights = {
            sequences: 140,
            patterns: 120,
            combos: 90,
            eggs: 85,
            whispers: 60,
            word: 12,
          };

          this.panelBound = false;
          this.keyboardBound = false;
          this.eggsBound = false;
          this.eggHandlers = new Map();
          this.consoleCloseHandler = null;

        this.combos = [
          {
            keys: ["KeyD", "Digit4", "KeyD", "KeyA"],
            className: "combo-mode",
            label: "Diplodocus combo engaged",
            message: "The fabric hums in resonance for ten seconds.",
            duration: 10000,
            glyph: {
              title: "Fabric Oscillation",
              body: "You pulsed the Diplodocus signature. Cache humidity stabilized.",
            },
            effectTrigger: "comboDiplodocus",
          },
          {
            keys: ["KeyN", "KeyE", "KeyB", "KeyU", "KeyL", "KeyA"],
            className: "nebula-mode",
            label: "Nebula drift initiated",
            message: "A slow aurora drapes across the console.",
            duration: 12000,
            glyph: {
              title: "Nebula Drift",
              body: "Spectral telemetry now blending with market layers.",
            },
            effectTrigger: "comboNebula",
          },
        ];
          this.comboMaxLength = this.combos.reduce(
            (max, combo) => Math.max(max, combo.keys.length),
            0,
          );
          this.keyboardHandler = (event) => {
            this.comboBuffer.push(event.code);
            if (this.comboBuffer.length > this.comboMaxLength) {
              this.comboBuffer.shift();
            }
            this.combos.forEach((combo) => {
              if (this.isComboMatch(combo)) {
                this.activateCombo(combo);
              }
            });
          };
        }

        init() {
          this.collectWords();
          if (!this.words.length) return;
          this.renderPanel();
          this.bindWordEvents();
          if (!this.panelBound) {
            this.bindPanelActions();
            this.panelBound = true;
          }
          if (!this.keyboardBound) {
            this.bindKeyboardCombos();
          }
          if (!this.eggsBound) {
            this.bindEggs();
            this.observeConsoleClose();
            this.eggsBound = true;
          }
          this.startDecay();
          if (!this.introShown) {
            this.showToast(
              "Effects armed",
              "Hover the highlights, maintain them in order, and chase the hidden sequences.",
            );
            this.introShown = true;
          }
        }

        refresh() {
          this.collectWords();
          if (!this.words.length) return;
          this.renderPanel();
          this.bindWordEvents();
        }

        destroy() {
          this.words.forEach((word) => this.stopLongHover(word));
          this.longHoverTimers.forEach((timer) => window.clearTimeout(timer));
          this.longHoverTimers.clear();
          this.uniqueWords.clear();
          if (this.decayTimer) {
            window.clearInterval(this.decayTimer);
            this.decayTimer = null;
          }
          if (this.toastTimer) {
            window.clearTimeout(this.toastTimer);
            this.toastTimer = null;
          }
          if (this.glyphTimer) {
            window.clearTimeout(this.glyphTimer);
            this.glyphTimer = null;
          }
          this.comboHandles.forEach((timer, className) => {
            window.clearTimeout(timer);
            document.body.classList.remove(className);
          });
          this.comboHandles.clear();
          if (this.keyboardBound && this.keyboardHandler) {
            window.removeEventListener("keydown", this.keyboardHandler);
            this.keyboardBound = false;
          }
          this.eggHandlers.forEach((value, el) => {
            el.removeEventListener(value.type, value.handler);
            if (value.cleanup) value.cleanup();
          });
          this.eggHandlers.clear();
          this.eggsBound = false;
          if (this.consoleCloseHandler && this.closeButton) {
            this.closeButton.removeEventListener("click", this.consoleCloseHandler);
            this.consoleCloseHandler = null;
          }
          this.achievements.clear();
          this.stats = {
            sequences: 0,
            patterns: 0,
            combos: 0,
            eggs: 0,
            whispers: 0,
            words: 0,
            score: 0,
          };
          if (this.panel) {
            this.panel.dataset.visible = "false";
            this.panelVisible = false;
          }
          if (this.toast) {
            this.toast.dataset.visible = "false";
          }
          if (this.glyphCache) {
            this.glyphCache.dataset.visible = "false";
            this.glyphCache.setAttribute("aria-hidden", "true");
          }
          if (this.console) {
            this.console.dataset.visible = "false";
            this.console.setAttribute("aria-hidden", "true");
          }
          if (this.ledger) {
            this.ledger.dataset.visible = "false";
          }
          if (this.ledgerList) {
            this.ledgerList.innerHTML = '';
          }
          this.updateLedgerStats();
          this.words = [];
          this.sequences.clear();
          this.patterns.clear();
        }

        applyScore(value) {
          if (!Number.isFinite(value)) return;
          this.stats.score = Math.max(0, this.stats.score + value);
        }

        updateLedgerStats() {
          if (!this.ledger) return;
          const setValue = (key, value) => {
            const target = this.ledgerStats[key];
            if (target) target.textContent = String(Math.max(0, Math.round(value)));
          };
          setValue('sequences', this.stats.sequences);
          setValue('patterns', this.stats.patterns);
          setValue('combos', this.stats.combos);
          setValue('whispers', this.stats.whispers);
          setValue('eggs', this.stats.eggs);
          setValue('score', this.stats.score);

          const hasAchievements = this.achievements.size > 0 || this.stats.score > 0;

          // Auto-show ledger disabled - keep experience simple
          // if (this.ledger && hasAchievements) {
          //   this.ledger.dataset.visible = "true";
          // }
        }

        appendLedgerEntry(meta) {
          if (!this.ledgerList) return;
          const li = document.createElement('li');
          li.innerHTML = `
            <span class="ledger-entry-title">${meta.title}</span>
            <span class="ledger-entry-body">${meta.message}</span>
          `;
          this.ledgerList.prepend(li);
          while (this.ledgerList.children.length > 8) {
            this.ledgerList.removeChild(this.ledgerList.lastElementChild);
          }
        }

        incrementStat(kind, amount = 1) {
          if (!kind) return;
          if (!(kind in this.stats)) this.stats[kind] = 0;
          this.stats[kind] += amount;
          this.updateLedgerStats();
        }

        unlockAchievement(key, meta = {}) {
          if (!key || this.achievements.has(key)) return;
          const title = meta.title || 'Unearthed Glyph';
          const message = meta.message || 'Hidden resonance registered.';
          const kind = meta.kind || 'misc';
          const scoreGain = meta.score ?? this.scoreWeights[kind] ?? 40;
          this.achievements.set(key, { title, message, kind, timestamp: Date.now() });
          if (kind && kind !== 'misc') this.incrementStat(kind, meta.amount ?? 1);
          this.applyScore(scoreGain);
          this.appendLedgerEntry({ title, message });
          this.updateLedgerStats();
          if (meta.toast !== false) {
            this.showToast(title, message, { duration: meta.duration ?? 5600 });
          }
          this.updateGlyphCache(
            meta.glyphTitle ?? title,
            meta.glyphBody ?? message,
            { duration: meta.glyphDuration ?? 6200 },
          );
          if (meta.effectTrigger) {
            this.triggerWordEffect(meta.effectTrigger);
          }
        }

        triggerWordEffect(effectName, word = null) {
          if (!effectName) return;
          const map = window.WORD_EFFECT_TRIGGER_MAP;
          const handler = map && map[effectName];
          if (typeof handler === 'function') {
            try {
              handler(word);
            } catch (error) {
              console.error('Word effect trigger failed:', effectName, error);
            }
          } else if (window.triggerEffectByName) {
            try {
              window.triggerEffectByName(effectName, word?.id ?? null);
            } catch (error) {
              console.error('Fallback effect trigger failed:', effectName, error);
            }
          }
        }

        recordWordClick(wordIndex) {
          if (wordIndex === undefined || wordIndex === null) return;
          if (!this.uniqueWords.has(wordIndex)) {
            this.uniqueWords.add(wordIndex);
            this.stats.words += 1;
            this.applyScore(this.scoreWeights.word);
            this.updateLedgerStats();
            if (this.totalWords && this.uniqueWords.size === Math.round(this.totalWords / 2)) {
              this.unlockAchievement('lexicon-half', {
                title: 'Half Lexicon',
                message: 'Half the glyphs stirred in response.',
                kind: 'whispers',
                score: 90,
                effectTrigger: 'lexiconHalf',
              });
            }
            if (this.totalWords && this.uniqueWords.size === this.totalWords) {
              this.unlockAchievement('lexicon-complete', {
                title: 'Lexicon Complete',
                message: 'Every line yielded its glyph.',
                kind: 'sequences',
                score: 220,
                effectTrigger: 'lexiconComplete',
              });
            }
          } else {
            this.applyScore(Math.max(4, Math.round(this.scoreWeights.word / 3)));
            this.updateLedgerStats();
          }
        }

        collectWords() {
          this.words.forEach((word) => this.stopLongHover(word));
          this.longHoverTimers.forEach((timer) => window.clearTimeout(timer));
          this.longHoverTimers.clear();
          this.longHoverTimers = new Map();
          this.sequences = new Map();
          this.patterns = new Map();
          this.comboBuffer = [];

          const elements = document.querySelectorAll(".word-effect");
          this.totalWords = elements.length;
          this.words = Array.from(elements).map((el, index) => {
            const id = (el.dataset.word || `word-${index}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-");
            const sequenceKey = el.dataset.sequence || null;
            const sequenceStep = sequenceKey
              ? Number(el.dataset.sequenceStep || 0)
              : null;
            const patternKey = el.dataset.pattern || null;
            const patternStep = patternKey
              ? Number(el.dataset.patternStep || 0)
              : null;
            const effectMeta = WORD_EFFECT_INDEX_METADATA[index] || null;

            el.dataset.state = "dry";
            el.dataset.locked = "false";
            el.style.setProperty("--moisture", 0);
            el.setAttribute("role", "button");
            el.setAttribute("tabindex", "0");
            if (!el.getAttribute("aria-label")) {
              el.setAttribute(
                "aria-label",
                `${el.textContent.trim()} interactive highlight`,
              );
            }

          const word = {
            id,
            name: el.textContent.trim(),
            el,
            moisture: 0,
            locked: false,
            activated: false,
            sequenceKey,
            sequenceStep,
            sequenceHint: el.dataset.sequenceHint || null,
            sequenceTitle: el.dataset.sequenceTitle || null,
            sequenceFinal: el.dataset.sequenceFinal || null,
            sequenceGlyphTitle: el.dataset.sequenceGlyphTitle || null,
            sequenceGlyphBody: el.dataset.sequenceGlyphBody || null,
            patternKey,
            patternStep,
            patternHint: el.dataset.patternHint || null,
            patternTitle: el.dataset.patternTitle || null,
            patternMessage: el.dataset.patternMessage || null,
            longHint: el.dataset.longHint || null,
            panelRow: null,
            whisperUnlocked: false,
            effectTrigger: el.dataset.effectTrigger || effectMeta?.effectTrigger || null,
            effectName: el.dataset.effect || effectMeta?.effect || null,
            effectTriggered: false,
          };

            if (sequenceKey && sequenceStep) {
              if (!this.sequences.has(sequenceKey)) {
                this.sequences.set(sequenceKey, {
                  key: sequenceKey,
                  progress: 0,
                  solved: false,
                  totalSteps: 0,
                  lockedWords: [],
                  hints: [],
                  words: [],
                  title: null,
                  message: null,
                  glyph: null,
                });
              }
              const seq = this.sequences.get(sequenceKey);
              seq.totalSteps = Math.max(seq.totalSteps, sequenceStep);
              seq.hints[sequenceStep - 1] = word.sequenceHint || word.name;
              seq.words[sequenceStep - 1] = word;
              if (sequenceStep === 1) {
                if (word.sequenceTitle) seq.title = word.sequenceTitle;
                if (word.sequenceFinal) seq.message = word.sequenceFinal;
                if (word.sequenceGlyphTitle || word.sequenceGlyphBody) {
                  seq.glyph = {
                    title: word.sequenceGlyphTitle || "Sequence Glyph",
                    body: word.sequenceGlyphBody || seq.message || "",
                  };
                }
                seq.effectTrigger = effectMeta?.sequenceEffectTrigger || el.dataset.sequenceEffectTrigger || seq.effectTrigger || null;
              }
            }

            if (patternKey && patternStep) {
              if (!this.patterns.has(patternKey)) {
                this.patterns.set(patternKey, {
                  key: patternKey,
                  progress: 0,
                  solved: false,
                  totalSteps: 0,
                  hints: [],
                  words: [],
                  title: null,
                  message: null,
                  timeout: null,
                });
              }
              const pattern = this.patterns.get(patternKey);
              pattern.totalSteps = Math.max(pattern.totalSteps, patternStep);
              pattern.hints[patternStep - 1] = word.patternHint || word.name;
              pattern.words[patternStep - 1] = word;
              if (patternStep === 1) {
                if (word.patternTitle) pattern.title = word.patternTitle;
                if (word.patternMessage) pattern.message = word.patternMessage;
                pattern.effectTrigger = effectMeta?.patternEffectTrigger || el.dataset.patternEffectTrigger || pattern.effectTrigger || null;
              }
            }

            return word;
          });
          this.updateLedgerStats();
        }

        renderPanel() {
          if (!this.panel) return;
          const fragment = document.createDocumentFragment();
          const heading = document.createElement("h3");
          heading.textContent = "Word Moisture Diagnostics";
          fragment.appendChild(heading);
          this.words.forEach((word) => {
            const row = document.createElement("div");
            row.className = "word-state-row";
            row.dataset.wordId = word.id;
            row.innerHTML = `
              <div class="word-state-label">${word.name}</div>
              <div class="word-state-bar"><div class="word-state-fill"></div></div>
              <div class="word-state-actions">
                <button type="button" data-action="maintain">Maintain</button>
                <button type="button" data-action="dry">De-moistify</button>
              </div>
            `;
            fragment.appendChild(row);
            word.panelRow = row;
          });
          this.panel.innerHTML = "";
          this.panel.appendChild(fragment);
        }

        bindWordEvents() {
          let isDragging = false;
          let draggedWords = new Set();

          // Track mouse down globally
          document.addEventListener('mousedown', (e) => {
            if (e.target.closest('.word-effect')) {
              isDragging = true;
              draggedWords.clear();
            }
          });

          document.addEventListener('mouseup', () => {
            isDragging = false;
            draggedWords.clear();
          });

          this.words.forEach((word) => {
            word.el.addEventListener("mouseenter", (e) => {
              this.changeMoisture(word, 8);
              this.handlePattern(word);
              this.startLongHover(word);

              // Drag to activate
              if (isDragging && !draggedWords.has(word.id)) {
                draggedWords.add(word.id);
                word.el.classList.add('clicked');
                setTimeout(() => word.el.classList.remove('clicked'), 400);
                this.toggleLocked(word);
              }
            });
            word.el.addEventListener("mouseleave", () => {
              this.changeMoisture(word, -4, { silent: true });
              this.stopLongHover(word);
            });
            word.el.addEventListener("click", (event) => {
              event.preventDefault();

              // Add click ripple effect
              word.el.classList.add('clicked');
              setTimeout(() => word.el.classList.remove('clicked'), 400);

              this.toggleLocked(word);
            });
            word.el.addEventListener("dblclick", (event) => {
              event.preventDefault();
              this.dryWord(word);
            });
            word.el.addEventListener("keydown", (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.toggleLocked(word);
              }
              if (event.key === "Escape" && word.locked) {
                event.preventDefault();
                this.setLocked(word, false);
              }
            });
          });
        }

        bindPanelActions() {
          if (!this.panel) return;
          this.panel.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-action]");
            if (!button) return;
            const row = button.closest(".word-state-row");
            if (!row) return;
            const word = this.words.find((w) => w.panelRow === row);
            if (!word) return;
            if (button.dataset.action === "maintain") {
              this.toggleLocked(word, { viaPanel: true });
            }
            if (button.dataset.action === "dry") {
              this.dryWord(word);
            }
          });
        }

        bindKeyboardCombos() {
          if (this.keyboardBound) return;
          window.addEventListener("keydown", this.keyboardHandler);
          this.keyboardBound = true;
        }

        isComboMatch(combo) {
          if (this.comboBuffer.length < combo.keys.length) return false;
          const recent = this.comboBuffer.slice(-combo.keys.length);
          return combo.keys.every((code, idx) => recent[idx] === code);
        }

        activateCombo(combo) {
          if (this.comboHandles.has(combo.className)) return;
          document.body.classList.add(combo.className);
          this.unlockAchievement(`combo-${combo.className}`, {
            title: combo.label,
            message: combo.message,
            kind: 'combos',
            score: this.scoreWeights.combos,
            glyphTitle: combo.glyph?.title,
            glyphBody: combo.glyph?.body,
            glyphDuration: combo.duration ?? 6000,
            effectTrigger: combo.effectTrigger,
          });
          const timer = window.setTimeout(() => {
            document.body.classList.remove(combo.className);
            this.comboHandles.delete(combo.className);
          }, combo.duration ?? 8000);
          this.comboHandles.set(combo.className, timer);
        }

        observeConsoleClose() {
          if (!this.closeButton || this.consoleCloseHandler) return;
          this.consoleCloseHandler = () => this.closeConsole();
          this.closeButton.addEventListener("click", this.consoleCloseHandler);
        }

        bindEggs() {
          if (this.eggsBound) return;
          const eggElements = document.querySelectorAll("[data-egg]");
          eggElements.forEach((el) => {
            const key = el.dataset.egg;
            if (key === "brand-signal") this.attachBrandEgg(el);
            if (key === "diagram-flare") this.attachDiagramEgg(el);
          });
        }

        attachBrandEgg(el) {
          let clicks = 0;
          let timer = null;
          const handler = () => {
            clicks += 1;
            if (timer) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
              clicks = 0;
            }, 600);
            if (clicks >= 3) {
              clicks = 0;
              document.body.classList.toggle("brand-glow");
              const active = document.body.classList.contains("brand-glow");
              if (active && !this.achievements.has('egg-brand')) {
                this.unlockAchievement('egg-brand', {
                  title: 'Brand resonance',
                  message: 'Trilobe signature radiates over the shell.',
                  kind: 'eggs',
                  score: this.scoreWeights.eggs,
                  glyphTitle: 'Brand Resonance',
                  glyphBody: 'The d4 nodes resonate with low-latency nostalgia.',
                  toast: false,
                  effectTrigger: 'eggBrandGlow',
                });
              }
              this.showToast(
                active ? "Brand glyph glowing" : "Brand glow released",
                active
                  ? "Trilobe signature radiates over the shell."
                  : "Luminosity returned to baseline.",
                { duration: 4200 },
              );
              this.updateGlyphCache(
                active ? "Brand Resonance" : "Glow Damped",
                active
                  ? "The d4 nodes resonate with low-latency nostalgia."
                  : "Glyph reservoir returns to idle.",
                { duration: 5200 },
              );
            }
          };
          el.addEventListener("click", handler);
          this.eggHandlers.set(el, {
            type: "click",
            handler,
            cleanup: () => {
              if (timer) window.clearTimeout(timer);
            },
          });
        }

        attachDiagramEgg(el) {
          let active = false;
          const handler = () => {
            active = !active;
            el.classList.toggle("diagram-flare-active", active);
            if (active) {
              if (!this.achievements.has('egg-diagram')) {
                this.unlockAchievement('egg-diagram', {
                  title: 'Diagram flare sequence',
                  message: 'Architectural edges electrified.',
                  kind: 'eggs',
                  score: this.scoreWeights.eggs,
                  glyphTitle: 'Diagram Flare',
                  glyphBody: 'Signal threads reveal cross-layer pathways.',
                  toast: false,
                  effectTrigger: 'eggDiagramFlare',
                });
              }
              this.showToast("Diagram flare", "Architectural edges are now electrified.");
              this.updateGlyphCache(
                "Diagram Flare",
                "Signal threads reveal cross-layer pathways.",
              );
            } else {
              this.showToast("Diagram grounded", "Flare dissipated, blueprint stable.");
            }
          };
          el.addEventListener("dblclick", handler);
          this.eggHandlers.set(el, {
            type: "dblclick",
            handler,
            cleanup: () => {},
          });
        }

        toggleLocked(word, options = {}) {
          const nextState = !word.locked;
          this.setLocked(word, nextState);
          if (nextState) {
            if (word.moisture < 60) {
              this.changeMoisture(word, 65 - word.moisture, { silent: true });
            }
            this.showToast(
              `${word.name} maintained`,
              options.viaPanel
                ? "Panel lock engaged. Sequence stability increased."
                : "Click again to release or double-click to dry out.",
            );
            this.handleSequence(word);
          } else {
            this.showToast(
              `${word.name} released`,
              "Moisture levels will now drift back to baseline.",
            );
            if (word.sequenceKey) this.resetSequence(word.sequenceKey, { silent: true });
          }
        }

        setLocked(word, state) {
          word.locked = state;
          word.el.dataset.locked = state ? "true" : "false";
          if (!state && !word.moisture) {
            word.el.classList.remove("is-active");
          }
          if (word.panelRow) {
            const maintainBtn = word.panelRow.querySelector('[data-action="maintain"]');
            if (maintainBtn) maintainBtn.textContent = state ? "Release" : "Maintain";
          }
          if (!state && word.sequenceKey) {
            const seq = this.sequences.get(word.sequenceKey);
            if (seq) {
              seq.lockedWords = seq.lockedWords.filter((w) => w !== word);
            }
          }
        }

        dryWord(word) {
          this.stopLongHover(word);
          this.setLocked(word, false);
          this.changeMoisture(word, -word.moisture, { silent: true });
          word.activated = false;
          this.syncWord(word);
          this.showToast(
            `${word.name} de-moistified`,
            "Resonance reset to zero. Start the weave again.",
          );
          if (word.sequenceKey) this.resetSequence(word.sequenceKey, { silent: true });
        }

        changeMoisture(word, delta, options = {}) {
          const previous = word.moisture;
          let next = Math.max(0, Math.min(100, previous + delta));
          if (Number.isNaN(next)) next = 0;
          if (next === previous) return;
          word.moisture = next;
          this.syncWord(word);
          if (word.effectTrigger) {
            if (next >= 70 && !word.effectTriggered) {
              this.triggerWordEffect(word.effectTrigger, word);
              word.effectTriggered = true;
            } else if (next <= 5 && word.effectTriggered && !word.locked) {
              word.effectTriggered = false;
            }
          }
          if (!options.silent) this.onMoistureChanged(word, previous, next);
        }

        syncWord(word) {
          word.el.style.setProperty("--moisture", word.moisture);
          word.el.dataset.state = word.moisture > 0 ? "active" : "dry";
          if (word.panelRow) {
            const fill = word.panelRow.querySelector(".word-state-fill");
            if (fill) fill.style.width = `${word.moisture}%`;
          }
        }

        startDecay() {
          if (this.decayTimer) return;
          this.decayTimer = window.setInterval(() => {
            this.words.forEach((word) => {
              if (word.locked) return;
              if (word.moisture <= 0) return;
              this.changeMoisture(word, -3, { silent: true });
            });
          }, 1600);
        }

        handleSequence(word) {
          if (!word.sequenceKey) return;
          const seq = this.sequences.get(word.sequenceKey);
          if (!seq || seq.solved) return;
          if (!word.locked) {
            this.resetSequence(word.sequenceKey, { silent: true });
            return;
          }
          const expected = seq.progress + 1;
          if (word.sequenceStep === expected) {
            seq.progress = expected;
            if (!seq.lockedWords.includes(word)) seq.lockedWords.push(word);
            const hint = seq.hints?.[expected - 1] || word.name;
            this.showToast(`Sequence ${expected}/${seq.totalSteps}`, hint);
            if (seq.progress === seq.totalSteps) {
              this.onSequenceSolved(seq);
            }
          } else {
            this.showToast(
              "Sequence misaligned",
              "Release the anchors and begin with the fabric.",
            );
            this.resetSequence(word.sequenceKey, { silent: true });
          }
        }

        resetSequence(key, options = {}) {
          if (!key) return;
          const seq = this.sequences.get(key);
          if (!seq || seq.solved) return;
          seq.progress = 0;
          seq.lockedWords.forEach((lockedWord) => {
            this.setLocked(lockedWord, false);
            lockedWord.el.classList.remove("sequence-solved");
          });
          seq.lockedWords = [];
          if (!options.silent) {
            const hint = seq.hints?.[0] || "Find the first anchor again.";
            this.showToast("Sequence reset", hint);
          }
        }

        onSequenceSolved(seq) {
          seq.solved = true;
          seq.lockedWords.forEach((word) => word.el.classList.add("sequence-solved"));
          const title = seq.title || "Sequence sealed";
          const message = seq.message || "Telemetry unlocked.";
          this.unlockAchievement(`sequence-${seq.key}`, {
            title,
            message,
            kind: 'sequences',
            score: this.scoreWeights.sequences,
            glyphTitle: seq.glyph?.title || title,
            glyphBody: seq.glyph?.body || message,
            glyphDuration: 6400,
            effectTrigger: seq.effectTrigger || `sequence-${seq.key}`,
          });
          this.openConsole({ title, body: message });
          window.setTimeout(() => {
            seq.lockedWords.forEach((word) => {
              word.el.classList.remove("sequence-solved");
              this.setLocked(word, false);
            });
            seq.lockedWords = [];
          }, 6000);
        }

        handlePattern(word) {
          if (!word.patternKey || !word.patternStep) return;
          const pattern = this.patterns.get(word.patternKey);
          if (!pattern || pattern.solved) return;
          if (pattern.timeout) window.clearTimeout(pattern.timeout);
          pattern.timeout = window.setTimeout(() => {
            this.resetPattern(word.patternKey, { silent: true });
          }, 4500);
          const expected = pattern.progress + 1;
          if (word.patternStep === expected) {
            pattern.progress = expected;
            word.el.classList.add("pattern-progress");
            const hint = pattern.hints?.[expected - 1] || word.name;
            this.showToast(pattern.title || `Pattern ${pattern.key}`, hint);
            if (pattern.progress === pattern.totalSteps) {
              this.onPatternSolved(pattern);
            }
          } else {
            this.resetPattern(word.patternKey);
            if (word.patternStep === 1) {
              pattern.progress = 1;
              word.el.classList.add("pattern-progress");
              const hint = pattern.hints?.[0] || word.name;
              this.showToast(pattern.title || `Pattern ${pattern.key}`, hint);
              pattern.timeout = window.setTimeout(() => {
                this.resetPattern(word.patternKey, { silent: true });
              }, 4500);
            }
          }
        }

        resetPattern(key, options = {}) {
          if (!key) return;
          const pattern = this.patterns.get(key);
          if (!pattern || pattern.solved) return;
          if (pattern.timeout) {
            window.clearTimeout(pattern.timeout);
            pattern.timeout = null;
          }
          pattern.progress = 0;
          pattern.words.forEach((word) => {
            if (!word) return;
            word.el.classList.remove("pattern-progress", "pattern-complete");
          });
          if (!options.silent) {
            const hint = pattern.hints?.[0] || "Trace the first anchor again.";
            this.showToast("Pattern reset", hint);
          }
        }

        onPatternSolved(pattern) {
          pattern.solved = true;
          if (pattern.timeout) {
            window.clearTimeout(pattern.timeout);
            pattern.timeout = null;
          }
          pattern.words.forEach((word) => {
            if (!word) return;
            word.el.classList.remove("pattern-progress");
            word.el.classList.add("pattern-complete");
          });
          document.body.classList.add(`${pattern.key}-mode`);
          const title = pattern.title || "Pattern sealed";
          const message = pattern.message || "Hidden glyphs align in the cache.";
          this.unlockAchievement(`pattern-${pattern.key}`, {
            title,
            message,
            kind: 'patterns',
            score: this.scoreWeights.patterns,
            glyphTitle: title,
            glyphBody: message,
            glyphDuration: 6800,
            effectTrigger: pattern.effectTrigger || `pattern-${pattern.key}`,
          });
        }

        startLongHover(word) {
          if (!word.longHint) return;
          this.stopLongHover(word);
          const timer = window.setTimeout(() => {
            if (!word.whisperUnlocked) {
              this.unlockAchievement(`whisper-${word.id}`, {
                title: `${word.name} whisper`,
                message: word.longHint,
                kind: 'whispers',
                score: this.scoreWeights.whispers,
                effectTrigger: 'whisperGlow',
                toast: false,
              });
              word.whisperUnlocked = true;
            }
            this.showToast(word.name, word.longHint, { duration: 4800 });
            word.el.classList.add("long-hovered");
            this.changeMoisture(word, 10, { silent: true });
          }, 1400);
          this.longHoverTimers.set(word.id, timer);
        }

        stopLongHover(word) {
          const timer = this.longHoverTimers.get(word.id);
          if (timer) {
            window.clearTimeout(timer);
            this.longHoverTimers.delete(word.id);
          }
          word.el.classList.remove("long-hovered");
        }

        onMoistureChanged(word, previous, next) {
          // Panel auto-show disabled - too distracting
          // if (!this.panelVisible) this.setPanelVisible(true);
          if (next > 0) {
            word.el.classList.add("is-active");
          } else if (!word.locked) {
            word.el.classList.remove("is-active");
          }
          if (previous < 35 && next >= 35) {
            const message =
              word.sequenceHint || word.patternHint || "Resonance threshold achieved.";
            this.showToast(word.name, message);
            word.activated = true;
          }
          if (next === 0) {
            word.activated = false;
          }
        }

        setPanelVisible(show) {
          if (!this.panel) return;
          this.panelVisible = show;
          this.panel.dataset.visible = show ? "true" : "false";
        }

        showToast(title, message, options = {}) {
          return; // Disabled - keep experience simple
          if (!this.toast) return;
          const strong = this.toast.querySelector("strong");
          const detail = this.toast.querySelector("span");
          if (strong) strong.textContent = title;
          if (detail) detail.textContent = message;
          this.toast.dataset.visible = "true";
          if (this.toastTimer) window.clearTimeout(this.toastTimer);
          const duration = options.duration ?? 3600;
          this.toastTimer = window.setTimeout(() => {
            this.toast.dataset.visible = "false";
          }, duration);
        }

        updateGlyphCache(title, body, options = {}) {
          return; // Disabled - keep experience simple
          if (!this.glyphCache) return;
          if (!title && !body) return;
          if (title && this.glyphTitleEl) this.glyphTitleEl.textContent = title;
          if (body && this.glyphBodyEl) this.glyphBodyEl.textContent = body;
          this.glyphCache.dataset.visible = "true";
          this.glyphCache.setAttribute("aria-hidden", "false");
          if (this.glyphTimer) window.clearTimeout(this.glyphTimer);
          const duration = options.duration ?? 6400;
          this.glyphTimer = window.setTimeout(() => {
            this.glyphCache.dataset.visible = "false";
            this.glyphCache.setAttribute("aria-hidden", "true");
          }, duration);
        }

        openConsole(payload = {}) {
          return; // Disabled - keep experience simple
          if (!this.console) return;
          if (this.consoleTitleEl && payload.title) {
            this.consoleTitleEl.textContent = payload.title;
          }
          if (this.consoleBodyEl && payload.body) {
            this.consoleBodyEl.textContent = payload.body;
          }
          this.console.dataset.visible = "true";
          this.console.setAttribute("aria-hidden", "false");
          this.closeButton?.focus({ preventScroll: true });
        }

        closeConsole() {
          if (!this.console) return;
          this.console.dataset.visible = "false";
          this.console.setAttribute("aria-hidden", "true");
          if (this.consoleTitleEl) this.consoleTitleEl.textContent = this.consoleDefaults.title;
          if (this.consoleBodyEl) this.consoleBodyEl.textContent = this.consoleDefaults.body;
        }
      }

      let wordFx = null;
      let wordFxHasShownIntro = false;

      // Unordered combinations (like SPDF) - can be completed in any order
      const UNORDERED_COMBINATIONS = {
        spdf: {
          pattern: [7, 9, 22, 30], // sharp(S), principal(P), diffuse(D), fundamental(F)
          completionEffect: "spdfCompletion",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.25, effect: "orbitalGlow" },
            { threshold: 0.5, effect: "quantumPulse" },
            { threshold: 0.75, effect: "electronCloud" }
          ]
        },
        allWords: {
          pattern: Array.from({length: 34}, (_, i) => i), // All word indices 0-33
          completionEffect: "ultimateMagic",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.25, effect: "shimmer" },
            { threshold: 0.5, effect: "glow" },
            { threshold: 0.75, effect: "pulseIntensify" }
          ]
        },
        // New combinations to reach 16 total
        cosmicJourney: {
          pattern: [1, 2, 3, 4], // traveling, through, another, dimension
          completionEffect: "cosmic_journey",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "starTrail" },
            { threshold: 0.75, effect: "warpGlow" }
          ]
        },
        dreamState: {
          pattern: [25, 27, 28], // mind, lucid, dreaming
          completionEffect: "dream_state",
          allowPartialProgress: false
        },
        quantumRealm: {
          pattern: [10, 11, 12, 14], // quantum, rules, vanish, atoms
          completionEffect: "quantum_realm",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "quantumFlicker" },
            { threshold: 0.75, effect: "atomicPulse" }
          ]
        },
        thoughtStream: {
          pattern: [23, 25, 31, 33], // thoughts, mind, reason, concept
          completionEffect: "thought_stream",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "neuralSpark" }
          ]
        },
        shadowPlay: {
          pattern: [17, 19, 20], // shadow, substance, conspire
          completionEffect: "shadow_play",
          allowPartialProgress: false
        },
        orbitalDance: {
          pattern: [7, 13, 14, 15], // sharp, 64-orbital, atoms, resonate
          completionEffect: "orbital_dance",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "orbitalRing" }
          ]
        },
        existenceParadox: {
          pattern: [3, 29, 32], // another, is, without
          completionEffect: "existence_paradox",
          allowPartialProgress: false
        },
        mindMaze: {
          pattern: [23, 25, 27, 33], // thoughts, mind, lucid, concept
          completionEffect: "mind_maze",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "mazeFlicker" },
            { threshold: 0.75, effect: "synapseGlow" }
          ]
        },
        cuspEdge: {
          pattern: [5, 7, 8], // nearing, sharp, cusp
          completionEffect: "cusp_edge",
          allowPartialProgress: false
        },
        resonanceField: {
          pattern: [13, 14, 15, 16], // 64-orbital, atoms, resonate, gently
          completionEffect: "resonance_field",
          allowPartialProgress: true,
          progressEffects: [
            { threshold: 0.5, effect: "fieldHum" }
          ]
        },
        voidPassage: {
          pattern: [1, 4, 12], // traveling, dimension, vanish
          completionEffect: "void_passage",
          allowPartialProgress: false
        },
        etherealBond: {
          pattern: [18, 21], // and, and (the two "and" words)
          completionEffect: "ethereal_bond",
          allowPartialProgress: false
        },
        doubleThrough: {
          pattern: [2, 24], // through, through (both instances)
          completionEffect: "double_through",
          allowPartialProgress: false
        },
        fundamentalTruth: {
          pattern: [11, 29, 30], // rules, is, fundamental
          completionEffect: "fundamental_truth",
          allowPartialProgress: false
        }
      };
      
      const SEQUENCE_DEFINITIONS = {
        d4da: { pattern: [4, 15, 22, 31], completionEffect: "d4da" },
        reality: { pattern: [17, 19, 20], completionEffect: "spiralMain" },
        mind: { pattern: [27, 30, 32, 33], completionEffect: "brainMain" },
        travel_dimension: {
          pattern: [1, 3, 4],
          completionEffect: "travel_dimension",
        },
        quantum_vanish: {
          pattern: [10, 11, 12],
          completionEffect: "quantum_vanish",
        },
        orbital_resonate: {
          pattern: [13, 14, 15],
          completionEffect: "orbital_resonate",
        },
        substance_conspire: {
          pattern: [19, 20],
          completionEffect: "substance_conspire",
        },
        diffuse_thoughts: {
          pattern: [22, 23],
          completionEffect: "diffuse_thoughts",
        },
        lucid_concept: { pattern: [27, 33], completionEffect: "lucid_concept" },
        without_reason: {
          pattern: [32, 31],
          completionEffect: "without_reason",
        },
        sharp_cusp: { pattern: [7, 8], completionEffect: "sharp_cusp" },
        travel_through_another: {
          pattern: [1, 2, 3],
          completionEffect: "travel_through_another",
        },
        repetitive_dreaming: {
          pattern: [26, 27, 28],
          completionEffect: "repetitive_dreaming",
        },
        // New sequences to reach 16 total
        gentle_resonance: {
          pattern: [16, 15, 14], // gently → resonate → atoms
          completionEffect: "gentle_resonance",
        },
        nearing_cusp: {
          pattern: [5, 6, 7, 8], // nearing → a → sharp → cusp
          completionEffect: "nearing_cusp",
        },
        fundamental_reason: {
          pattern: [30, 31, 33], // fundamental → reason → concept
          completionEffect: "fundamental_reason",
        },
      };
      // Common sound for all sequences
      Object.values(SEQUENCE_DEFINITIONS).forEach(
        (s) =>
          (s.sound = {
            progress: "sequenceProgress",
            complete: "sequenceComplete",
            fail: "sequenceFail",
          })
      );

      const LEGACY_SEQUENCE_ACHIEVEMENTS = {
        d4da: {
          title: "Tesseract Chant",
          message: "The d4da mantra echoed across the void.",
          score: 120,
          effectTrigger: 'legacySequenceD4DA',
        },
        reality: {
          title: "Reality Fold",
          message: "Shadow and substance aligned in tandem.",
          score: 95,
          effectTrigger: 'legacySequenceReality',
        },
        mind: {
          title: "Mind Lattice",
          message: "Lucid fragments snapped into place.",
          score: 95,
          effectTrigger: 'legacySequenceMind',
        },
        travel_dimension: {
          title: "Transit Loop",
          message: "Dimensional gateways hummed in phase.",
          score: 80,
          effectTrigger: 'legacySequenceTravelDimension',
        },
        quantum_vanish: {
          title: "Quantum Shear",
          message: "The vanish sequence stabilized the field.",
          score: 80,
          effectTrigger: 'legacySequenceQuantumVanish',
        },
        orbital_resonate: {
          title: "Orbital Chorus",
          message: "Sixty-four shells rang in sympathy.",
          score: 90,
          effectTrigger: 'legacySequenceOrbitalResonate',
        },
        substance_conspire: {
          title: "Conspiracy Eye",
          message: "Watching lenses traced your pathway.",
          score: 75,
          effectTrigger: 'legacySequenceSubstanceConspire',
        },
        diffuse_thoughts: {
          title: "Diffusion Bloom",
          message: "Thoughts diffused into stellar mist.",
          score: 75,
          effectTrigger: 'legacySequenceDiffuseThoughts',
        },
        lucid_concept: {
          title: "Lucid Concept",
          message: "Conceptual arcs glowed awake.",
          score: 80,
          effectTrigger: 'legacySequenceLucidConcept',
        },
        without_reason: {
          title: "Reasonless Spiral",
          message: "Chaos obeyed your cadence.",
          score: 90,
          effectTrigger: 'legacySequenceWithoutReason',
        },
        sharp_cusp: {
          title: "Cusp Signature",
          message: "The cusp sang into the abyss.",
          score: 70,
          effectTrigger: 'legacySequenceSharpCusp',
        },
        travel_through_another: {
          title: "Traverse Resonance",
          message: "Every corridor flickered alive.",
          score: 80,
          effectTrigger: 'legacySequenceTravelThroughAnother',
        },
        repetitive_dreaming: {
          title: "Dream Loop",
          message: "Repetition turned lucid.",
          score: 85,
          effectTrigger: 'legacySequenceRepetitiveDreaming',
        },
        // New sequence achievements
        gentle_resonance: {
          title: "Harmonic Wave",
          message: "Gentle atoms resonated in perfect harmony.",
          score: 75,
          effectTrigger: 'legacySequenceGentleResonance',
        },
        nearing_cusp: {
          title: "Edge Approach",
          message: "You neared the sharp cusp of singularity.",
          score: 85,
          effectTrigger: 'legacySequenceNearingCusp',
        },
        fundamental_reason: {
          title: "Core Truth",
          message: "Fundamental reason crystallized into concept.",
          score: 90,
          effectTrigger: 'legacySequenceFundamentalReason',
        },
      };

      const LEGACY_COMBO_ACHIEVEMENTS = {
        spdf: {
          title: "SPDF Cascade",
          message: "Orbital shells chimed in octave.",
          score: 110,
          effectTrigger: 'legacyComboSpdf',
        },
        // New combination achievements
        cosmicJourney: {
          title: "Cosmic Voyage",
          message: "Traveled through another dimension completely.",
          score: 100,
          effectTrigger: 'legacyComboCosmicJourney',
        },
        dreamState: {
          title: "Lucid Awakening",
          message: "Mind entered the lucid dreaming state.",
          score: 85,
          effectTrigger: 'legacyComboDreamState',
        },
        quantumRealm: {
          title: "Quantum Uncertainty",
          message: "Quantum rules vanished with the atoms.",
          score: 95,
          effectTrigger: 'legacyComboQuantumRealm',
        },
        thoughtStream: {
          title: "Neural Flow",
          message: "Thoughts streamed through mind to concept.",
          score: 90,
          effectTrigger: 'legacyComboThoughtStream',
        },
        shadowPlay: {
          title: "Dark Conspiracy",
          message: "Shadow and substance conspired as one.",
          score: 80,
          effectTrigger: 'legacyComboShadowPlay',
        },
        orbitalDance: {
          title: "Atomic Ballet",
          message: "64-orbital atoms resonated sharply.",
          score: 95,
          effectTrigger: 'legacyComboOrbitalDance',
        },
        existenceParadox: {
          title: "Being Paradox",
          message: "Another is without - existence questioned.",
          score: 75,
          effectTrigger: 'legacyComboExistenceParadox',
        },
        mindMaze: {
          title: "Labyrinth Mind",
          message: "Thoughts navigated the lucid concept maze.",
          score: 100,
          effectTrigger: 'legacyComboMindMaze',
        },
        cuspEdge: {
          title: "Razor Edge",
          message: "Neared the sharp cusp boundary.",
          score: 70,
          effectTrigger: 'legacyComboCuspEdge',
        },
        resonanceField: {
          title: "Harmonic Field",
          message: "64-orbital atoms resonate gently in the field.",
          score: 90,
          effectTrigger: 'legacyComboResonanceField',
        },
        voidPassage: {
          title: "Void Transit",
          message: "Traveled through dimension to vanish.",
          score: 80,
          effectTrigger: 'legacyComboVoidPassage',
        },
        etherealBond: {
          title: "Conjunction Link",
          message: "The dual 'and' words formed an ethereal bond.",
          score: 60,
          effectTrigger: 'legacyComboEtherealBond',
        },
        doubleThrough: {
          title: "Twin Passage",
          message: "Both 'through' words opened dual portals.",
          score: 65,
          effectTrigger: 'legacyComboDoubleThrough',
        },
        fundamentalTruth: {
          title: "Axiom Core",
          message: "Rules are fundamental - truth revealed.",
          score: 85,
          effectTrigger: 'legacyComboFundamentalTruth',
        },
      };

      window.LEGACY_SEQUENCE_ACHIEVEMENTS = LEGACY_SEQUENCE_ACHIEVEMENTS;
      window.LEGACY_COMBO_ACHIEVEMENTS = LEGACY_COMBO_ACHIEVEMENTS;

      const TESSERACT_VERTICES_4D = [
        [-1, -1, -1, -1],
        [-1, -1, -1, 1],
        [-1, -1, 1, -1],
        [-1, -1, 1, 1],
        [-1, 1, -1, -1],
        [-1, 1, -1, 1],
        [-1, 1, 1, -1],
        [-1, 1, 1, 1],
        [1, -1, -1, -1],
        [1, -1, -1, 1],
        [1, -1, 1, -1],
        [1, -1, 1, 1],
        [1, 1, -1, -1],
        [1, 1, -1, 1],
        [1, 1, 1, -1],
        [1, 1, 1, 1],
      ];
      const TESSERACT_EDGES = [
        [0, 1],
        [0, 2],
        [0, 4],
        [0, 8],
        [1, 3],
        [1, 5],
        [1, 9],
        [2, 3],
        [2, 6],
        [2, 10],
        [3, 7],
        [3, 11],
        [4, 5],
        [4, 6],
        [4, 12],
        [5, 7],
        [5, 13],
        [6, 7],
        [6, 14],
        [7, 15],
        [8, 9],
        [8, 10],
        [8, 12],
        [9, 11],
        [9, 13],
        [10, 11],
        [10, 14],
        [11, 15],
        [12, 13],
        [12, 14],
        [13, 15],
        [14, 15],
      ];

      // --- SHADER SOURCES ---
      const particleColumnVertexShaderSource = `attribute vec4 a_position; void main() { gl_Position = a_position; }`;
      const particleColumnFragmentShaderSource = `#ifdef GL_ES
precision mediump float;
#endif
uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_focusPoint;
uniform float u_warpFactor;

#define N_COLUMNS 500.0
#define NUM_FADE_CURVES 7

float random (in vec2 st) { return fract(sin(dot(st.xy, vec2(12.9898,78.233))) * 43758.5453123); }
vec3 randomRGB(vec2 seed_base) { return vec3(random(seed_base + vec2(0.1, 0.7)), random(seed_base + vec2(0.3, 0.2)), random(seed_base + vec2(0.5, 0.9))); }

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution.xy;
    vec2 dir = uv - u_focusPoint;
    float dist = length(dir);
    
    // Warp effect
    vec2 warped_uv = u_focusPoint + normalize(dir) * pow(dist, 1.0 + u_warpFactor * 0.5);
    
    // Dynamic color seed based on time and warp
    vec2 color_seed = warped_uv + u_time * 0.01;
    vec3 particleColor = randomRGB(color_seed);
    
    float column_id_float = floor(warped_uv.x * N_COLUMNS);
    float fade_control_y = warped_uv.y;
    float calculated_alpha = 0.0;
    
    vec2 curve_seed = vec2(column_id_float + 0.5, (column_id_float + 0.5) * 0.33 + u_time * 0.001);
    int curve_type = int(floor(random(curve_seed) * float(NUM_FADE_CURVES)));
    
    float exponents[NUM_FADE_CURVES];
    exponents[0]=0.48; exponents[1]=0.49; exponents[2]=0.5; exponents[3]=0.51; exponents[4]=0.52; exponents[5]=0.53; exponents[6]=0.54;

    for (int i=0; i < NUM_FADE_CURVES; ++i) {
        float selector = 1.0 - step(0.001, abs(float(curve_type) - float(i)));
        calculated_alpha += (1.0 - pow(fade_control_y, exponents[i])) * selector;
    }
    
    float final_alpha = clamp(calculated_alpha, 0.0, 1.0) * (1.0 - pow(dist, 2.0)); // Fade at edges
    gl_FragColor = vec4(particleColor, final_alpha);
}`;

      // --- GLOBAL STATE VARIABLES ---
      let gl;
      let starShaderProgram,
        tesseractShaderProgram,
        particleShaderProgram,
        d4daFrameShaderProgram,
        spiralShaderProgram,
        basicShapeShaderProgram,
        particleColumnShaderProgram;
      let starPositionBuffer, starSizeBuffer, starOpacityBuffer;
      let tesseractVertexBuffer, tesseractIndexBuffer;
      let particleBuffer,
        d4daFrameVertexBuffer,
        spiralBufferMain,
        shapeBuffer,
        particleColumnQuadBuffer;
      let starPositions = null,
        starBaseOpacities = null,
        starTwinklePhases = null,
        starTwinkleSpeeds = null;
      let perspectiveMatrix = new Float32Array(16),
        orthoMatrix = new Float32Array(16);
      let particles = [];
      let activeEffects = {
        tesseracts: [], // Replaces tesseractMain
        d4daFrame: null,
        spirals: [], // Replaces spiralMain
        spdfCompletion: null,
        movingShapes: [],
        brainMain: null,
        eyeMain: null,
        cuspMain: null,
        particleColumnEffect: null,
      };
      let pointerState = {
        id: null,
        x: -1,
        y: -1,
        startX: -1,
        startY: -1,
        down: false,
        startTime: 0,
      };
      let textWordElements = [],
        textCharacterElements = [];
      let spdfHoveredWord = null;
      let textBlockPermanentlyUnblurred = false;
      let currentCharacterHighlight = null;
      let sequenceStates = {};
      let unorderedStates = {};
      let clickedWords = new Set(); // Track all clicked words
      let audioContext,
        audioSources = {};
      let devicePixelRatio = window.devicePixelRatio || 1;
      let canvasWidth, canvasHeight, currentFontSize, currentLineHeight;
      let lastTimestamp = 0,
        deltaTime = 0;

      // Make essential variables globally accessible for d4da-effects.js
      window.gl = gl;
      window.canvasWidth = canvasWidth;
      window.canvasHeight = canvasHeight;
      window.pointerState = pointerState;
      window.particles = particles;
      window.activeEffects = activeEffects;
      window.lastTimestamp = lastTimestamp;
      window.deltaTime = deltaTime;
      window.audioContext = audioContext;
      window.audioSources = audioSources;
      window.textWordElements = textWordElements;
      window.textCharacterElements = textCharacterElements;
      window.spdfHoveredWord = spdfHoveredWord;
      window.currentCharacterHighlight = currentCharacterHighlight;
      window.sequenceStates = sequenceStates;
      window.textBlockPermanentlyUnblurred = textBlockPermanentlyUnblurred;
      window.perspectiveMatrix = perspectiveMatrix;
      window.orthoMatrix = orthoMatrix;
      window.starPositions = starPositions;
      window.starBaseOpacities = starBaseOpacities;
      window.starTwinklePhases = starTwinklePhases;
      window.starTwinkleSpeeds = starTwinkleSpeeds;
      window.devicePixelRatio = devicePixelRatio;
      window.currentFontSize = currentFontSize;
      window.currentLineHeight = currentLineHeight;
      
      // Make shader programs accessible
      window.starShaderProgram = starShaderProgram;
      window.tesseractShaderProgram = tesseractShaderProgram;
      window.particleShaderProgram = particleShaderProgram;
      window.d4daFrameShaderProgram = d4daFrameShaderProgram;
      window.spiralShaderProgram = spiralShaderProgram;
      window.basicShapeShaderProgram = basicShapeShaderProgram;
      window.particleColumnShaderProgram = particleColumnShaderProgram;
      
      // Make buffers accessible
      window.starPositionBuffer = starPositionBuffer;
      window.starSizeBuffer = starSizeBuffer;
      window.starOpacityBuffer = starOpacityBuffer;
      window.tesseractVertexBuffer = tesseractVertexBuffer;
      window.tesseractIndexBuffer = tesseractIndexBuffer;
      window.particleBuffer = particleBuffer;
      window.d4daFrameVertexBuffer = d4daFrameVertexBuffer;
      window.spiralBufferMain = spiralBufferMain;
      window.shapeBuffer = shapeBuffer;
      window.particleColumnQuadBuffer = particleColumnQuadBuffer;
      
      // Make constants accessible
      window.STAR_COUNT = STAR_COUNT;
      window.STAR_BASE_SPEED = STAR_BASE_SPEED;
      window.STAR_FAR_DEPTH = STAR_FAR_DEPTH;
      window.STAR_NEAR_DEPTH = STAR_NEAR_DEPTH;
      window.ORBITAL_PARTICLE_SPEED = ORBITAL_PARTICLE_SPEED;
      window.ORBITAL_PARTICLE_LIFE = ORBITAL_PARTICLE_LIFE;
      window.ORBITAL_EMISSION_RATE = ORBITAL_EMISSION_RATE;
      window.ORBITAL_PARTICLE_GRAVITY = ORBITAL_PARTICLE_GRAVITY;
      window.MOVING_SHAPE_DURATION = MOVING_SHAPE_DURATION;
      window.MOVING_SHAPE_SIZE_VW = MOVING_SHAPE_SIZE_VW;
      window.MOVING_SHAPE_MIN_SPEED = MOVING_SHAPE_MIN_SPEED;
      window.MOVING_SHAPE_MAX_SPEED = MOVING_SHAPE_MAX_SPEED;
      window.D4DA_FRAME_DURATION = D4DA_FRAME_DURATION;
      window.D4DA_FRAME_MAX_DEPTH = D4DA_FRAME_MAX_DEPTH;
      window.SPIRAL_DURATION = SPIRAL_DURATION;
      window.SPIRAL_SPEED = SPIRAL_SPEED;
      window.SPDF_COMPLETION_DURATION = SPDF_COMPLETION_DURATION;
      window.SPDF_COMPLETION_SHAPE_SIZE_VW = SPDF_COMPLETION_SHAPE_SIZE_VW;
      window.EFFECT_TRIGGER_WINDOW_MS = EFFECT_TRIGGER_WINDOW_MS;
      
      // Make WORD_DATA_MAP and SEQUENCE_DEFINITIONS accessible
      window.WORD_DATA_MAP = WORD_DATA_MAP;
      window.SEQUENCE_DEFINITIONS = SEQUENCE_DEFINITIONS;
      window.UNORDERED_COMBINATIONS = UNORDERED_COMBINATIONS;
      window.TESSERACT_VERTICES_4D = TESSERACT_VERTICES_4D;
      window.TESSERACT_EDGES = TESSERACT_EDGES;
      window.unorderedStates = unorderedStates;
      window.clickedWords = clickedWords;

      // --- UTILITY FUNCTIONS ---
      const clamp = (num, min, max) => Math.min(Math.max(num, min), max);
      const lerp = (a, b, t) => a + (b - a) * t;
      const randRange = (min, max) => Math.random() * (max - min) + min;
      const rgbHexToRgbNormalized = (hex) => {
        hex = hex.replace("#", "");
        const r = parseInt(hex.substring(0, 2), 16) / 255;
        const g = parseInt(hex.substring(2, 4), 16) / 255;
        const b = parseInt(hex.substring(4, 6), 16) / 255;
        return [r, g, b, 1.0];
      };
      const getWordById = (index) =>
        textWordElements.find((w) => w.globalIndex === index);
      
      // Make utility functions globally accessible
      window.clamp = clamp;
      window.lerp = lerp;
      window.randRange = randRange;
      window.rgbHexToRgbNormalized = rgbHexToRgbNormalized;
      window.getWordById = getWordById;

      // --- SHADER & PROGRAM CREATION ---
      function createShader(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          console.error('Shader compilation error:', gl.getShaderInfoLog(shader));
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      }
      function createProgram(vertexShader, fragmentShader) {
        const program = gl.createProgram();
        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          console.error('Program linking error:', gl.getProgramInfoLog(program));
          return null;
        }
        return program;
      }
      function createStarShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec3 a_position;
          attribute float a_size;
          attribute float a_opacity;
          uniform mat4 u_matrix;
          varying float v_opacity;
          void main() {
            gl_Position = u_matrix * vec4(a_position, 1.0);
            gl_PointSize = a_size * (600.0 / -a_position.z);
            v_opacity = a_opacity;
          }
        `;
        const fragSrc = `
          precision mediump float;
          varying float v_opacity;
          uniform float u_time;
          void main() {
            vec2 coord = gl_PointCoord - vec2(0.5);
            float dist = length(coord);
            if (dist > 0.5) discard;
            float glow = 1.0 - smoothstep(0.0, 0.5, dist);
            vec3 color = mix(vec3(0.9, 0.95, 1.0), vec3(0.6, 0.7, 1.0), dist);
            float twinkle = sin(u_time * 3.0 + v_opacity * 10.0) * 0.2 + 0.8;
            gl_FragColor = vec4(color, v_opacity * glow * glow * twinkle);
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createTesseractShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec3 a_position;
          uniform mat4 u_matrix;
          uniform float u_time;
          varying vec3 v_position;
          varying float v_depth;
          void main() {
            v_position = a_position;
            v_depth = a_position.z;
            vec3 pos = a_position;
            pos.xy += sin(u_time * 2.0 + a_position.z) * 0.02;
            gl_Position = u_matrix * vec4(pos, 1.0);
          }
        `;
        const fragSrc = `
          precision mediump float;
          varying vec3 v_position;
          varying float v_depth;
          uniform vec4 u_color;
          uniform float u_time;
          uniform float u_opacity;
          void main() {
            float pulse = sin(u_time * 3.0 + v_depth * 2.0) * 0.3 + 0.7;
            vec3 color = u_color.rgb * pulse;
            color += vec3(0.2, 0.3, 0.5) * (1.0 - abs(v_depth) / 100.0);
            float edgeGlow = 1.0 - smoothstep(0.0, 0.02, abs(v_position.x));
            edgeGlow += 1.0 - smoothstep(0.0, 0.02, abs(v_position.y));
            gl_FragColor = vec4(color + edgeGlow * 0.5, u_opacity * u_color.a);
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createParticleShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec2 a_position;
          attribute vec4 a_color;
          attribute float a_size;
          uniform mat4 u_matrix;
          varying vec4 v_color;
          void main() {
            gl_Position = u_matrix * vec4(a_position, 0.0, 1.0);
            gl_PointSize = a_size;
            v_color = a_color;
          }
        `;
        const fragSrc = `
          precision mediump float;
          varying vec4 v_color;
          uniform float u_time;
          void main() {
            vec2 coord = gl_PointCoord - vec2(0.5);
            float dist = length(coord);
            if (dist > 0.5) discard;
            float glow = 1.0 - smoothstep(0.0, 0.5, dist);
            float sparkle = sin(u_time * 20.0 + dist * 50.0) * 0.1 + 0.9;
            gl_FragColor = vec4(v_color.rgb * sparkle, v_color.a * glow * glow);
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createD4DAFrameShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec3 a_position;
          uniform mat4 u_matrix;
          uniform float u_depth;
          varying float v_z;
          void main() {
            vec3 pos = a_position;
            pos.z = -u_depth * 100.0;
            v_z = pos.z;
            gl_Position = u_matrix * vec4(pos, 1.0);
          }
        `;
        const fragSrc = `
          precision mediump float;
          varying float v_z;
          uniform vec4 u_color;
          uniform float u_time;
          uniform float u_opacity;
          void main() {
            float fade = 1.0 - (-v_z / 400.0);
            float pulse = sin(u_time * 4.0 + v_z * 0.01) * 0.2 + 0.8;
            vec3 color = mix(u_color.rgb, vec3(1.0, 0.5, 0.0), fade * 0.3);
            // Simple edge glow without fwidth (WebGL 1.0 compatible)
            float glow = smoothstep(0.0, 0.1, fade) * smoothstep(1.0, 0.9, fade);
            gl_FragColor = vec4(color * pulse, u_opacity * fade * (0.5 + glow * 0.5));
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createSpiralShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec2 a_position;
          uniform mat4 u_matrix;
          uniform float u_time;
          varying vec2 v_position;
          void main() {
            v_position = a_position;
            float spiral = u_time * 2.0;
            mat2 rot = mat2(cos(spiral), -sin(spiral), sin(spiral), cos(spiral));
            vec2 pos = rot * a_position;
            gl_Position = u_matrix * vec4(pos, sin(u_time) * 0.1, 1.0);
            gl_PointSize = 3.0 + sin(u_time * 5.0 + length(a_position)) * 2.0;
          }
        `;
        const fragSrc = `
          precision mediump float;
          varying vec2 v_position;
          uniform vec4 u_color;
          uniform float u_time;
          uniform float u_opacity;
          void main() {
            vec2 coord = gl_PointCoord - vec2(0.5);
            float dist = length(coord);
            if (dist > 0.5) discard;
            float spiral = atan(v_position.y, v_position.x) + u_time * 3.0;
            vec3 color = u_color.rgb;
            color.r += sin(spiral * 3.0) * 0.3;
            color.g += cos(spiral * 4.0) * 0.3;
            color.b += sin(spiral * 5.0) * 0.3;
            float glow = 1.0 - smoothstep(0.0, 0.5, dist);
            gl_FragColor = vec4(color, u_opacity * glow * glow);
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createBasicShapeShaders() {
        const vertSrc = `
          precision mediump float;
          attribute vec2 a_position;
          uniform mat4 u_matrix;
          uniform vec2 u_position;
          uniform float u_rotation;
          uniform float u_scale;
          void main() {
            float c = cos(u_rotation);
            float s = sin(u_rotation);
            mat2 rot = mat2(c, -s, s, c);
            vec2 pos = rot * (a_position * u_scale) + u_position;
            gl_Position = u_matrix * vec4(pos, 0.0, 1.0);
          }
        `;
        const fragSrc = `
          precision mediump float;
          uniform vec4 u_color;
          uniform float u_time;
          void main() {
            float pulse = sin(u_time * 10.0) * 0.1 + 0.9;
            vec3 color = u_color.rgb * pulse;
            color += vec3(0.2, 0.3, 0.4) * sin(u_time * 5.0) * 0.2;
            gl_FragColor = vec4(color, u_color.a);
          }
        `;
        const vert = createShader(gl.VERTEX_SHADER, vertSrc);
        const frag = createShader(gl.FRAGMENT_SHADER, fragSrc);
        return createProgram(vert, frag);
      }
      function createParticleColumnShaders() {
        const vert = createShader(gl.VERTEX_SHADER, particleColumnVertexShaderSource);
        const frag = createShader(gl.FRAGMENT_SHADER, particleColumnFragmentShaderSource);
        return createProgram(vert, frag);
      }

      // --- MATRIX MATH ---
      function mat4Perspective(out, fov, aspect, near, far) {
        const f = 1.0 / Math.tan(fov / 2);
        const nf = 1 / (near - far);
        out[0] = f / aspect;
        out[1] = 0;
        out[2] = 0;
        out[3] = 0;
        out[4] = 0;
        out[5] = f;
        out[6] = 0;
        out[7] = 0;
        out[8] = 0;
        out[9] = 0;
        out[10] = (far + near) * nf;
        out[11] = -1;
        out[12] = 0;
        out[13] = 0;
        out[14] = 2 * far * near * nf;
        out[15] = 0;
        return out;
      }
      function mat4Orthographic(out, left, right, bottom, top, near, far) {
        const lr = 1 / (left - right);
        const bt = 1 / (bottom - top);
        const nf = 1 / (near - far);
        out[0] = -2 * lr;
        out[1] = 0;
        out[2] = 0;
        out[3] = 0;
        out[4] = 0;
        out[5] = -2 * bt;
        out[6] = 0;
        out[7] = 0;
        out[8] = 0;
        out[9] = 0;
        out[10] = 2 * nf;
        out[11] = 0;
        out[12] = (left + right) * lr;
        out[13] = (top + bottom) * bt;
        out[14] = (far + near) * nf;
        out[15] = 1;
        return out;
      }
      function mat4Identity(out) {
        out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
        out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
        out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
        out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
        return out;
      }
      function mat4Translate(out, a, v) {
        const x = v[0], y = v[1], z = v[2];
        if (a === out) {
          out[12] = a[0] * x + a[4] * y + a[8] * z + a[12];
          out[13] = a[1] * x + a[5] * y + a[9] * z + a[13];
          out[14] = a[2] * x + a[6] * y + a[10] * z + a[14];
          out[15] = a[3] * x + a[7] * y + a[11] * z + a[15];
        } else {
          const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
          const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
          const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
          out[0] = a00; out[1] = a01; out[2] = a02; out[3] = a03;
          out[4] = a10; out[5] = a11; out[6] = a12; out[7] = a13;
          out[8] = a20; out[9] = a21; out[10] = a22; out[11] = a23;
          out[12] = a00 * x + a10 * y + a20 * z + a[12];
          out[13] = a01 * x + a11 * y + a21 * z + a[13];
          out[14] = a02 * x + a12 * y + a22 * z + a[14];
          out[15] = a03 * x + a13 * y + a23 * z + a[15];
        }
        return out;
      }
      function mat4RotateX(out, a, rad) {
        const s = Math.sin(rad), c = Math.cos(rad);
        const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
        const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
        if (a !== out) {
          out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; out[3] = a[3];
          out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
        }
        out[4] = a10 * c + a20 * s;
        out[5] = a11 * c + a21 * s;
        out[6] = a12 * c + a22 * s;
        out[7] = a13 * c + a23 * s;
        out[8] = a20 * c - a10 * s;
        out[9] = a21 * c - a11 * s;
        out[10] = a22 * c - a12 * s;
        out[11] = a23 * c - a13 * s;
        return out;
      }
      function mat4RotateY(out, a, rad) {
        const s = Math.sin(rad), c = Math.cos(rad);
        const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
        const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
        if (a !== out) {
          out[4] = a[4]; out[5] = a[5]; out[6] = a[6]; out[7] = a[7];
          out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
        }
        out[0] = a00 * c - a20 * s;
        out[1] = a01 * c - a21 * s;
        out[2] = a02 * c - a22 * s;
        out[3] = a03 * c - a23 * s;
        out[8] = a00 * s + a20 * c;
        out[9] = a01 * s + a21 * c;
        out[10] = a02 * s + a22 * c;
        out[11] = a03 * s + a23 * c;
        return out;
      }
      function mat4RotateZ(out, a, rad) {
        const s = Math.sin(rad), c = Math.cos(rad);
        const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
        const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
        if (a !== out) {
          out[8] = a[8]; out[9] = a[9]; out[10] = a[10]; out[11] = a[11];
          out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
        }
        out[0] = a00 * c + a10 * s;
        out[1] = a01 * c + a11 * s;
        out[2] = a02 * c + a12 * s;
        out[3] = a03 * c + a13 * s;
        out[4] = a10 * c - a00 * s;
        out[5] = a11 * c - a01 * s;
        out[6] = a12 * c - a02 * s;
        out[7] = a13 * c - a03 * s;
        return out;
      }
      function mat4Scale(out, a, v) {
        const x = v[0], y = v[1], z = v[2];
        out[0] = a[0] * x;
        out[1] = a[1] * x;
        out[2] = a[2] * x;
        out[3] = a[3] * x;
        out[4] = a[4] * y;
        out[5] = a[5] * y;
        out[6] = a[6] * y;
        out[7] = a[7] * y;
        out[8] = a[8] * z;
        out[9] = a[9] * z;
        out[10] = a[10] * z;
        out[11] = a[11] * z;
        out[12] = a[12];
        out[13] = a[13];
        out[14] = a[14];
        out[15] = a[15];
        return out;
      }

      // --- VERTEX CREATION FUNCTIONS ---
      function createCircleVertices(radius, segments = 30) {
        const vertices = [];
        for (let i = 0; i < segments; i++) {
          const angle = (i / segments) * Math.PI * 2;
          vertices.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
        }
        return new Float32Array(vertices);
      }
      function createOvalVertices(radiusX, radiusY, segments = 30) {
        const vertices = [];
        for (let i = 0; i < segments; i++) {
          const angle = (i / segments) * Math.PI * 2;
          vertices.push(Math.cos(angle) * radiusX, Math.sin(angle) * radiusY);
        }
        return new Float32Array(vertices);
      }
      function createTesseractProjectionVertices(scale = 1) {
        const vertices = [];
        const rotations = { x: Math.random() * Math.PI, y: Math.random() * Math.PI, z: Math.random() * Math.PI, w: Math.random() * Math.PI };
        TESSERACT_VERTICES_4D.forEach(v4d => {
          // 4D to 3D stereographic projection with rotation
          let [x, y, z, w] = v4d;
          // Rotate in 4D space
          const cosW = Math.cos(rotations.w), sinW = Math.sin(rotations.w);
          const newZ = z * cosW - w * sinW;
          const newW = z * sinW + w * cosW;
          z = newZ; w = newW;
          // Project to 3D
          const wDist = 2 / (2 - w);
          const x3d = x * wDist * scale;
          const y3d = y * wDist * scale;
          const z3d = z * wDist * scale;
          vertices.push(x3d, y3d, z3d);
        });
        return { vertices: new Float32Array(vertices), edges: TESSERACT_EDGES };
      }
      function createCuspVertices(size = 1) {
        const vertices = [];
        const steps = 40;
        for (let i = 0; i < steps; i++) {
          const t = (i / steps) * Math.PI * 2;
          const x = size * (2 * Math.cos(t) - Math.cos(2 * t));
          const y = size * (2 * Math.sin(t) - Math.sin(2 * t));
          vertices.push(x, y);
        }
        return new Float32Array(vertices);
      }
      function createSquareVertices(size = 1) {
        const s = size;
        return new Float32Array([-s, -s, s, -s, s, s, -s, s]);
      }
      function createTriangleVertices(size = 1) {
        const h = size * Math.sqrt(3) / 2;
        return new Float32Array([0, h, -size, -h, size, -h]);
      }
      function createPlusSignVertices(size = 1) {
        const s = size;
        const t = s * 0.3;
        return new Float32Array([
          -s, -t, -t, -t, -t, -s, t, -s, t, -t, s, -t,
          s, t, t, t, t, s, -t, s, -t, t, -s, t
        ]);
      }
      function createCrossSignVertices(size = 1) {
        const s = size;
        return new Float32Array([-s, -s, s, s, -s, s, s, -s]);
      }
      function createLineTrailVertices(length = 1) {
        const vertices = [];
        const segments = 20;
        for (let i = 0; i <= segments; i++) {
          const x = (i / segments - 0.5) * length;
          const y = Math.sin(i * 0.5) * 0.1 * length;
          vertices.push(x, y);
        }
        return new Float32Array(vertices);
      }
      function createStarBurstVertices(size = 1, numPoints = 5) {
        const vertices = [];
        const innerRadius = size * 0.4;
        for (let i = 0; i < numPoints * 2; i++) {
          const angle = (i / (numPoints * 2)) * Math.PI * 2 - Math.PI / 2;
          const radius = i % 2 === 0 ? size : innerRadius;
          vertices.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
        }
        return new Float32Array(vertices);
      }
      function createWaveVertices(
        length = 100,
        amp = 10,
        freq = 0.1,
        segments = 50
      ) {
        const vertices = [];
        for (let i = 0; i <= segments; i++) {
          const x = (i / segments - 0.5) * length;
          const y = Math.sin(i * freq * Math.PI * 2) * amp;
          vertices.push(x, y);
        }
        return new Float32Array(vertices);
      }
      function createEyeVertices(size = 1) {
        const vertices = [];
        const segments = 40;
        // Eye outline
        for (let i = 0; i < segments; i++) {
          const t = (i / segments) * Math.PI * 2;
          const x = size * Math.cos(t) * (1 + 0.2 * Math.cos(2 * t));
          const y = size * Math.sin(t) * 0.6;
          vertices.push(x, y);
        }
        // Iris circle
        for (let i = 0; i < 20; i++) {
          const t = (i / 20) * Math.PI * 2;
          vertices.push(Math.cos(t) * size * 0.3, Math.sin(t) * size * 0.3);
        }
        // Pupil
        for (let i = 0; i < 10; i++) {
          const t = (i / 10) * Math.PI * 2;
          vertices.push(Math.cos(t) * size * 0.1, Math.sin(t) * size * 0.1);
        }
        return new Float32Array(vertices);
      }
      function createBrainVertices(size = 1) {
        const vertices = [];
        const segments = 60;
        for (let i = 0; i < segments; i++) {
          const t = (i / segments) * Math.PI * 2;
          const r = size * (1 + 0.3 * Math.sin(5 * t) * Math.cos(3 * t));
          const x = r * Math.cos(t);
          const y = r * Math.sin(t) * 0.8;
          vertices.push(x, y);
        }
        // Add some internal folds
        for (let j = 0; j < 3; j++) {
          for (let i = 0; i <= 20; i++) {
            const t = (i / 20) * Math.PI;
            const offset = j * 0.3 - 0.3;
            const x = size * (Math.cos(t) * 0.5 + offset);
            const y = size * (Math.sin(t + j) * 0.3);
            vertices.push(x, y);
          }
        }
        return new Float32Array(vertices);
      }
      function createOrbitalVertices(type, size = 1) {
        const vertices = [];
        const segments = 40;
        if (type === 's' || type === 'orbitalShapeS') {
          // S orbital - sphere
          for (let i = 0; i < segments; i++) {
            const angle = (i / segments) * Math.PI * 2;
            vertices.push(Math.cos(angle) * size, Math.sin(angle) * size);
          }
        } else if (type === 'p' || type === 'orbitalShapeP') {
          // P orbital - dumbbell shape
          for (let i = 0; i < segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const r = size * Math.abs(Math.cos(t));
            vertices.push(r * Math.cos(t), r * Math.sin(t));
          }
        } else if (type === 'd' || type === 'orbitalShapeD') {
          // D orbital - cloverleaf
          for (let i = 0; i < segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const r = size * Math.abs(Math.sin(2 * t));
            vertices.push(r * Math.cos(t), r * Math.sin(t));
          }
        } else if (type === 'f' || type === 'orbitalShapeF') {
          // F orbital - complex shape
          for (let i = 0; i < segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const r = size * (0.5 + 0.5 * Math.abs(Math.sin(3 * t)));
            vertices.push(r * Math.cos(t), r * Math.sin(t));
          }
        } else if (type === 'orbitalShape64') {
          // 64-orbital special shape
          for (let i = 0; i < segments * 2; i++) {
            const t = (i / (segments * 2)) * Math.PI * 4;
            const r = size * (1 + 0.3 * Math.sin(64 * t / 16));
            vertices.push(r * Math.cos(t), r * Math.sin(t));
          }
        } else {
          // Default circular orbital
          for (let i = 0; i < segments; i++) {
            const angle = (i / segments) * Math.PI * 2;
            vertices.push(Math.cos(angle) * size, Math.sin(angle) * size);
          }
        }
        return new Float32Array(vertices);
      }

      // --- INITIALIZATION ---
      function initializeWebGL() {
        gl = webglCanvasElement.getContext('webgl', { alpha: true, antialias: true });
        if (!gl) {
          console.error('WebGL not supported');
          return false;
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.clearColor(0, 0, 0, 1);
        
        // Create all shader programs
        starShaderProgram = createStarShaders();
        tesseractShaderProgram = createTesseractShaders();
        particleShaderProgram = createParticleShaders();
        d4daFrameShaderProgram = createD4DAFrameShaders();
        spiralShaderProgram = createSpiralShaders();
        basicShapeShaderProgram = createBasicShapeShaders();
        particleColumnShaderProgram = createParticleColumnShaders();
        
        // Create buffers
        starPositionBuffer = gl.createBuffer();
        starSizeBuffer = gl.createBuffer();
        starOpacityBuffer = gl.createBuffer();
        tesseractVertexBuffer = gl.createBuffer();
        tesseractIndexBuffer = gl.createBuffer();
        particleBuffer = gl.createBuffer();
        d4daFrameVertexBuffer = gl.createBuffer();
        spiralBufferMain = gl.createBuffer();
        shapeBuffer = gl.createBuffer();
        particleColumnQuadBuffer = gl.createBuffer();
        
        // Setup particle column quad
        gl.bindBuffer(gl.ARRAY_BUFFER, particleColumnQuadBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
        
        return true;
      }
      function initializeAudio() {
        try {
          audioContext = new (window.AudioContext || window.webkitAudioContext)();
          // Pre-create oscillators for sounds
          audioSources.click = () => {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.frequency.value = 440;
            gain.gain.setValueAtTime(0.1, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.1);
            osc.start();
            osc.stop(audioContext.currentTime + 0.1);
          };
          audioSources.sequenceProgress = () => {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.frequency.value = 523.25;
            gain.gain.setValueAtTime(0.05, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.05);
            osc.start();
            osc.stop(audioContext.currentTime + 0.05);
          };
          audioSources.sequenceComplete = () => {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.frequency.setValueAtTime(523.25, audioContext.currentTime);
            osc.frequency.exponentialRampToValueAtTime(1046.5, audioContext.currentTime + 0.2);
            gain.gain.setValueAtTime(0.1, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
            osc.start();
            osc.stop(audioContext.currentTime + 0.3);
          };
          audioSources.sequenceFail = () => {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.frequency.value = 200;
            gain.gain.setValueAtTime(0.1, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);
            osc.start();
            osc.stop(audioContext.currentTime + 0.2);
          };
        } catch (e) {
          console.warn('Audio initialization failed:', e);
        }
      }
      function initializeApp() {
        if (!initializeWebGL()) return;
        initializeAudio();
        setupCanvasAndLayout();
        createTextStructureDOM();
        createBackgroundStars();
        setupInitialSequenceStates();
        
        // Update global references after initialization
        window.gl = gl;
        window.canvasWidth = canvasWidth;
        window.canvasHeight = canvasHeight;
        window.starPositions = starPositions;
        window.starBaseOpacities = starBaseOpacities;
        window.starTwinklePhases = starTwinklePhases;
        window.starTwinkleSpeeds = starTwinkleSpeeds;
        window.starPositionBuffer = starPositionBuffer;
        window.starSizeBuffer = starSizeBuffer;
        window.starOpacityBuffer = starOpacityBuffer;
        window.particles = particles;
        window.activeEffects = activeEffects;
        
        // Attach event listeners and start render loop
        console.log('Checking for attachEventListeners:', typeof window.attachEventListeners);
        if (window.attachEventListeners) {
          console.log('Calling attachEventListeners...');
          window.attachEventListeners();
        } else {
          console.error('attachEventListeners not found! d4da-effects.js may not be loaded yet');
        }
        window.pointerState = pointerState;
        window.textWordElements = textWordElements;
        window.textCharacterElements = textCharacterElements;
        window.audioContext = audioContext;
        window.audioSources = audioSources;
        window.sequenceStates = sequenceStates;
        window.starShaderProgram = starShaderProgram;
        window.tesseractShaderProgram = tesseractShaderProgram;
        window.particleShaderProgram = particleShaderProgram;
        window.d4daFrameShaderProgram = d4daFrameShaderProgram;
        window.spiralShaderProgram = spiralShaderProgram;
        window.basicShapeShaderProgram = basicShapeShaderProgram;
        window.particleColumnShaderProgram = particleColumnShaderProgram;
        window.tesseractVertexBuffer = tesseractVertexBuffer;
        window.particleBuffer = particleBuffer;
        window.d4daFrameVertexBuffer = d4daFrameVertexBuffer;
        window.spiralBufferMain = spiralBufferMain;
        window.shapeBuffer = shapeBuffer;
        window.particleColumnQuadBuffer = particleColumnQuadBuffer;
        
        // Event listeners
        window.addEventListener('resize', handleResize);
        webglCanvasElement.addEventListener('pointerdown', handlePointerDown);
        webglCanvasElement.addEventListener('pointermove', handlePointerMove);
        webglCanvasElement.addEventListener('pointerup', handlePointerUp);
        webglCanvasElement.addEventListener('pointerleave', handlePointerLeave);
        textBlockContainerElement.addEventListener('mouseover', handleCharacterHover);
        textBlockContainerElement.addEventListener('mouseout', handleCharacterOut);
        
        // Start animation loop
        requestAnimationFrame(gameLoop);
      }
      function setupInitialSequenceStates() {
        Object.keys(SEQUENCE_DEFINITIONS).forEach(seqName => {
          sequenceStates[seqName] = {
            progress: [],
            lastInteractionTime: 0,
            completed: false
          };
        });
      }
      function setupCanvasAndLayout() {
        devicePixelRatio = window.devicePixelRatio || 1;
        canvasWidth = window.innerWidth;
        canvasHeight = window.innerHeight;
        webglCanvasElement.width = canvasWidth * devicePixelRatio;
        webglCanvasElement.height = canvasHeight * devicePixelRatio;
        webglCanvasElement.style.width = canvasWidth + 'px';
        webglCanvasElement.style.height = canvasHeight + 'px';
        gl.viewport(0, 0, webglCanvasElement.width, webglCanvasElement.height);
        
        // Setup projection matrices
        mat4Perspective(perspectiveMatrix, Math.PI / 4, canvasWidth / canvasHeight, 0.1, 1000);
        mat4Orthographic(orthoMatrix, 0, canvasWidth, canvasHeight, 0, -1, 1);
        
        // Calculate font sizes
        currentFontSize = FONT_SIZE_BASE * Math.min(canvasWidth / 1920, canvasHeight / 1080) * 1.5;
        currentLineHeight = currentFontSize * LINE_HEIGHT_MULTIPLIER;
      }
      function createTextStructureDOM() {
        textBlockContainerElement.innerHTML = '';
        textWordElements = [];
        textCharacterElements = [];
        
        let globalWordIndex = 0;
        TEXT_CONTENT.forEach((line, lineIndex) => {
          const lineDiv = document.createElement('div');
          lineDiv.className = 'text-line';
          lineDiv.style.fontSize = currentFontSize + 'px';
          lineDiv.style.lineHeight = currentLineHeight + 'px';
          
          const words = line.split(' ');
          words.forEach((word, wordIndex) => {
            const wordSpan = document.createElement('span');
            wordSpan.className = 'text-word';
            wordSpan.dataset.globalIndex = globalWordIndex;
            wordSpan.globalIndex = globalWordIndex;

            const wordData = WORD_DATA_MAP[globalWordIndex];
            if (wordData) {
              if (wordData.isSpdf) {
                wordSpan.dataset.spdf = wordData.spdf;
                wordSpan.dataset.color = wordData.color;
                wordSpan.dataset.frequency = wordData.frequency;
              }
              if (wordData.isUnblurTrigger) {
                wordSpan.dataset.unblurTrigger = 'true';
              }
              if (wordData.isSequenceTrigger) {
                wordSpan.dataset.sequenceTrigger = 'true';
              }
            }

            const effectMeta = WORD_EFFECT_INDEX_METADATA[globalWordIndex];
            wordSpan.classList.add('word-effect');
            wordSpan.dataset.word = `word-${globalWordIndex}`;
            if (effectMeta?.effect) {
              wordSpan.dataset.effect = effectMeta.effect;
            } else {
              wordSpan.dataset.effect = 'pulse';
            }
            if (effectMeta?.effectTrigger) {
              wordSpan.dataset.effectTrigger = effectMeta.effectTrigger;
            }
            if (effectMeta?.longHint) {
              wordSpan.dataset.longHint = effectMeta.longHint;
            }
            if (effectMeta?.sequence) {
              wordSpan.dataset.sequence = effectMeta.sequence;
              wordSpan.dataset.sequenceStep = effectMeta.sequenceStep;
              if (effectMeta.sequenceHint) {
                wordSpan.dataset.sequenceHint = effectMeta.sequenceHint;
              }
              if (effectMeta.sequenceTitle) {
                wordSpan.dataset.sequenceTitle = effectMeta.sequenceTitle;
              }
              if (effectMeta.sequenceFinal) {
                wordSpan.dataset.sequenceFinal = effectMeta.sequenceFinal;
              }
              if (effectMeta.sequenceGlyphTitle) {
                wordSpan.dataset.sequenceGlyphTitle = effectMeta.sequenceGlyphTitle;
              }
              if (effectMeta.sequenceGlyphBody) {
                wordSpan.dataset.sequenceGlyphBody = effectMeta.sequenceGlyphBody;
              }
              if (effectMeta.sequenceEffectTrigger) {
                wordSpan.dataset.sequenceEffectTrigger = effectMeta.sequenceEffectTrigger;
              }
            }
            if (effectMeta?.pattern) {
              wordSpan.dataset.pattern = effectMeta.pattern;
              wordSpan.dataset.patternStep = effectMeta.patternStep;
              if (effectMeta.patternHint) {
                wordSpan.dataset.patternHint = effectMeta.patternHint;
              }
              if (effectMeta.patternTitle) {
                wordSpan.dataset.patternTitle = effectMeta.patternTitle;
              }
              if (effectMeta.patternMessage) {
                wordSpan.dataset.patternMessage = effectMeta.patternMessage;
              }
              if (effectMeta.patternEffectTrigger) {
                wordSpan.dataset.patternEffectTrigger = effectMeta.patternEffectTrigger;
              }
            }

            // Create character spans
            word.split('').forEach((char, charIndex) => {
              const charSpan = document.createElement('span');
              charSpan.className = 'text-character';
              charSpan.textContent = char;
              charSpan.dataset.wordIndex = globalWordIndex;
              charSpan.dataset.charIndex = charIndex;
              wordSpan.appendChild(charSpan);
              textCharacterElements.push(charSpan);
            });
            
            if (wordIndex < words.length - 1) {
              wordSpan.innerHTML += ' ';
            }
            
            lineDiv.appendChild(wordSpan);
            textWordElements.push(wordSpan);
            globalWordIndex++;
          });
          textBlockContainerElement.appendChild(lineDiv);
        });
        
        const maxWidth = (canvasWidth * TEXT_BLOCK_MAX_WIDTH_VW) / 100;
        textBlockContainerElement.style.maxWidth = maxWidth + 'px';
        textBlockContainerElement.style.setProperty('--word-blur', WORD_BLUR_DEFAULT + 'px');

        if (!wordFx) {
          wordFx = new WordEffectEngine({
            panelId: 'word-state-panel',
            toastId: 'puzzle-toast',
            consoleId: 'puzzle-console',
            closeButtonId: 'close-puzzle-console',
            skipIntro: wordFxHasShownIntro,
          });
          wordFx.init();
          wordFxHasShownIntro = true;
          window.wordFx = wordFx;
        } else {
          wordFx.refresh();
          window.wordFx = wordFx;
        }
      }
      function createBackgroundStars() {
        starPositions = new Float32Array(STAR_COUNT * 3);
        const starSizes = new Float32Array(STAR_COUNT);
        starBaseOpacities = new Float32Array(STAR_COUNT);
        starTwinklePhases = new Float32Array(STAR_COUNT);
        starTwinkleSpeeds = new Float32Array(STAR_COUNT);
        
        for (let i = 0; i < STAR_COUNT; i++) {
          const i3 = i * 3;
          // Random position in 3D space
          starPositions[i3] = (Math.random() - 0.5) * canvasWidth * 2;
          starPositions[i3 + 1] = (Math.random() - 0.5) * canvasHeight * 2;
          starPositions[i3 + 2] = STAR_FAR_DEPTH + Math.random() * (STAR_NEAR_DEPTH - STAR_FAR_DEPTH);
          
          starSizes[i] = randRange(STAR_SIZE_MIN, STAR_SIZE_MAX);
          starBaseOpacities[i] = randRange(STAR_OPACITY_MIN, STAR_OPACITY_MAX);
          starTwinklePhases[i] = Math.random() * Math.PI * 2;
          starTwinkleSpeeds[i] = randRange(STAR_TWINKLE_SPEED_MIN, STAR_TWINKLE_SPEED_MAX);
        }
        
        // Upload star data to GPU
        gl.bindBuffer(gl.ARRAY_BUFFER, starPositionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, starPositions, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, starSizeBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, starSizes, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, starOpacityBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, starBaseOpacities, gl.DYNAMIC_DRAW);
      }

      // Make vertex creation functions globally accessible
      window.createCircleVertices = createCircleVertices;
      window.createOvalVertices = createOvalVertices;
      window.createTesseractProjectionVertices = createTesseractProjectionVertices;
      window.createCuspVertices = createCuspVertices;
      window.createSquareVertices = createSquareVertices;
      window.createTriangleVertices = createTriangleVertices;
      window.createPlusSignVertices = createPlusSignVertices;
      window.createCrossSignVertices = createCrossSignVertices;
      window.createLineTrailVertices = createLineTrailVertices;
      window.createStarBurstVertices = createStarBurstVertices;
      window.createWaveVertices = createWaveVertices;
      window.createEyeVertices = createEyeVertices;
      window.createBrainVertices = createBrainVertices;
      window.createOrbitalVertices = createOrbitalVertices;
      
      // Make matrix math functions globally accessible
      window.mat4Perspective = mat4Perspective;
      window.mat4Orthographic = mat4Orthographic;
      window.mat4Identity = mat4Identity;
      window.mat4Translate = mat4Translate;
      window.mat4RotateX = mat4RotateX;
      window.mat4RotateY = mat4RotateY;
      window.mat4RotateZ = mat4RotateZ;
      window.mat4Scale = mat4Scale;
      
      // Expose remaining functions from index.html
      window.setupCanvasAndLayout = setupCanvasAndLayout;
      window.createTextStructureDOM = createTextStructureDOM;
      window.setupInitialSequenceStates = setupInitialSequenceStates;
      window.initializeApp = initializeApp;
      window.initializeWebGL = initializeWebGL;
      window.initializeAudio = initializeAudio;
      window.createBackgroundStars = createBackgroundStars;
      
      // d4da-effects.js is loaded via HTML <script defer>
      // Wait for it to be ready, then initialize
      function waitForEffectsAndInit() {
        if (typeof window.attachEventListeners === 'function') {
          console.log('d4da-effects.js ready, starting app...');
          window.gl = gl;
          window.canvasWidth = canvasWidth;
          window.canvasHeight = canvasHeight;
          window.lastTimestamp = lastTimestamp;
          initializeApp();
        } else {
          // Effects not loaded yet, wait a bit
          setTimeout(waitForEffectsAndInit, 50);
        }
      }

      // Start waiting for effects file
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', waitForEffectsAndInit);
      } else {
        waitForEffectsAndInit();
      }

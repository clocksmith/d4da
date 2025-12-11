// --- SOUND ---
function playClickSound(wordIndex) {
  if (window.audioContext && window.audioSources.click) {
    const wordData = window.WORD_DATA_MAP[wordIndex];
    if (wordData && wordData.frequency) {
      const osc = window.audioContext.createOscillator();
      const gain = window.audioContext.createGain();
      osc.connect(gain);
      gain.connect(window.audioContext.destination);
      osc.frequency.value = wordData.frequency;
      gain.gain.setValueAtTime(0.1, window.audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, window.audioContext.currentTime + 0.15);
      osc.start();
      osc.stop(window.audioContext.currentTime + 0.15);
    } else {
      window.audioSources.click();
    }
  }
}

function playSequenceSound(soundType, sequenceName, step = 0) {
  if (!window.audioContext) return;
  if (soundType === 'progress') {
    window.audioSources.sequenceProgress();
  } else if (soundType === 'complete') {
    window.audioSources.sequenceComplete();
  } else if (soundType === 'fail') {
    window.audioSources.sequenceFail();
  }
}

// --- EVENT HANDLERS ---
function handleResize() {
  window.setupCanvasAndLayout();
  window.createTextStructureDOM();
}

function getWordAndCharFromEvent(event) {
  const target = event.target;
  if (!target.classList.contains('text-character')) return null;
  const wordIndex = parseInt(target.dataset.wordIndex);
  const charIndex = parseInt(target.dataset.charIndex);
  const word = window.textWordElements.find(w => w.globalIndex === wordIndex);
  return { word, char: target, wordIndex, charIndex };
}

function handleCharacterHover(event) {
  const data = getWordAndCharFromEvent(event);
  if (!data) return;
  
  applyCharacterHighlight(data.char);
  
  if (data.word.dataset.spdf && !window.spdfHoveredWord) {
    window.spdfHoveredWord = data.word;
    data.word.classList.add('highlight');
  }
}

function handleCharacterOut(event) {
  const data = getWordAndCharFromEvent(event);
  if (!data) return;
  
  removeCharacterHighlight(data.char);
  
  if (window.spdfHoveredWord === data.word) {
    window.spdfHoveredWord = null;
    data.word.classList.remove('highlight');
  }
}

function applyCharacterHighlight(char) {
  if (window.currentCharacterHighlight) {
    window.currentCharacterHighlight.classList.remove('highlight');
  }
  char.classList.add('highlight');
  window.currentCharacterHighlight = char;
}

function removeCharacterHighlight(char) {
  char.classList.remove('highlight');
  if (window.currentCharacterHighlight === char) {
    window.currentCharacterHighlight = null;
  }
}

function updatePointerPosition(event) {
  const rect = window.webglCanvasElement.getBoundingClientRect();
  window.pointerState.x = event.clientX - rect.left;
  window.pointerState.y = event.clientY - rect.top;
}

function handlePointerDown(event) {
  console.log('Pointer down event triggered');
  updatePointerPosition(event);
  window.pointerState.id = event.pointerId;
  window.pointerState.down = true;
  window.pointerState.startX = window.pointerState.x;
  window.pointerState.startY = window.pointerState.y;
  window.pointerState.startTime = Date.now();
  
  // Check for word click
  const element = document.elementFromPoint(event.clientX, event.clientY);
  console.log('Element clicked:', element, element?.className);
  if (element && element.classList.contains('text-character')) {
    const wordIndex = parseInt(element.dataset.wordIndex);
    console.log('Word clicked, index:', wordIndex);
    const word = window.textWordElements.find(w => w.globalIndex === wordIndex);
    if (word) {
      console.log('Word found, triggering effects');
      playClickSound(wordIndex);
      triggerWordTapEffect(word);
      checkAndAdvanceSequences(wordIndex);
      trackWordClick(wordIndex); // Track for all-words effect
      if (window.wordFx && typeof window.wordFx.recordWordClick === 'function') {
        window.wordFx.recordWordClick(wordIndex);
      }
      
      if (word.dataset.unblurTrigger) {
        triggerTextBlockUnblur();
      }
    }
  }
}

function handlePointerMove(event) {
  if (window.pointerState.down && window.pointerState.id === event.pointerId) {
    updatePointerPosition(event);
    
    // Create particle trail
    const speed = Math.sqrt(
      Math.pow(window.pointerState.x - window.pointerState.startX, 2) +
      Math.pow(window.pointerState.y - window.pointerState.startY, 2)
    );
    if (speed > 5) {
      for (let i = 0; i < 2; i++) {
        window.particles.push({
          x: window.pointerState.x + window.randRange(-10, 10),
          y: window.pointerState.y + window.randRange(-10, 10),
          vx: window.randRange(-50, 50),
          vy: window.randRange(-50, 50),
          life: 1.0,
          maxLife: 1.0,
          size: window.randRange(2, 6),
          color: [Math.random(), Math.random(), Math.random(), 0.8],
          type: 'trail'
        });
      }
    }
  }
}

function handlePointerUp(event) {
  if (window.pointerState.id === event.pointerId) {
    window.pointerState.down = false;
    window.pointerState.id = null;
  }
}

function handlePointerLeave(event) {
  if (window.pointerState.id === event.pointerId) {
    window.pointerState.down = false;
    window.pointerState.id = null;
  }
}

// --- SEQUENCE LOGIC ---
const TOTAL_WORD_COUNT = 34; // Words indexed 0-33

function trackWordClick(wordIndex) {
  // Add to clicked words set
  window.clickedWords.add(wordIndex);
  console.log('Clicked words so far:', Array.from(window.clickedWords).sort(), `(${window.clickedWords.size}/${TOTAL_WORD_COUNT})`);

  // Check if ALL words have been clicked - trigger 4-second reveal
  if (window.clickedWords.size === TOTAL_WORD_COUNT && !window.allWordsRevealTriggered) {
    window.allWordsRevealTriggered = true;
    triggerAllWordsReveal();
  }

  // Check unordered combinations
  Object.entries(window.UNORDERED_COMBINATIONS).forEach(([name, combo]) => {
    if (!window.unorderedStates[name]) {
      window.unorderedStates[name] = {
        clicked: new Set(),
        completed: false
      };
    }
    
    const state = window.unorderedStates[name];
    if (state.completed) return;
    
    if (combo.pattern.includes(wordIndex)) {
      state.clicked.add(wordIndex);
      const progress = state.clicked.size / combo.pattern.length;
      
      console.log(`${name} progress: ${Math.round(progress * 100)}%`);
      
      // Check for progress effects
      if (combo.allowPartialProgress && combo.progressEffects) {
        combo.progressEffects.forEach(pe => {
          if (progress >= pe.threshold && !state[`triggered_${pe.threshold}`]) {
            state[`triggered_${pe.threshold}`] = true;
            triggerEffectByName(pe.effect, name);
          }
        });
      }
      
      // Check for completion
      if (state.clicked.size === combo.pattern.length) {
        state.completed = true;
        console.log(`${name} combination COMPLETE!`);
        playSequenceSound('complete', name);
        triggerEffectByName(combo.completionEffect, name);
        const achievement = window.LEGACY_COMBO_ACHIEVEMENTS?.[name];
        if (achievement && window.wordFx && typeof window.wordFx.unlockAchievement === 'function') {
          window.wordFx.unlockAchievement(`legacy-combo-${name}`, {
            title: achievement.title,
            message: achievement.message,
            kind: 'combos',
            score: achievement.score ?? 90,
            effectTrigger: achievement.effectTrigger || `legacy-combo-${name}`,
          });
        }
      }
    }
  });
}

function checkAndAdvanceSequences(clickedIndex) {
  const now = Date.now();
  let anyProgress = false;
  
  Object.entries(window.SEQUENCE_DEFINITIONS).forEach(([seqName, seqDef]) => {
    const state = window.sequenceStates[seqName];
    if (state.completed) return;
    
    const wordData = window.WORD_DATA_MAP[clickedIndex];
    if (!wordData || !wordData.isSequenceTrigger) return;
    
    const sequences = Array.isArray(wordData.sequence) ? wordData.sequence : [wordData.sequence];
    if (!sequences.includes(seqName)) return;
    
    // Check if this click is within time window
    if (state.progress.length > 0 && now - state.lastInteractionTime > window.EFFECT_TRIGGER_WINDOW_MS) {
      state.progress = [];
    }
    
    const expectedIndex = seqDef.pattern[state.progress.length];
    
    if (clickedIndex === expectedIndex || seqDef.allowOutOfOrder) {
      if (!state.progress.includes(clickedIndex)) {
        state.progress.push(clickedIndex);
        state.lastInteractionTime = now;
        anyProgress = true;
        
        playSequenceSound('progress', seqName, state.progress.length);
        
        // Check completion
        if (seqDef.allowOutOfOrder) {
          const hasAll = seqDef.pattern.every(idx => state.progress.includes(idx));
          if (hasAll) {
            state.completed = true;
            playSequenceSound('complete', seqName);
            triggerEffectByName(seqDef.completionEffect, seqName);
            notifyLegacySequenceComplete(seqName);
          }
        } else if (state.progress.length === seqDef.pattern.length) {
          state.completed = true;
          playSequenceSound('complete', seqName);
          triggerEffectByName(seqDef.completionEffect, seqName);
          notifyLegacySequenceComplete(seqName);
        }
      }
    } else {
      // Wrong sequence
      if (state.progress.length > 0) {
        state.progress = [];
        playSequenceSound('fail', seqName);
      }
    }
  });
  
  return anyProgress;
}

function notifyLegacySequenceComplete(seqName) {
  const map = window.LEGACY_SEQUENCE_ACHIEVEMENTS;
  if (!map) return;
  const achievement = map[seqName];
  if (!achievement) return;
  if (window.wordFx && typeof window.wordFx.unlockAchievement === 'function') {
    window.wordFx.unlockAchievement(`legacy-sequence-${seqName}`, {
      title: achievement.title,
      message: achievement.message,
      kind: 'sequences',
      score: achievement.score ?? 100,
      effectTrigger: achievement.effectTrigger || `legacy-sequence-${seqName}`,
    });
  }
}

function resetAllSequences() {
  Object.keys(window.sequenceStates).forEach(seqName => {
    window.sequenceStates[seqName] = {
      progress: [],
      lastInteractionTime: 0,
      completed: false
    };
  });
}

// --- EFFECT TRIGGERS ---
function triggerEffectByName(name, sequenceOrigin = null) {
  switch (name) {
    case 'd4da':
      triggerD4DAEffect({ sequenceOrigin });
      break;
    case 'spdfCompletion':
      triggerSPDFCompletionEffect({ sequenceOrigin });
      break;
    case 'spiralMain':
      triggerSpiralCompletionEffect({ sequenceOrigin });
      break;
    case 'brainMain':
      triggerBrainCompletionEffect({ sequenceOrigin });
      break;
    case 'travel_dimension':
      triggerTesseractEffect({ duration: 3000, scale: 100 });
      break;
    case 'quantum_vanish':
      triggerParticleColumnEffect({ duration: 4000, warpFactor: 2.0 });
      break;
    case 'orbital_resonate':
      for (let i = 0; i < 50; i++) {
        window.particles.push({
          x: window.canvasWidth / 2 + window.randRange(-100, 100),
          y: window.canvasHeight / 2 + window.randRange(-100, 100),
          vx: window.randRange(-200, 200),
          vy: window.randRange(-200, 200),
          life: 2.0,
          maxLife: 2.0,
          size: window.randRange(3, 8),
          color: [0, 1, 1, 0.8],
          type: 'orbital'
        });
      }
      break;
    case 'substance_conspire':
      // Eye effect for conspiracy/watching theme
      triggerEyeMainEffect();
      // Add swirling window.particles around the eye
      for (let i = 0; i < 30; i++) {
        const angle = (i / 30) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(angle) * 150,
          y: window.canvasHeight / 2 + Math.sin(angle) * 150,
          vx: Math.cos(angle + Math.PI/2) * 100,
          vy: Math.sin(angle + Math.PI/2) * 100,
          life: 3.0,
          maxLife: 3.0,
          size: window.randRange(2, 4),
          color: [0.8, 0.2, 0.8, 0.6],
          type: 'conspire'
        });
      }
      break;
    case 'diffuse_thoughts':
      // Brain effect with diffusion window.particles
      triggerBrainCompletionEffect({ pulseSpeed: 3.0 });
      // Add diffusing thought window.particles
      for (let i = 0; i < 40; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = window.randRange(50, 150);
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: window.randRange(2, 4),
          maxLife: 4.0,
          size: window.randRange(1, 3),
          color: [0.7, 0.9, 1.0, 0.5],
          type: 'thought'
        });
      }
      break;
    case 'lucid_concept':
      // D4DA frames with dreamy enhancement
      triggerD4DAEffect({ duration: 6000 });
      // Add dreamy floating window.particles
      for (let i = 0; i < 25; i++) {
        window.particles.push({
          x: window.randRange(0, window.canvasWidth),
          y: window.randRange(0, window.canvasHeight),
          vx: window.randRange(-20, 20),
          vy: window.randRange(-30, -10),
          life: window.randRange(3, 6),
          maxLife: 6.0,
          size: window.randRange(4, 8),
          color: [0.9, 0.8, 1.0, 0.3],
          type: 'dream'
        });
      }
      break;
    case 'without_reason':
      // Multiple chaotic spirals
      for (let i = 0; i < 3; i++) {
        triggerSpiralCompletionEffect({
          centerX: window.randRange(window.canvasWidth * 0.2, window.canvasWidth * 0.8),
          centerY: window.randRange(window.canvasHeight * 0.2, window.canvasHeight * 0.8),
          radius: window.randRange(100, 300),
          speed: window.randRange(3, 8),
          color: [Math.random(), Math.random(), Math.random(), 0.8]
        });
      }
      break;
    case 'sharp_cusp':
      // Mathematical cusp curve effect
      triggerCuspMainEffect();
      // Add sharp window.particles emanating from center
      for (let i = 0; i < 20; i++) {
        const angle = (i / 20) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * 300,
          vy: Math.sin(angle) * 300,
          life: 1.0,
          maxLife: 1.0,
          size: 2,
          color: [1, 0.5, 0.7, 0.9],
          type: 'sharp'
        });
      }
      break;
    case 'travel_through_another':
      // Particle column with tunnel/warp effect
      triggerParticleColumnEffect({ 
        duration: 6000, 
        warpFactor: 8.0, 
        focusPoint: [0.5, 0.5] 
      });
      // Add tunnel ring window.particles
      for (let ring = 0; ring < 5; ring++) {
        for (let i = 0; i < 12; i++) {
          const angle = (i / 12) * Math.PI * 2;
          const radius = 50 + ring * 40;
          window.particles.push({
            x: window.canvasWidth / 2 + Math.cos(angle) * radius,
            y: window.canvasHeight / 2 + Math.sin(angle) * radius,
            vx: 0,
            vy: 0,
            life: 2.0 + ring * 0.5,
            maxLife: 4.0,
            size: 3,
            color: [0.5, 0.8, 1.0, 0.7 - ring * 0.1],
            type: 'tunnel'
          });
        }
      }
      break;
    case 'shimmer':
      // Shimmer effect for 25% progress
      for (let i = 0; i < 15; i++) {
        window.particles.push({
          x: Math.random() * window.canvasWidth,
          y: Math.random() * window.canvasHeight,
          vx: 0,
          vy: window.randRange(-20, -5),
          life: window.randRange(1, 3),
          maxLife: 3,
          size: window.randRange(1, 3),
          color: [0.9, 0.9, 1, 0.3],
          type: 'shimmer'
        });
      }
      break;
    case 'glow':
      // Glow effect for 50% progress
      window.activeEffects.movingShapes.push({
        type: 'glowAura',
        x: window.canvasWidth / 2,
        y: window.canvasHeight / 2,
        vx: 0,
        vy: 0,
        rotation: 0,
        rotationSpeed: 0.1,
        scale: window.canvasWidth * 0.8,
        opacity: 0.3,
        life: 2,
        color: [0.8, 0.9, 1, 0.3]
      });
      break;
    case 'pulseIntensify':
      // Intense pulse for 75% progress
      for (let ring = 0; ring < 3; ring++) {
        setTimeout(() => {
          for (let i = 0; i < 20; i++) {
            const angle = (i / 20) * Math.PI * 2;
            const speed = 200 + ring * 50;
            window.particles.push({
              x: window.canvasWidth / 2,
              y: window.canvasHeight / 2,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              life: 2,
              maxLife: 2,
              size: window.randRange(3, 6),
              color: [0.7, 0.8, 1, 0.6],
              type: 'pulse'
            });
          }
        }, ring * 200);
      }
      break;
    case 'ultimateMagic':
      // Ultimate magical effect when all words are clicked
      console.log('ULTIMATE MAGIC TRIGGERED!!!');
      
      // Create massive tesseract
      triggerTesseractEffect({
        duration: 10000,
        scale: 200,
        rotationSpeed: { x: 1, y: 1.5, z: 1, w: 0.5 },
        pulseSpeed: 3,
        pulseMagnitude: 0.5,
        color: [1, 0.8, 1, 1],
        position: [window.canvasWidth / 2, window.canvasHeight / 2, -300]
      });
      
      // Create multiple spirals
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        triggerSpiralCompletionEffect({
          centerX: window.canvasWidth / 2 + Math.cos(angle) * 200,
          centerY: window.canvasHeight / 2 + Math.sin(angle) * 200,
          radius: 150,
          speed: window.randRange(2, 6),
          color: [Math.random(), Math.random(), Math.random(), 0.8]
        });
      }
      
      // Create explosion of particles
      for (let i = 0; i < 200; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = window.randRange(100, 500);
        const hue = i / 200;
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: window.randRange(3, 6),
          maxLife: 6,
          size: window.randRange(2, 8),
          color: [hue, 1 - hue * 0.5, 1 - hue, 0.8],
          type: 'ultimate'
        });
      }
      
      // Trigger all completion effects in sequence
      const effects = ['d4da', 'brainMain', 'eyeMain', 'cuspMain', 'spdfCompletion'];
      effects.forEach((effect, i) => {
        setTimeout(() => triggerEffectByName(effect), i * 500);
      });
      
      // Create particle column warp
      triggerParticleColumnEffect({
        duration: 10000,
        warpFactor: 10,
        focusPoint: [0.5, 0.5]
      });
      
      // Unblur all text permanently
      triggerTextBlockUnblur();
      break;
    case 'orbitalGlow':
    case 'quantumPulse':
    case 'electronCloud':
      // SPDF progress effects
      const spdfColors = {
        orbitalGlow: [1, 0, 0.5, 0.5],
        quantumPulse: [0, 1, 0.5, 0.5],
        electronCloud: [0.5, 0, 1, 0.5]
      };
      for (let i = 0; i < 30; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = window.randRange(100, 300);
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(angle) * radius,
          y: window.canvasHeight / 2 + Math.sin(angle) * radius,
          vx: window.randRange(-50, 50),
          vy: window.randRange(-50, 50),
          life: 2,
          maxLife: 2,
          size: window.randRange(1, 4),
          color: spdfColors[name] || [1, 1, 1, 0.5],
          type: 'orbital'
        });
      }
      break;
    case 'repetitive_dreaming':
      // Brain effect with echo/repetition
      triggerBrainCompletionEffect({ scale: 120 });
      // Create echoing brain shapes at different scales
      setTimeout(() => {
        window.activeEffects.movingShapes.push({
          type: 'brainShape',
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: 0,
          vy: 0,
          rotation: 0,
          rotationSpeed: 0.5,
          scale: 100,
          opacity: 0.6,
          life: 3,
          color: [1, 0.7, 0.9, 0.6]
        });
      }, 500);
      setTimeout(() => {
        window.activeEffects.movingShapes.push({
          type: 'brainShape',
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: 0,
          vy: 0,
          rotation: 0,
          rotationSpeed: -0.3,
          scale: 80,
          opacity: 0.4,
          life: 2.5,
          color: [1, 0.7, 0.9, 0.4]
        });
      }, 1000);
      break;

    // === NEW SEQUENCE EFFECTS ===
    case 'gentle_resonance':
      // Soft harmonic wave particles
      for (let wave = 0; wave < 3; wave++) {
        setTimeout(() => {
          for (let i = 0; i < 25; i++) {
            const angle = (i / 25) * Math.PI * 2;
            window.particles.push({
              x: window.canvasWidth / 2,
              y: window.canvasHeight / 2,
              vx: Math.cos(angle) * (80 + wave * 30),
              vy: Math.sin(angle) * (80 + wave * 30),
              life: 3.0,
              maxLife: 3.0,
              size: window.randRange(2, 5),
              color: [0.6, 0.9, 0.8, 0.6 - wave * 0.15],
              type: 'resonance'
            });
          }
        }, wave * 400);
      }
      break;

    case 'nearing_cusp':
      // Approaching singularity effect - particles converge then explode
      triggerCuspMainEffect();
      for (let i = 0; i < 40; i++) {
        const startAngle = Math.random() * Math.PI * 2;
        const startRadius = window.randRange(200, 400);
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(startAngle) * startRadius,
          y: window.canvasHeight / 2 + Math.sin(startAngle) * startRadius,
          vx: -Math.cos(startAngle) * 150,
          vy: -Math.sin(startAngle) * 150,
          life: 2.5,
          maxLife: 2.5,
          size: window.randRange(2, 6),
          color: [1, 0.4, 0.6, 0.8],
          type: 'converge'
        });
      }
      break;

    case 'fundamental_reason':
      // Deep golden glow with geometric patterns
      triggerD4DAEffect({ duration: 4000 });
      for (let i = 0; i < 35; i++) {
        window.particles.push({
          x: window.randRange(0, window.canvasWidth),
          y: window.randRange(0, window.canvasHeight),
          vx: window.randRange(-30, 30),
          vy: window.randRange(-50, -20),
          life: window.randRange(2, 5),
          maxLife: 5,
          size: window.randRange(3, 7),
          color: [1, 0.85, 0.4, 0.5],
          type: 'fundamental'
        });
      }
      break;

    // === NEW COMBINATION EFFECTS ===
    case 'cosmic_journey':
      // Starfield warp effect
      triggerTesseractEffect({ duration: 5000, scale: 150 });
      triggerParticleColumnEffect({ duration: 5000, warpFactor: 5.0 });
      for (let i = 0; i < 80; i++) {
        const angle = Math.random() * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * window.randRange(200, 500),
          vy: Math.sin(angle) * window.randRange(200, 500),
          life: window.randRange(2, 4),
          maxLife: 4,
          size: window.randRange(1, 4),
          color: [0.8, 0.9, 1, 0.7],
          type: 'cosmic'
        });
      }
      break;

    case 'dream_state':
      // Floating dreamy bubbles with brain pulse
      triggerBrainCompletionEffect({ scale: 100 });
      for (let i = 0; i < 50; i++) {
        window.particles.push({
          x: window.randRange(0, window.canvasWidth),
          y: window.randRange(window.canvasHeight * 0.5, window.canvasHeight),
          vx: window.randRange(-15, 15),
          vy: window.randRange(-40, -15),
          life: window.randRange(3, 7),
          maxLife: 7,
          size: window.randRange(4, 12),
          color: [0.7, 0.5, 0.9, 0.3],
          type: 'dreamBubble'
        });
      }
      break;

    case 'quantum_realm':
      // Flickering quantum uncertainty particles
      for (let burst = 0; burst < 4; burst++) {
        setTimeout(() => {
          for (let i = 0; i < 30; i++) {
            window.particles.push({
              x: window.canvasWidth / 2 + window.randRange(-150, 150),
              y: window.canvasHeight / 2 + window.randRange(-150, 150),
              vx: window.randRange(-100, 100),
              vy: window.randRange(-100, 100),
              life: window.randRange(0.5, 1.5),
              maxLife: 1.5,
              size: window.randRange(1, 3),
              color: [0.3, 0.8, 1, 0.9],
              type: 'quantum'
            });
          }
        }, burst * 300);
      }
      break;

    case 'thought_stream':
      // Neural pathway visualization
      triggerBrainCompletionEffect({ scale: 80 });
      for (let stream = 0; stream < 5; stream++) {
        const startX = window.randRange(window.canvasWidth * 0.2, window.canvasWidth * 0.8);
        const startY = window.randRange(window.canvasHeight * 0.2, window.canvasHeight * 0.8);
        for (let i = 0; i < 15; i++) {
          setTimeout(() => {
            window.particles.push({
              x: startX + window.randRange(-20, 20),
              y: startY + window.randRange(-20, 20),
              vx: window.randRange(-80, 80),
              vy: window.randRange(-80, 80),
              life: 2,
              maxLife: 2,
              size: window.randRange(2, 4),
              color: [0.9, 0.7, 1, 0.6],
              type: 'neural'
            });
          }, i * 50);
        }
      }
      break;

    case 'shadow_play':
      // Dark mysterious swirling effect
      triggerEyeMainEffect();
      for (let i = 0; i < 40; i++) {
        const angle = (i / 40) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(angle) * 100,
          y: window.canvasHeight / 2 + Math.sin(angle) * 100,
          vx: Math.cos(angle + Math.PI/2) * 80,
          vy: Math.sin(angle + Math.PI/2) * 80,
          life: 4,
          maxLife: 4,
          size: window.randRange(3, 8),
          color: [0.2, 0.1, 0.3, 0.7],
          type: 'shadow'
        });
      }
      break;

    case 'orbital_dance':
      // Multiple orbital rings spinning
      for (let ring = 0; ring < 4; ring++) {
        const radius = 80 + ring * 50;
        const particleCount = 12 + ring * 4;
        for (let i = 0; i < particleCount; i++) {
          const angle = (i / particleCount) * Math.PI * 2;
          window.particles.push({
            x: window.canvasWidth / 2 + Math.cos(angle) * radius,
            y: window.canvasHeight / 2 + Math.sin(angle) * radius,
            vx: Math.cos(angle + Math.PI/2) * (60 + ring * 20),
            vy: Math.sin(angle + Math.PI/2) * (60 + ring * 20),
            life: 3.5,
            maxLife: 3.5,
            size: window.randRange(2, 5),
            color: [0, 0.8 + ring * 0.05, 1, 0.6],
            type: 'orbitalDance'
          });
        }
      }
      break;

    case 'existence_paradox':
      // Flickering in-and-out particles
      for (let wave = 0; wave < 6; wave++) {
        setTimeout(() => {
          for (let i = 0; i < 20; i++) {
            window.particles.push({
              x: window.randRange(0, window.canvasWidth),
              y: window.randRange(0, window.canvasHeight),
              vx: 0,
              vy: 0,
              life: 0.8,
              maxLife: 0.8,
              size: window.randRange(5, 15),
              color: [1, 1, 1, wave % 2 === 0 ? 0.8 : 0.2],
              type: 'paradox'
            });
          }
        }, wave * 250);
      }
      break;

    case 'mind_maze':
      // Labyrinthine neural network
      triggerBrainCompletionEffect({ scale: 130 });
      for (let path = 0; path < 8; path++) {
        const startAngle = (path / 8) * Math.PI * 2;
        for (let step = 0; step < 10; step++) {
          setTimeout(() => {
            const radius = 50 + step * 25;
            window.particles.push({
              x: window.canvasWidth / 2 + Math.cos(startAngle + step * 0.3) * radius,
              y: window.canvasHeight / 2 + Math.sin(startAngle + step * 0.3) * radius,
              vx: window.randRange(-20, 20),
              vy: window.randRange(-20, 20),
              life: 3,
              maxLife: 3,
              size: window.randRange(2, 4),
              color: [0.8, 0.6, 1, 0.5],
              type: 'maze'
            });
          }, step * 80);
        }
      }
      break;

    case 'cusp_edge':
      // Sharp geometric edge effect
      triggerCuspMainEffect();
      for (let edge = 0; edge < 6; edge++) {
        const angle = (edge / 6) * Math.PI * 2;
        for (let i = 0; i < 8; i++) {
          window.particles.push({
            x: window.canvasWidth / 2 + Math.cos(angle) * (50 + i * 30),
            y: window.canvasHeight / 2 + Math.sin(angle) * (50 + i * 30),
            vx: Math.cos(angle) * 200,
            vy: Math.sin(angle) * 200,
            life: 1.5,
            maxLife: 1.5,
            size: 2,
            color: [1, 0.3, 0.5, 0.9],
            type: 'edge'
          });
        }
      }
      break;

    case 'resonance_field':
      // Harmonic field visualization
      for (let freq = 0; freq < 3; freq++) {
        setTimeout(() => {
          for (let i = 0; i < 40; i++) {
            const angle = (i / 40) * Math.PI * 2;
            const radius = 100 + freq * 60;
            window.particles.push({
              x: window.canvasWidth / 2 + Math.cos(angle) * radius,
              y: window.canvasHeight / 2 + Math.sin(angle) * radius,
              vx: Math.cos(angle) * 30 * Math.sin(freq),
              vy: Math.sin(angle) * 30 * Math.sin(freq),
              life: 4,
              maxLife: 4,
              size: window.randRange(2, 5),
              color: [0.4, 1, 0.8, 0.5],
              type: 'field'
            });
          }
        }, freq * 500);
      }
      break;

    case 'void_passage':
      // Dark tunnel effect
      triggerParticleColumnEffect({ duration: 4000, warpFactor: 6.0 });
      for (let ring = 0; ring < 8; ring++) {
        setTimeout(() => {
          for (let i = 0; i < 16; i++) {
            const angle = (i / 16) * Math.PI * 2;
            window.particles.push({
              x: window.canvasWidth / 2 + Math.cos(angle) * (200 - ring * 20),
              y: window.canvasHeight / 2 + Math.sin(angle) * (200 - ring * 20),
              vx: 0,
              vy: 0,
              life: 2,
              maxLife: 2,
              size: 4,
              color: [0.1, 0.1, 0.2, 0.8 - ring * 0.08],
              type: 'void'
            });
          }
        }, ring * 150);
      }
      break;

    case 'ethereal_bond':
      // Two particle streams that intertwine
      for (let t = 0; t < 30; t++) {
        setTimeout(() => {
          const phase = t * 0.3;
          window.particles.push({
            x: window.canvasWidth / 2 + Math.sin(phase) * 100,
            y: window.canvasHeight * 0.3 + t * 15,
            vx: Math.cos(phase) * 50,
            vy: 20,
            life: 3,
            maxLife: 3,
            size: window.randRange(3, 6),
            color: [0.9, 0.7, 0.3, 0.6],
            type: 'bond'
          });
          window.particles.push({
            x: window.canvasWidth / 2 - Math.sin(phase) * 100,
            y: window.canvasHeight * 0.3 + t * 15,
            vx: -Math.cos(phase) * 50,
            vy: 20,
            life: 3,
            maxLife: 3,
            size: window.randRange(3, 6),
            color: [0.3, 0.7, 0.9, 0.6],
            type: 'bond'
          });
        }, t * 60);
      }
      break;

    case 'double_through':
      // Portal-like dual passage effect
      const portalOffsets = [-150, 150];
      portalOffsets.forEach((offset, idx) => {
        for (let i = 0; i < 25; i++) {
          const angle = (i / 25) * Math.PI * 2;
          window.particles.push({
            x: window.canvasWidth / 2 + offset + Math.cos(angle) * 60,
            y: window.canvasHeight / 2 + Math.sin(angle) * 60,
            vx: Math.cos(angle + Math.PI/2) * 100 * (idx === 0 ? 1 : -1),
            vy: Math.sin(angle + Math.PI/2) * 100 * (idx === 0 ? 1 : -1),
            life: 3,
            maxLife: 3,
            size: window.randRange(2, 5),
            color: [0.5, 0.8, 1, 0.7],
            type: 'portal'
          });
        }
      });
      break;

    case 'fundamental_truth':
      // Golden radiance from center
      triggerD4DAEffect({ duration: 5000 });
      for (let ray = 0; ray < 12; ray++) {
        const angle = (ray / 12) * Math.PI * 2;
        for (let i = 0; i < 10; i++) {
          setTimeout(() => {
            window.particles.push({
              x: window.canvasWidth / 2,
              y: window.canvasHeight / 2,
              vx: Math.cos(angle) * (150 + i * 20),
              vy: Math.sin(angle) * (150 + i * 20),
              life: 2.5,
              maxLife: 2.5,
              size: window.randRange(2, 5),
              color: [1, 0.9, 0.5, 0.7],
              type: 'truth'
            });
          }, i * 50);
        }
      }
      break;

    // === NEW PROGRESS EFFECTS ===
    case 'starTrail':
      // Star trail for cosmic journey progress
      for (let i = 0; i < 20; i++) {
        window.particles.push({
          x: window.randRange(0, window.canvasWidth),
          y: window.randRange(0, window.canvasHeight),
          vx: window.randRange(50, 150),
          vy: 0,
          life: 1.5,
          maxLife: 1.5,
          size: window.randRange(1, 3),
          color: [1, 1, 1, 0.5],
          type: 'starTrail'
        });
      }
      break;

    case 'warpGlow':
      // Warp glow effect
      window.activeEffects.movingShapes.push({
        type: 'glowAura',
        x: window.canvasWidth / 2,
        y: window.canvasHeight / 2,
        vx: 0,
        vy: 0,
        rotation: 0,
        rotationSpeed: 0.5,
        scale: window.canvasWidth * 0.5,
        opacity: 0.4,
        life: 2,
        color: [0.5, 0.7, 1, 0.4]
      });
      break;

    case 'quantumFlicker':
      // Quick flicker effect
      for (let i = 0; i < 15; i++) {
        window.particles.push({
          x: window.canvasWidth / 2 + window.randRange(-100, 100),
          y: window.canvasHeight / 2 + window.randRange(-100, 100),
          vx: window.randRange(-50, 50),
          vy: window.randRange(-50, 50),
          life: 0.5,
          maxLife: 0.5,
          size: window.randRange(2, 6),
          color: [0.3, 0.9, 1, 0.8],
          type: 'flicker'
        });
      }
      break;

    case 'atomicPulse':
      // Atomic pulse rings
      for (let i = 0; i < 20; i++) {
        const angle = (i / 20) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * 150,
          vy: Math.sin(angle) * 150,
          life: 1.5,
          maxLife: 1.5,
          size: 3,
          color: [0, 1, 0.8, 0.7],
          type: 'atomic'
        });
      }
      break;

    case 'neuralSpark':
      // Neural spark effect
      for (let i = 0; i < 12; i++) {
        window.particles.push({
          x: window.canvasWidth / 2 + window.randRange(-80, 80),
          y: window.canvasHeight / 2 + window.randRange(-80, 80),
          vx: window.randRange(-100, 100),
          vy: window.randRange(-100, 100),
          life: 1,
          maxLife: 1,
          size: window.randRange(1, 3),
          color: [1, 0.8, 0.9, 0.8],
          type: 'spark'
        });
      }
      break;

    case 'orbitalRing':
      // Single orbital ring
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(angle) * 120,
          y: window.canvasHeight / 2 + Math.sin(angle) * 120,
          vx: Math.cos(angle + Math.PI/2) * 60,
          vy: Math.sin(angle + Math.PI/2) * 60,
          life: 2,
          maxLife: 2,
          size: 3,
          color: [0, 0.9, 1, 0.6],
          type: 'ring'
        });
      }
      break;

    case 'mazeFlicker':
      // Maze path flicker
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        window.particles.push({
          x: window.canvasWidth / 2 + Math.cos(angle) * 80,
          y: window.canvasHeight / 2 + Math.sin(angle) * 80,
          vx: Math.cos(angle) * 40,
          vy: Math.sin(angle) * 40,
          life: 1.5,
          maxLife: 1.5,
          size: 4,
          color: [0.7, 0.5, 1, 0.5],
          type: 'mazeFlicker'
        });
      }
      break;

    case 'synapseGlow':
      // Synapse connection glow
      window.activeEffects.movingShapes.push({
        type: 'brainShape',
        x: window.canvasWidth / 2,
        y: window.canvasHeight / 2,
        vx: 0,
        vy: 0,
        rotation: 0,
        rotationSpeed: 0.2,
        scale: 60,
        opacity: 0.5,
        life: 2,
        color: [0.9, 0.6, 1, 0.5]
      });
      break;

    case 'fieldHum':
      // Field humming effect - subtle vibrating particles
      for (let i = 0; i < 25; i++) {
        window.particles.push({
          x: window.randRange(window.canvasWidth * 0.3, window.canvasWidth * 0.7),
          y: window.randRange(window.canvasHeight * 0.3, window.canvasHeight * 0.7),
          vx: window.randRange(-10, 10),
          vy: window.randRange(-10, 10),
          life: 2,
          maxLife: 2,
          size: window.randRange(1, 3),
          color: [0.5, 1, 0.7, 0.4],
          type: 'hum'
        });
      }
      break;

    default:
      triggerGenericParticleBurst(window.canvasWidth / 2, window.canvasHeight / 2);
  }
}

function triggerWordTapEffect(word) {
  const rect = word.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  
  const wordData = window.WORD_DATA_MAP[word.globalIndex];
  if (wordData && wordData.effectTypeClickTrail) {
    triggerMovingShapeEffect(wordData.effectTypeClickTrail, centerX, centerY);
  } else {
    // Default particle burst
    for (let i = 0; i < 10; i++) {
      window.particles.push({
        x: centerX,
        y: centerY,
        vx: window.randRange(-100, 100),
        vy: window.randRange(-100, 100),
        life: 0.8,
        maxLife: 0.8,
        size: window.randRange(2, 5),
        color: [Math.random(), Math.random(), Math.random(), 0.6],
        type: 'burst'
      });
    }
  }
}

function triggerMovingShapeEffect(type, originX, originY) {
  const shape = {
    type: type,
    x: originX,
    y: originY,
    vx: window.randRange(window.MOVING_SHAPE_MIN_SPEED, window.MOVING_SHAPE_MAX_SPEED) * (Math.random() < 0.5 ? -1 : 1),
    vy: window.randRange(window.MOVING_SHAPE_MIN_SPEED, window.MOVING_SHAPE_MAX_SPEED) * (Math.random() < 0.5 ? -1 : 1),
    rotation: 0,
    rotationSpeed: window.randRange(-5, 5),
    scale: (window.MOVING_SHAPE_SIZE_VW * Math.min(window.canvasWidth, window.canvasHeight)) / 100,
    opacity: 1.0,
    life: window.MOVING_SHAPE_DURATION,
    color: window.rgbHexToRgbNormalized('#' + Math.floor(Math.random()*16777215).toString(16))
  };
  window.activeEffects.movingShapes.push(shape);
}

function triggerGenericParticleBurst(originX, originY) {
  const count = 30;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const speed = window.randRange(100, 300);
    window.particles.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1.5,
      maxLife: 1.5,
      size: window.randRange(3, 7),
      color: [Math.random(), Math.random(), Math.random(), 0.7],
      type: 'burst'
    });
  }
}

function triggerTesseractEffect(options = {}) {
  const tesseract = {
    startTime: Date.now(),
    duration: options.duration || 5000,
    scale: options.scale || 80,
    rotation: { x: 0, y: 0, z: 0, w: 0 },
    rotationSpeed: options.rotationSpeed || { x: 0.5, y: 0.7, z: 0.3, w: 0.1 },
    pulseSpeed: options.pulseSpeed || 1.5,
    pulseMagnitude: options.pulseMagnitude || 0.3,
    fadeOutDuration: options.fadeOutDuration || 800,
    color: options.color || [0.5, 0.7, 1.0, 1.0],
    position: options.position || [window.canvasWidth / 2, window.canvasHeight / 2, -200]
  };
  window.activeEffects.tesseracts.push(tesseract);
}

function triggerD4DAEffect(options = {}) {
  window.activeEffects.d4daFrame = {
    startTime: Date.now(),
    duration: window.D4DA_FRAME_DURATION * 1000,
    currentDepth: 0,
    maxDepth: window.D4DA_FRAME_MAX_DEPTH,
    frames: []
  };
  
  // Create nested frames
  for (let i = 0; i <= window.D4DA_FRAME_MAX_DEPTH; i++) {
    window.activeEffects.d4daFrame.frames.push({
      depth: i,
      rotation: 0,
      scale: 1 - i * 0.15,
      opacity: 1 - i * 0.2
    });
  }
}

function triggerSpiralCompletionEffect(options = {}) {
  const spiral = {
    startTime: Date.now(),
    duration: window.SPIRAL_DURATION * 1000,
    centerX: options.centerX || window.canvasWidth / 2,
    centerY: options.centerY || window.canvasHeight / 2,
    radius: options.radius || 200,
    speed: options.speed || window.SPIRAL_SPEED,
    color: options.color || [1, 0, 1, 0.8],
    points: []
  };
  
  // Generate spiral points
  const pointCount = 100;
  for (let i = 0; i < pointCount; i++) {
    const t = (i / pointCount) * Math.PI * 4;
    const r = (i / pointCount) * spiral.radius;
    spiral.points.push({
      angle: t,
      radius: r,
      offset: Math.random() * Math.PI * 2
    });
  }
  
  window.activeEffects.spirals.push(spiral);
}

function triggerSPDFCompletionEffect(options = {}) {
  window.activeEffects.spdfCompletion = {
    startTime: Date.now(),
    duration: window.SPDF_COMPLETION_DURATION * 1000,
    shapes: ['s', 'p', 'd', 'f'].map((type, i) => ({
      type: type,
      rotation: 0,
      scale: (window.SPDF_COMPLETION_SHAPE_SIZE_VW * Math.min(window.canvasWidth, window.canvasHeight)) / 100,
      x: window.canvasWidth / 2 + Math.cos(i * Math.PI / 2) * 150,
      y: window.canvasHeight / 2 + Math.sin(i * Math.PI / 2) * 150,
      color: window.WORD_DATA_MAP[Object.keys(window.WORD_DATA_MAP).find(k => 
        window.WORD_DATA_MAP[k].spdf === type)]?.color || '#ffffff'
    }))
  };
}

function triggerBrainCompletionEffect(options = {}) {
  window.activeEffects.brainMain = {
    startTime: Date.now(),
    duration: 5000,
    x: window.canvasWidth / 2,
    y: window.canvasHeight / 2,
    scale: 150,
    rotation: 0,
    pulsePhase: 0
  };
}

function triggerEyeMainEffect() {
  window.activeEffects.eyeMain = {
    startTime: Date.now(),
    duration: 3000,
    x: window.canvasWidth / 2,
    y: window.canvasHeight / 2,
    scale: 100,
    blinkPhase: 0,
    lookDirection: { x: 0, y: 0 }
  };
}

function triggerCuspMainEffect() {
  window.activeEffects.cuspMain = {
    startTime: Date.now(),
    duration: 3000,
    x: window.canvasWidth / 2,
    y: window.canvasHeight / 2,
    scale: 80,
    rotation: 0
  };
}

function triggerParticleColumnEffect(options = {}) {
  window.activeEffects.particleColumnEffect = {
    startTime: Date.now(),
    duration: options.duration || 5000,
    warpFactor: options.warpFactor || 0,
    focusPoint: options.focusPoint || [0.5, 0.5]
  };
}

function triggerTextBlockUnblur() {
  if (window.textBlockPermanentlyUnblurred) return;
  window.textBlockPermanentlyUnblurred = true;
  if (window.wordFx && typeof window.wordFx.unlockAchievement === 'function') {
    window.wordFx.unlockAchievement('veil-breach', {
      title: 'Veil Breached',
      message: 'The poem revealed its unblurred skeleton.',
      kind: 'whispers',
      score: 120,
      effectTrigger: 'veilBreach',
    });
  }

  window.textWordElements.forEach((word, index) => {
    setTimeout(() => {
      word.classList.add('unblurred-perm');
    }, index * 50);
  });
}

// 4-second reveal period when all words are clicked
function triggerAllWordsReveal() {
  console.log('ALL WORDS CLICKED - 4 SECOND REVEAL TRIGGERED!');

  // Immediately unblur all words with a cascade effect
  window.textWordElements.forEach((word, index) => {
    setTimeout(() => {
      word.classList.add('revealing');
    }, index * 30);
  });

  // Trigger the ultimate magic effect
  triggerEffectByName('ultimateMagic');

  // Create dramatic particle burst from center
  for (let wave = 0; wave < 4; wave++) {
    setTimeout(() => {
      for (let i = 0; i < 100; i++) {
        const angle = (i / 100) * Math.PI * 2;
        const speed = window.randRange(150, 400);
        const hue = (wave * 0.25 + i / 100) % 1;
        window.particles.push({
          x: window.canvasWidth / 2,
          y: window.canvasHeight / 2,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: window.randRange(2, 4),
          maxLife: 4,
          size: window.randRange(3, 10),
          color: [hue, 1.0 - hue * 0.3, 1.0, 0.9],
          type: 'reveal'
        });
      }
    }, wave * 1000);
  }

  // After 4 seconds, permanently keep the reveal
  setTimeout(() => {
    console.log('REVEAL COMPLETE - Words permanently unblurred');
    window.textWordElements.forEach((word) => {
      word.classList.remove('revealing');
      word.classList.add('unblurred-perm');
    });
    window.textBlockPermanentlyUnblurred = true;
  }, 4000);
}

window.triggerAllWordsReveal = triggerAllWordsReveal;

// --- UPDATE & DRAW ---
function update(timestamp) {
  window.deltaTime = timestamp - window.lastTimestamp;
  if (window.deltaTime > 100) window.deltaTime = 100; // Cap delta time
  const dt = window.deltaTime / 1000;
  window.lastTimestamp = timestamp;
  window.deltaTime = window.deltaTime;
  
  updateBackgroundStars(dt);
  updateParticles(dt);
  updateActiveEffects(dt, timestamp / 1000);
  updateDOMStyles();
  
  // Update SPDF orbital window.particles
  if (window.spdfHoveredWord) {
    for (let i = 0; i < window.ORBITAL_EMISSION_RATE; i++) {
      const rect = window.spdfHoveredWord.getBoundingClientRect();
      const angle = Math.random() * Math.PI * 2;
      const speed = window.ORBITAL_PARTICLE_SPEED;
      window.particles.push({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: window.ORBITAL_PARTICLE_LIFE,
        maxLife: window.ORBITAL_PARTICLE_LIFE,
        size: window.randRange(2, 4),
        color: window.rgbHexToRgbNormalized(window.spdfHoveredWord.dataset.color),
        type: 'orbital'
      });
    }
  }
}

function updateBackgroundStars(dt) {
  for (let i = 0; i < window.STAR_COUNT; i++) {
    const i3 = i * 3;
    // Move stars forward
    window.starPositions[i3 + 2] += window.STAR_BASE_SPEED * dt;
    
    // Reset star if it gets too close
    if (window.starPositions[i3 + 2] > window.STAR_NEAR_DEPTH) {
      window.starPositions[i3] = (Math.random() - 0.5) * window.canvasWidth * 2;
      window.starPositions[i3 + 1] = (Math.random() - 0.5) * window.canvasHeight * 2;
      window.starPositions[i3 + 2] = window.STAR_FAR_DEPTH;
    }
    
    // Update twinkle
    window.starTwinklePhases[i] += window.starTwinkleSpeeds[i] * dt;
  }
  
  // Update GPU buffer
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.starPositionBuffer);
  window.gl.bufferData(window.gl.ARRAY_BUFFER, window.starPositions, window.gl.DYNAMIC_DRAW);
}

function updateParticles(dt) {
  window.particles = window.particles.filter(p => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.gravity || window.ORBITAL_PARTICLE_GRAVITY) * dt;
    p.life -= dt;
    
    const lifeRatio = p.life / p.maxLife;
    p.color[3] = lifeRatio * (p.color[3] || 1);
    
    return p.life > 0;
  });
}

function updateDOMStyles() {
  // Update any dynamic DOM styles if needed
}

function updateActiveEffects(dt, time) {
  const now = Date.now();
  
  // Update tesseracts
  window.activeEffects.tesseracts = window.activeEffects.tesseracts.filter(t => {
    const elapsed = now - t.startTime;
    if (elapsed > t.duration) return false;
    
    t.rotation.x += t.rotationSpeed.x * dt;
    t.rotation.y += t.rotationSpeed.y * dt;
    t.rotation.z += t.rotationSpeed.z * dt;
    t.rotation.w += t.rotationSpeed.w * dt;
    
    return true;
  });
  
  // Update D4DA frame
  if (window.activeEffects.d4daFrame) {
    const elapsed = now - window.activeEffects.d4daFrame.startTime;
    if (elapsed > window.activeEffects.d4daFrame.duration * 1000) {
      window.activeEffects.d4daFrame = null;
    } else {
      window.activeEffects.d4daFrame.currentDepth = (elapsed / 1000) % window.activeEffects.d4daFrame.maxDepth;
    }
  }
  
  // Update spirals
  window.activeEffects.spirals = window.activeEffects.spirals.filter(s => {
    const elapsed = now - s.startTime;
    return elapsed < s.duration;
  });
  
  // Update SPDF completion
  if (window.activeEffects.spdfCompletion) {
    const elapsed = now - window.activeEffects.spdfCompletion.startTime;
    if (elapsed > window.activeEffects.spdfCompletion.duration) {
      window.activeEffects.spdfCompletion = null;
    } else {
      window.activeEffects.spdfCompletion.shapes.forEach(shape => {
        shape.rotation += dt * 2;
      });
    }
  }
  
  // Update moving shapes
  window.activeEffects.movingShapes = window.activeEffects.movingShapes.filter(shape => {
    shape.x += shape.vx * dt;
    shape.y += shape.vy * dt;
    shape.rotation += shape.rotationSpeed * dt;
    shape.life -= dt;
    shape.opacity = shape.life / window.MOVING_SHAPE_DURATION;
    
    // Bounce off edges
    if (shape.x < 0 || shape.x > window.canvasWidth) shape.vx *= -1;
    if (shape.y < 0 || shape.y > window.canvasHeight) shape.vy *= -1;
    
    return shape.life > 0;
  });
  
  // Update other effects
  if (window.activeEffects.brainMain) {
    const elapsed = now - window.activeEffects.brainMain.startTime;
    if (elapsed > window.activeEffects.brainMain.duration) {
      window.activeEffects.brainMain = null;
    } else {
      window.activeEffects.brainMain.pulsePhase += dt * 3;
      window.activeEffects.brainMain.rotation += dt * 0.5;
    }
  }
  
  if (window.activeEffects.eyeMain) {
    const elapsed = now - window.activeEffects.eyeMain.startTime;
    if (elapsed > window.activeEffects.eyeMain.duration) {
      window.activeEffects.eyeMain = null;
    } else {
      window.activeEffects.eyeMain.blinkPhase = Math.sin(time * 3);
      window.activeEffects.eyeMain.lookDirection.x = Math.sin(time) * 0.2;
      window.activeEffects.eyeMain.lookDirection.y = Math.cos(time * 1.3) * 0.1;
    }
  }
  
  if (window.activeEffects.particleColumnEffect) {
    const elapsed = now - window.activeEffects.particleColumnEffect.startTime;
    if (elapsed > window.activeEffects.particleColumnEffect.duration) {
      window.activeEffects.particleColumnEffect = null;
    }
  }
}

function draw() {
  window.gl.clear(window.gl.COLOR_BUFFER_BIT | window.gl.DEPTH_BUFFER_BIT);
  
  drawBackgroundStarsGL();
  drawParticleColumnEffectGL();
  drawTesseractsGL();
  drawD4DAFrameEffectGL();
  drawSpiralsGL();
  drawShapeEffectsGL();
  drawBrainEffectGL();
  drawEyeMainEffectGL();
  drawCuspMainEffectGL();
  drawParticlesGL();
}

function drawBackgroundStarsGL() {
  if (!window.starShaderProgram) return;
  
  window.gl.useProgram(window.starShaderProgram);
  
  // Set uniforms
  const matrixLoc = window.gl.getUniformLocation(window.starShaderProgram, 'u_matrix');
  const timeLoc = window.gl.getUniformLocation(window.starShaderProgram, 'u_time');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.perspectiveMatrix);
  window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
  
  // Bind attributes
  const posLoc = window.gl.getAttribLocation(window.starShaderProgram, 'a_position');
  const sizeLoc = window.gl.getAttribLocation(window.starShaderProgram, 'a_size');
  const opacityLoc = window.gl.getAttribLocation(window.starShaderProgram, 'a_opacity');
  
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.starPositionBuffer);
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 3, window.gl.FLOAT, false, 0, 0);
  
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.starSizeBuffer);
  window.gl.enableVertexAttribArray(sizeLoc);
  window.gl.vertexAttribPointer(sizeLoc, 1, window.gl.FLOAT, false, 0, 0);
  
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.starOpacityBuffer);
  window.gl.enableVertexAttribArray(opacityLoc);
  window.gl.vertexAttribPointer(opacityLoc, 1, window.gl.FLOAT, false, 0, 0);
  
  window.gl.drawArrays(window.gl.POINTS, 0, window.STAR_COUNT);
}

function drawTesseractsGL() {
  if (!window.tesseractShaderProgram || window.activeEffects.tesseracts.length === 0) return;
  
  window.gl.useProgram(window.tesseractShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.tesseractShaderProgram, 'u_matrix');
  const colorLoc = window.gl.getUniformLocation(window.tesseractShaderProgram, 'u_color');
  const timeLoc = window.gl.getUniformLocation(window.tesseractShaderProgram, 'u_time');
  const opacityLoc = window.gl.getUniformLocation(window.tesseractShaderProgram, 'u_opacity');
  
  window.activeEffects.tesseracts.forEach(t => {
    const elapsed = (Date.now() - t.startTime) / t.duration;
    const opacity = 1.0 - Math.max(0, (elapsed - 0.8) / 0.2);
    
    const modelMatrix = new Float32Array(16);
    window.mat4Identity(modelMatrix);
    window.mat4Translate(modelMatrix, modelMatrix, t.position);
    window.mat4RotateX(modelMatrix, modelMatrix, t.rotation.x);
    window.mat4RotateY(modelMatrix, modelMatrix, t.rotation.y);
    window.mat4RotateZ(modelMatrix, modelMatrix, t.rotation.z);
    
    const pulse = 1 + Math.sin(elapsed * Math.PI * 2 * t.pulseSpeed) * t.pulseMagnitude;
    window.mat4Scale(modelMatrix, modelMatrix, [t.scale * pulse, t.scale * pulse, t.scale * pulse]);
    
    window.gl.uniformMatrix4fv(matrixLoc, false, modelMatrix);
    window.gl.uniform4fv(colorLoc, t.color);
    window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
    window.gl.uniform1f(opacityLoc, opacity);
    
    // Draw tesseract edges
    const tesseractData = window.createTesseractProjectionVertices(1);
    window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.tesseractVertexBuffer);
    window.gl.bufferData(window.gl.ARRAY_BUFFER, tesseractData.vertices, window.gl.DYNAMIC_DRAW);
    
    const posLoc = window.gl.getAttribLocation(window.tesseractShaderProgram, 'a_position');
    window.gl.enableVertexAttribArray(posLoc);
    window.gl.vertexAttribPointer(posLoc, 3, window.gl.FLOAT, false, 0, 0);
    
    // Draw as lines
    tesseractData.edges.forEach(edge => {
      window.gl.drawArrays(window.gl.LINES, edge[0], 2);
    });
  });
}

function drawParticlesGL() {
  if (!window.particleShaderProgram || window.particles.length === 0) return;
  
  window.gl.useProgram(window.particleShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.particleShaderProgram, 'u_matrix');
  const timeLoc = window.gl.getUniformLocation(window.particleShaderProgram, 'u_time');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
  
  // Prepare particle data
  const particleData = [];
  window.particles.forEach(p => {
    particleData.push(p.x, p.y, ...p.color, p.size);
  });
  
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.particleBuffer);
  window.gl.bufferData(window.gl.ARRAY_BUFFER, new Float32Array(particleData), window.gl.DYNAMIC_DRAW);
  
  const posLoc = window.gl.getAttribLocation(window.particleShaderProgram, 'a_position');
  const colorLoc = window.gl.getAttribLocation(window.particleShaderProgram, 'a_color');
  const sizeLoc = window.gl.getAttribLocation(window.particleShaderProgram, 'a_size');
  
  const stride = 7 * 4; // 7 floats per particle
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, stride, 0);
  
  window.gl.enableVertexAttribArray(colorLoc);
  window.gl.vertexAttribPointer(colorLoc, 4, window.gl.FLOAT, false, stride, 8);
  
  window.gl.enableVertexAttribArray(sizeLoc);
  window.gl.vertexAttribPointer(sizeLoc, 1, window.gl.FLOAT, false, stride, 24);
  
  window.gl.drawArrays(window.gl.POINTS, 0, window.particles.length);
}

function drawD4DAFrameEffectGL() {
  if (!window.d4daFrameShaderProgram || !window.activeEffects.d4daFrame) return;
  
  window.gl.useProgram(window.d4daFrameShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.d4daFrameShaderProgram, 'u_matrix');
  const depthLoc = window.gl.getUniformLocation(window.d4daFrameShaderProgram, 'u_depth');
  const colorLoc = window.gl.getUniformLocation(window.d4daFrameShaderProgram, 'u_color');
  const timeLoc = window.gl.getUniformLocation(window.d4daFrameShaderProgram, 'u_time');
  const opacityLoc = window.gl.getUniformLocation(window.d4daFrameShaderProgram, 'u_opacity');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.perspectiveMatrix);
  window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
  
  window.activeEffects.d4daFrame.frames.forEach(frame => {
    window.gl.uniform1f(depthLoc, frame.depth);
    window.gl.uniform4f(colorLoc, 1, 0.5, 0, 1);
    window.gl.uniform1f(opacityLoc, frame.opacity);
    
    const vertices = window.createSquareVertices(200 * frame.scale);
    window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.d4daFrameVertexBuffer);
    window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);
    
    const posLoc = window.gl.getAttribLocation(window.d4daFrameShaderProgram, 'a_position');
    window.gl.enableVertexAttribArray(posLoc);
    window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);
    
    window.gl.drawArrays(window.gl.LINE_LOOP, 0, vertices.length / 2);
  });
}

function drawSpiralsGL() {
  if (!window.spiralShaderProgram || window.activeEffects.spirals.length === 0) return;
  
  window.gl.useProgram(window.spiralShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.spiralShaderProgram, 'u_matrix');
  const colorLoc = window.gl.getUniformLocation(window.spiralShaderProgram, 'u_color');
  const timeLoc = window.gl.getUniformLocation(window.spiralShaderProgram, 'u_time');
  const opacityLoc = window.gl.getUniformLocation(window.spiralShaderProgram, 'u_opacity');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  
  window.activeEffects.spirals.forEach(spiral => {
    const elapsed = (Date.now() - spiral.startTime) / 1000;
    const opacity = 1.0 - (elapsed / spiral.duration);
    
    window.gl.uniform4fv(colorLoc, spiral.color);
    window.gl.uniform1f(timeLoc, elapsed * spiral.speed);
    window.gl.uniform1f(opacityLoc, opacity);
    
    const vertices = [];
    spiral.points.forEach(p => {
      const angle = p.angle + elapsed * spiral.speed + p.offset;
      const r = p.radius * (1 + Math.sin(elapsed * 2) * 0.1);
      vertices.push(
        spiral.centerX + Math.cos(angle) * r,
        spiral.centerY + Math.sin(angle) * r
      );
    });
    
    window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.spiralBufferMain);
    window.gl.bufferData(window.gl.ARRAY_BUFFER, new Float32Array(vertices), window.gl.DYNAMIC_DRAW);
    
    const posLoc = window.gl.getAttribLocation(window.spiralShaderProgram, 'a_position');
    window.gl.enableVertexAttribArray(posLoc);
    window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);
    
    window.gl.drawArrays(window.gl.POINTS, 0, vertices.length / 2);
  });
}

function drawShapeEffectsGL() {
  if (!window.basicShapeShaderProgram) return;
  
  window.gl.useProgram(window.basicShapeShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_matrix');
  const positionLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_position');
  const rotationLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_rotation');
  const scaleLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_scale');
  const colorLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_color');
  const timeLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_time');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
  
  // Draw moving shapes
  window.activeEffects.movingShapes.forEach(shape => {
    let vertices;
    switch (shape.type) {
      case 'squareWave':
        vertices = window.createSquareVertices(1);
        break;
      case 'triangleSpin':
        vertices = window.createTriangleVertices(1);
        break;
      case 'plusSign':
        vertices = window.createPlusSignVertices(1);
        break;
      case 'crossSign':
        vertices = window.createCrossSignVertices(1);
        break;
      case 'starBurst':
        vertices = window.createStarBurstVertices(1);
        break;
      case 'lineTrail':
        vertices = window.createLineTrailVertices(2);
        break;
      case 'dotExpand':
        vertices = window.createCircleVertices(1);
        break;
      case 'wavePulse':
        vertices = window.createWaveVertices();
        break;
      case 'tinyCircle':
        vertices = window.createCircleVertices(0.3);
        break;
      case 'fadeAway':
        // Create fading dots pattern
        vertices = new Float32Array([0, 0]);
        shape.opacity *= 0.95; // Rapid fade
        break;
      case 'repeatingDots':
        // Create a pattern of dots
        const dots = [];
        for (let i = 0; i < 5; i++) {
          const x = (i - 2) * 0.3;
          dots.push(x, 0);
        }
        vertices = new Float32Array(dots);
        break;
      case 'brainShape':
        vertices = window.createBrainVertices(1);
        break;
      case 'cuspShape':
        vertices = window.createCuspVertices(1);
        break;
      case 'orbitalShape64':
        vertices = window.createOrbitalVertices('orbitalShape64', 1);
        break;
      case 'orbitalShape':
      case 'orbitalShapeS':
      case 'orbitalShapeP':
      case 'orbitalShapeD':
      case 'orbitalShapeF':
        vertices = window.createOrbitalVertices(shape.type, 1);
        break;
      case 'eyeShape':
        vertices = window.createEyeVertices(1);
        break;
      case 'spiralShape':
        // Create small spiral
        const spiral = [];
        for (let i = 0; i <= 30; i++) {
          const t = (i / 30) * Math.PI * 4;
          const r = (i / 30) * 0.5;
          spiral.push(Math.cos(t) * r, Math.sin(t) * r);
        }
        vertices = new Float32Array(spiral);
        break;
      case 'tesseractShape':
        // Create simple 2D projection of tesseract
        vertices = window.createSquareVertices(1);
        // Add inner square for 4D effect
        shape.rotationSpeed *= 2; // Faster rotation for hypercube feel
        break;
      case 'dreamySwirl':
        // Create a dreamy swirling wave pattern
        const swirl = [];
        for (let i = 0; i <= 40; i++) {
          const t = (i / 40) * Math.PI * 3;
          const r = (i / 40) * 0.6 * Math.sin(t * 0.5);
          swirl.push(
            Math.cos(t) * r + Math.sin(t * 2) * 0.1,
            Math.sin(t) * r + Math.cos(t * 3) * 0.1
          );
        }
        vertices = new Float32Array(swirl);
        shape.rotationSpeed = window.randRange(0.5, 1.5);
        break;
      case 'singleLine':
        // Create a single straight line
        vertices = new Float32Array([-0.5, 0, 0.5, 0]);
        break;
      case 'grid':
        vertices = window.createGridVertices(1);
        break;
      case 'blob':
        vertices = window.createBlobVertices(1);
        break;
      case 'thoughtBubble':
        vertices = window.createThoughtBubbleVertices(1);
        break;
      case 'diamond':
        vertices = window.createDiamondVertices(1);
        break;
      case 'lightbulb':
        vertices = window.createLightbulbVertices(1);
        break;
      default:
        vertices = window.createCircleVertices(1);
    }
    
    window.gl.uniform2f(positionLoc, shape.x, shape.y);
    window.gl.uniform1f(rotationLoc, shape.rotation);
    window.gl.uniform1f(scaleLoc, shape.scale);
    window.gl.uniform4f(colorLoc, ...shape.color.slice(0, 3), shape.opacity);
    
    window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.shapeBuffer);
    window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);

    const posLoc = window.gl.getAttribLocation(window.basicShapeShaderProgram, 'a_position');
    window.gl.enableVertexAttribArray(posLoc);
    window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);

    // Use LINE_LOOP for closed shapes, LINE_STRIP for open shapes
    const closedShapes = ['squareWave', 'triangleSpin', 'plusSign', 'starBurst', 'dotExpand',
                          'tinyCircle', 'brainShape', 'cuspShape', 'orbitalShape',
                          'orbitalShapeS', 'orbitalShapeP', 'orbitalShapeD', 'orbitalShapeF',
                          'orbitalShape64', 'eyeShape', 'tesseractShape', 'grid', 'blob',
                          'thoughtBubble', 'diamond', 'lightbulb'];
    const drawMode = closedShapes.includes(shape.type) ? window.gl.LINE_LOOP : window.gl.LINE_STRIP;
    window.gl.drawArrays(drawMode, 0, vertices.length / 2);
  });
  
  // Draw SPDF shapes
  if (window.activeEffects.spdfCompletion) {
    window.activeEffects.spdfCompletion.shapes.forEach(shape => {
      const vertices = window.createOrbitalVertices(shape.type, 1);
      const color = window.rgbHexToRgbNormalized(shape.color);
      
      window.gl.uniform2f(positionLoc, shape.x, shape.y);
      window.gl.uniform1f(rotationLoc, shape.rotation);
      window.gl.uniform1f(scaleLoc, shape.scale);
      window.gl.uniform4fv(colorLoc, color);
      
      window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.shapeBuffer);
      window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);
      
      const posLoc = window.gl.getAttribLocation(window.basicShapeShaderProgram, 'a_position');
      window.gl.enableVertexAttribArray(posLoc);
      window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);
      
      window.gl.drawArrays(window.gl.LINE_LOOP, 0, vertices.length / 2);
    });
  }
}

function drawBrainEffectGL() {
  if (!window.basicShapeShaderProgram || !window.activeEffects.brainMain) return;
  
  window.gl.useProgram(window.basicShapeShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_matrix');
  const positionLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_position');
  const rotationLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_rotation');
  const scaleLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_scale');
  const colorLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_color');
  const timeLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_time');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  window.gl.uniform1f(timeLoc, window.lastTimestamp / 1000);
  
  const brain = window.activeEffects.brainMain;
  const pulse = 1 + Math.sin(brain.pulsePhase) * 0.1;
  
  window.gl.uniform2f(positionLoc, brain.x, brain.y);
  window.gl.uniform1f(rotationLoc, brain.rotation);
  window.gl.uniform1f(scaleLoc, brain.scale * pulse);
  window.gl.uniform4f(colorLoc, 1, 0.7, 0.9, 0.8);
  
  const vertices = window.createBrainVertices(1);
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.shapeBuffer);
  window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);

  const posLoc = window.gl.getAttribLocation(window.basicShapeShaderProgram, 'a_position');
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);

  window.gl.drawArrays(window.gl.LINE_LOOP, 0, vertices.length / 2);
}

function drawEyeMainEffectGL() {
  if (!window.basicShapeShaderProgram || !window.activeEffects.eyeMain) return;
  
  window.gl.useProgram(window.basicShapeShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_matrix');
  const positionLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_position');
  const rotationLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_rotation');
  const scaleLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_scale');
  const colorLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_color');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  
  const eye = window.activeEffects.eyeMain;
  const blinkScale = eye.blinkPhase > 0.7 ? 0.2 : 1.0;
  
  window.gl.uniform2f(positionLoc, 
    eye.x + eye.lookDirection.x * 20, 
    eye.y + eye.lookDirection.y * 20
  );
  window.gl.uniform1f(rotationLoc, 0);
  window.gl.uniform1f(scaleLoc, eye.scale * blinkScale);
  window.gl.uniform4f(colorLoc, 0.8, 0.8, 1, 0.9);
  
  const vertices = window.createEyeVertices(1);
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.shapeBuffer);
  window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);

  const posLoc = window.gl.getAttribLocation(window.basicShapeShaderProgram, 'a_position');
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);

  window.gl.drawArrays(window.gl.LINE_LOOP, 0, vertices.length / 2);
}

function drawCuspMainEffectGL() {
  if (!window.basicShapeShaderProgram || !window.activeEffects.cuspMain) return;
  
  window.gl.useProgram(window.basicShapeShaderProgram);
  
  const matrixLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_matrix');
  const positionLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_position');
  const rotationLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_rotation');
  const scaleLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_scale');
  const colorLoc = window.gl.getUniformLocation(window.basicShapeShaderProgram, 'u_color');
  
  window.gl.uniformMatrix4fv(matrixLoc, false, window.orthoMatrix);
  
  const cusp = window.activeEffects.cuspMain;
  cusp.rotation += 0.02;
  
  window.gl.uniform2f(positionLoc, cusp.x, cusp.y);
  window.gl.uniform1f(rotationLoc, cusp.rotation);
  window.gl.uniform1f(scaleLoc, cusp.scale);
  window.gl.uniform4f(colorLoc, 1, 0.5, 0.7, 0.8);
  
  const vertices = window.createCuspVertices(1);
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.shapeBuffer);
  window.gl.bufferData(window.gl.ARRAY_BUFFER, vertices, window.gl.DYNAMIC_DRAW);

  const posLoc = window.gl.getAttribLocation(window.basicShapeShaderProgram, 'a_position');
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);

  window.gl.drawArrays(window.gl.LINE_LOOP, 0, vertices.length / 2);
}

function drawParticleColumnEffectGL() {
  if (!window.particleColumnShaderProgram || !window.activeEffects.particleColumnEffect) return;
  
  window.gl.useProgram(window.particleColumnShaderProgram);
  
  const effect = window.activeEffects.particleColumnEffect;
  const elapsed = (Date.now() - effect.startTime) / 1000;
  const progress = elapsed / (effect.duration / 1000);
  
  const resLoc = window.gl.getUniformLocation(window.particleColumnShaderProgram, 'u_resolution');
  const timeLoc = window.gl.getUniformLocation(window.particleColumnShaderProgram, 'u_time');
  const focusLoc = window.gl.getUniformLocation(window.particleColumnShaderProgram, 'u_focusPoint');
  const warpLoc = window.gl.getUniformLocation(window.particleColumnShaderProgram, 'u_warpFactor');
  
  window.gl.uniform2f(resLoc, window.canvasWidth, window.canvasHeight);
  window.gl.uniform1f(timeLoc, elapsed);
  window.gl.uniform2fv(focusLoc, effect.focusPoint);
  window.gl.uniform1f(warpLoc, effect.warpFactor * (1 - progress));
  
  window.gl.bindBuffer(window.gl.ARRAY_BUFFER, window.particleColumnQuadBuffer);
  const posLoc = window.gl.getAttribLocation(window.particleColumnShaderProgram, 'a_position');
  window.gl.enableVertexAttribArray(posLoc);
  window.gl.vertexAttribPointer(posLoc, 2, window.gl.FLOAT, false, 0, 0);
  
  window.gl.drawArrays(window.gl.TRIANGLE_STRIP, 0, 4);
}

function gameLoop(timestamp) {
  update(timestamp);
  draw();
  requestAnimationFrame(gameLoop);
}

// Expose all functions globally so they can be called from event handlers
window.playClickSound = playClickSound;
window.playSequenceSound = playSequenceSound;
window.handleResize = handleResize;
window.getWordAndCharFromEvent = getWordAndCharFromEvent;
window.handleCharacterHover = handleCharacterHover;
window.handleCharacterOut = handleCharacterOut;
window.applyCharacterHighlight = applyCharacterHighlight;
window.removeCharacterHighlight = removeCharacterHighlight;
window.updatePointerPosition = updatePointerPosition;
window.handlePointerDown = handlePointerDown;
window.handlePointerMove = handlePointerMove;
window.handlePointerUp = handlePointerUp;
window.handlePointerLeave = handlePointerLeave;
window.checkAndAdvanceSequences = checkAndAdvanceSequences;
window.resetAllSequences = resetAllSequences;
window.triggerEffectByName = triggerEffectByName;
window.triggerWordTapEffect = triggerWordTapEffect;
window.triggerMovingShapeEffect = triggerMovingShapeEffect;
window.triggerGenericParticleBurst = triggerGenericParticleBurst;
window.triggerTesseractEffect = triggerTesseractEffect;
window.triggerD4DAEffect = triggerD4DAEffect;
window.triggerSpiralCompletionEffect = triggerSpiralCompletionEffect;
window.triggerSPDFCompletionEffect = triggerSPDFCompletionEffect;
window.triggerBrainCompletionEffect = triggerBrainCompletionEffect;
window.triggerEyeMainEffect = triggerEyeMainEffect;
window.triggerCuspMainEffect = triggerCuspMainEffect;
window.triggerParticleColumnEffect = triggerParticleColumnEffect;
window.triggerTextBlockUnblur = triggerTextBlockUnblur;
window.update = update;
window.updateBackgroundStars = updateBackgroundStars;
window.updateParticles = updateParticles;
window.updateDOMStyles = updateDOMStyles;
window.updateActiveEffects = updateActiveEffects;
window.draw = draw;
window.drawBackgroundStarsGL = drawBackgroundStarsGL;
window.drawTesseractsGL = drawTesseractsGL;
window.drawParticlesGL = drawParticlesGL;
window.drawD4DAFrameEffectGL = drawD4DAFrameEffectGL;
window.drawSpiralsGL = drawSpiralsGL;
window.drawShapeEffectsGL = drawShapeEffectsGL;

// --- RENDER LOOP ---
function render(timestamp) {
  if (!window.lastTimestamp) window.lastTimestamp = timestamp;
  const deltaTime = Math.min((timestamp - window.lastTimestamp) / 1000, 0.1); // Cap at 0.1s
  window.lastTimestamp = timestamp;
  
  update(deltaTime);
  draw();
  
  requestAnimationFrame(render);
}

// --- INITIALIZATION ---
function attachEventListeners() {
  console.log('Attaching event listeners...');
  
  // Canvas pointer events
  const canvas = document.getElementById('webglCanvas');
  if (canvas) {
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    console.log('Canvas event listeners attached');
  }
  
  // Text overlay pointer events for word/character interactions
  const textOverlay = document.getElementById('textOverlay');
  if (textOverlay) {
    textOverlay.addEventListener('pointerdown', handlePointerDown);
    textOverlay.addEventListener('pointermove', handlePointerMove);
    textOverlay.addEventListener('pointerup', handlePointerUp);
    textOverlay.addEventListener('pointerleave', handlePointerLeave);
    
    // Hover events for text elements
    textOverlay.addEventListener('pointerover', handleCharacterHover);
    textOverlay.addEventListener('pointerout', handleCharacterOut);
    console.log('Text overlay event listeners attached');
  }
  
  // Window resize
  window.addEventListener('resize', handleResize);
  console.log('Window resize listener attached');
  
  // Start the render loop
  requestAnimationFrame(render);
  console.log('Render loop started');
}

window.attachEventListeners = attachEventListeners;
window.render = render;
window.drawBrainEffectGL = drawBrainEffectGL;
window.drawEyeMainEffectGL = drawEyeMainEffectGL;
window.drawCuspMainEffectGL = drawCuspMainEffectGL;
window.drawParticleColumnEffectGL = drawParticleColumnEffectGL;
window.gameLoop = gameLoop;

function createGridVertices(size = 1) {
  const vertices = [];
  const lines = 5;
  const step = size * 2 / (lines - 1);
  for (let i = 0; i < lines; i++) {
    const p = -size + i * step;
    vertices.push(-size, p, size, p); // Horizontal
    vertices.push(p, -size, p, size); // Vertical
  }
  return new Float32Array(vertices);
}

function createBlobVertices(size = 1) {
  const vertices = [];
  const segments = 20;
  const bumps = 5;
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const radius = size * (1 + 0.2 * Math.sin(angle * bumps));
    vertices.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  return new Float32Array(vertices);
}

function createThoughtBubbleVertices(size = 1) {
  const vertices = [];
  const segments = 30;
  // Main bubble
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const r = size * (1 + 0.1 * Math.sin(angle * 5));
    vertices.push(r * Math.cos(angle), r * Math.sin(angle) + size * 0.3);
  }
  // Small circle
  vertices.push(-size * 0.5, -size * 0.1);
  for (let i = 0; i <= 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    vertices.push(-size * 0.6 + Math.cos(angle) * 0.1 * size, -size * 0.3 + Math.sin(angle) * 0.1 * size);
  }
  return new Float32Array(vertices);
}

function createDiamondVertices(size = 1) {
  const s = size;
  return new Float32Array([0, s, s, 0, 0, -s, -s, 0, 0, s]);
}

function createLightbulbVertices(size = 1) {
    const vertices = [];
    const s = size;
    // Bulb
    for (let i = 0; i <= 20; i++) {
        const angle = (i / 20) * Math.PI;
        vertices.push(s * Math.cos(angle), s * Math.sin(angle));
    }
    // Base
    vertices.push(s * 0.4, 0, s * 0.4, -s * 0.3, -s * 0.4, -s * 0.3, -s * 0.4, 0);
    return new Float32Array(vertices);
}

window.createGridVertices = createGridVertices;
window.createBlobVertices = createBlobVertices;
window.createThoughtBubbleVertices = createThoughtBubbleVertices;
window.createDiamondVertices = createDiamondVertices;
window.createLightbulbVertices = createLightbulbVertices;

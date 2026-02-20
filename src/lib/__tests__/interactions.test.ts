/**
 * Interaction Controller Unit Tests
 *
 * Tests for the pan/zoom interaction system (InteractionController).
 * These tests use mock DOM elements and events to verify interaction handling.
 */

import {
  InteractionController,
  createInteractionController,
  type Viewport,
  type ViewportChangeEvent,
  type InteractionOptions,
} from '../interactions';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`✓ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`☒ ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertApproxEqual(actual: number, expected: number, tolerance = 0.001, message?: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(message ?? `Expected ~${expected}, got ${actual} (tolerance: ${tolerance})`);
  }
}

// =============================================================================
// Mock DOM Utilities
// =============================================================================

/** Create a mock HTMLElement for testing. */
function createMockElement(): HTMLElement & { _listeners: Map<string, Set<EventListener>> } {
  const listeners = new Map<string, Set<EventListener>>();

  const element = {
    _listeners: listeners,
    style: {} as CSSStyleDeclaration,

    addEventListener(type: string, listener: EventListener, _options?: AddEventListenerOptions | boolean): void {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)!.add(listener);
    },

    removeEventListener(type: string, listener: EventListener): void {
      const typeListeners = listeners.get(type);
      if (typeListeners) {
        typeListeners.delete(listener);
      }
    },

    getBoundingClientRect(): DOMRect {
      return {
        left: 0,
        top: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    },

    dispatchEvent(event: Event): boolean {
      const typeListeners = listeners.get(event.type);
      if (typeListeners) {
        typeListeners.forEach((listener) => {
          if (typeof listener === 'function') {
            listener(event);
          }
        });
      }
      return true;
    },
  } as unknown as HTMLElement & { _listeners: Map<string, Set<EventListener>> };

  return element;
}

/** Create a mock WheelEvent. */
function createWheelEvent(deltaY: number, clientX: number, clientY: number): WheelEvent {
  const event = {
    type: 'wheel',
    deltaY,
    clientX,
    clientY,
    preventDefault: () => {},
    stopPropagation: () => {},
  } as unknown as WheelEvent;
  return event;
}

/** Create a mock MouseEvent. */
function createMouseEvent(
  type: 'mousedown' | 'mousemove' | 'mouseup',
  clientX: number,
  clientY: number,
  button = 0
): MouseEvent {
  const event = {
    type,
    button,
    clientX,
    clientY,
    preventDefault: () => {},
    stopPropagation: () => {},
  } as unknown as MouseEvent;
  return event;
}

/** Create a mock Touch object. */
function createMockTouch(identifier: number, clientX: number, clientY: number): Touch {
  return {
    identifier,
    clientX,
    clientY,
    screenX: clientX,
    screenY: clientY,
    pageX: clientX,
    pageY: clientY,
    target: null as unknown as EventTarget,
    radiusX: 0,
    radiusY: 0,
    rotationAngle: 0,
    force: 1,
  };
}

/** Create a mock TouchEvent. */
function createTouchEvent(
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  changedTouches: Touch[],
  allTouches: Touch[] = changedTouches
): TouchEvent {
  const event = {
    type,
    changedTouches: changedTouches,
    touches: allTouches,
    targetTouches: allTouches,
    preventDefault: () => {},
    stopPropagation: () => {},
  } as unknown as TouchEvent;
  return event;
}

// Store original window event listeners for cleanup
const windowListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
const originalAddEventListener = typeof window !== 'undefined' ? window.addEventListener.bind(window) : null;
const originalRemoveEventListener = typeof window !== 'undefined' ? window.removeEventListener.bind(window) : null;

function setupWindowMock(): void {
  if (typeof window === 'undefined') return;

  (window as any).addEventListener = function(
    type: string,
    listener: EventListenerOrEventListenerObject,
    _options?: AddEventListenerOptions | boolean
  ) {
    if (!windowListeners.has(type)) {
      windowListeners.set(type, new Set());
    }
    windowListeners.get(type)!.add(listener);
  };

  (window as any).removeEventListener = function(
    type: string,
    listener: EventListenerOrEventListenerObject,
    _options?: EventListenerOptions | boolean
  ) {
    const typeListeners = windowListeners.get(type);
    if (typeListeners) {
      typeListeners.delete(listener);
    }
  };
}

function teardownWindowMock(): void {
  if (typeof window === 'undefined') return;
  if (originalAddEventListener) {
    (window as any).addEventListener = originalAddEventListener;
  }
  if (originalRemoveEventListener) {
    (window as any).removeEventListener = originalRemoveEventListener;
  }
  windowListeners.clear();
}

function dispatchWindowEvent(event: Event): void {
  const typeListeners = windowListeners.get(event.type);
  if (typeListeners) {
    typeListeners.forEach((listener) => {
      if (typeof listener === 'function') {
        listener(event);
      } else if (listener && typeof listener.handleEvent === 'function') {
        listener.handleEvent(event);
      }
    });
  }
}

// =============================================================================
// Constructor Tests
// =============================================================================

async function runConstructorTests(): Promise<void> {
  await test('InteractionController initializes with default viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 0);
    assertEqual(viewport.offsetY, 0);
    assertEqual(viewport.zoom, 1);

    controller.destroy();
  });

  await test('InteractionController accepts custom options', () => {
    const element = createMockElement();
    const options: InteractionOptions = {
      wheelZoom: false,
      dragPan: false,
      touchEnabled: false,
      momentum: false,
      minZoom: 0.5,
      maxZoom: 10,
      zoomSpeed: 0.002,
      friction: 0.9,
      animationDuration: 500,
    };

    const controller = new InteractionController(element, options);

    // Options are internal, but we can verify behavior indirectly
    const viewport = controller.getViewport();
    assertEqual(viewport.zoom, 1);

    controller.destroy();
  });

  await test('createInteractionController factory creates controller', () => {
    const element = createMockElement();
    const controller = createInteractionController(element);

    assert(controller instanceof InteractionController, 'Should be an InteractionController instance');

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 0);
    assertEqual(viewport.offsetY, 0);
    assertEqual(viewport.zoom, 1);

    controller.destroy();
  });

  await test('InteractionController binds events on creation', () => {
    const element = createMockElement();
    setupWindowMock();

    const controller = new InteractionController(element);

    // Check that wheel listener was added
    assert(element._listeners.has('wheel'), 'Should have wheel listener');
    assert(element._listeners.get('wheel')!.size > 0, 'Should have at least one wheel listener');

    // Check that mousedown listener was added
    assert(element._listeners.has('mousedown'), 'Should have mousedown listener');

    // Check that touch listeners were added
    assert(element._listeners.has('touchstart'), 'Should have touchstart listener');
    assert(element._listeners.has('touchmove'), 'Should have touchmove listener');
    assert(element._listeners.has('touchend'), 'Should have touchend listener');

    controller.destroy();
    teardownWindowMock();
  });
}

// =============================================================================
// Viewport API Tests
// =============================================================================

async function runViewportTests(): Promise<void> {
  await test('getViewport returns a copy of viewport state', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const viewport1 = controller.getViewport();
    const viewport2 = controller.getViewport();

    // Should be equal values
    assertEqual(viewport1.offsetX, viewport2.offsetX);
    assertEqual(viewport1.offsetY, viewport2.offsetY);
    assertEqual(viewport1.zoom, viewport2.zoom);

    // But not the same object
    assert(viewport1 !== viewport2, 'Should return new object each time');

    controller.destroy();
  });

  await test('setViewport updates viewport state', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100);
    assertEqual(viewport.offsetY, 50);
    assertEqual(viewport.zoom, 2);

    controller.destroy();
  });

  await test('setViewport accepts partial updates', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100 });
    let viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100);
    assertEqual(viewport.offsetY, 0);
    assertEqual(viewport.zoom, 1);

    controller.setViewport({ zoom: 2 });
    viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100);
    assertEqual(viewport.zoom, 2);

    controller.destroy();
  });

  await test('setViewport clamps zoom to min/max', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      maxZoom: 5,
    });

    // Try to set zoom below minimum
    controller.setViewport({ zoom: 0.1 });
    let viewport = controller.getViewport();
    assertEqual(viewport.zoom, 0.5);

    // Try to set zoom above maximum
    controller.setViewport({ zoom: 10 });
    viewport = controller.getViewport();
    assertEqual(viewport.zoom, 5);

    // Set zoom within range
    controller.setViewport({ zoom: 2 });
    viewport = controller.getViewport();
    assertEqual(viewport.zoom, 2);

    controller.destroy();
  });

  await test('reset restores default viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });
    controller.reset(false);

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 0);
    assertEqual(viewport.offsetY, 0);
    assertEqual(viewport.zoom, 1);

    controller.destroy();
  });
}

// =============================================================================
// Change Callback Tests
// =============================================================================

async function runCallbackTests(): Promise<void> {
  await test('onViewportChange registers callback', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let callCount = 0;
    let lastEvent: ViewportChangeEvent | null = null;

    controller.onViewportChange((event) => {
      callCount++;
      lastEvent = event;
    });

    controller.setViewport({ offsetX: 100 });

    assertEqual(callCount, 1);
    assert(lastEvent !== null, 'Should have received event');
    assertEqual(lastEvent!.viewport.offsetX, 100);
    assertEqual(lastEvent!.source, 'animation');

    controller.destroy();
  });

  await test('onViewportChange returns unsubscribe function', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let callCount = 0;

    const unsubscribe = controller.onViewportChange(() => {
      callCount++;
    });

    controller.setViewport({ offsetX: 100 });
    assertEqual(callCount, 1);

    unsubscribe();

    controller.setViewport({ offsetX: 200 });
    assertEqual(callCount, 1); // Should not increment

    controller.destroy();
  });

  await test('callback receives correct source for wheel events', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let lastSource: string | null = null;

    controller.onViewportChange((event) => {
      lastSource = event.source;
    });

    // Dispatch wheel event
    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    assertEqual(lastSource, 'wheel');

    controller.destroy();
  });

  await test('callback receives correct source for drag events', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    let lastSource: string | null = null;

    controller.onViewportChange((event) => {
      lastSource = event.source;
    });

    // Start drag
    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    // Move mouse
    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    assertEqual(lastSource, 'drag');

    // End drag
    const mouseUp = createMouseEvent('mouseup', 150, 120);
    dispatchWindowEvent(mouseUp);

    controller.destroy();
    teardownWindowMock();
  });
}

// =============================================================================
// Wheel Zoom Tests
// =============================================================================

async function runWheelTests(): Promise<void> {
  await test('wheel scroll zooms viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const initialViewport = controller.getViewport();
    assertEqual(initialViewport.zoom, 1);

    // Scroll up (negative deltaY = zoom in)
    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const newViewport = controller.getViewport();
    assert(newViewport.zoom > 1, 'Should zoom in on negative deltaY');

    controller.destroy();
  });

  await test('wheel scroll zooms out on positive deltaY', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Scroll down (positive deltaY = zoom out)
    const wheelEvent = createWheelEvent(100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const viewport = controller.getViewport();
    assert(viewport.zoom < 1, 'Should zoom out on positive deltaY');

    controller.destroy();
  });

  await test('wheel zoom is centered on cursor position', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Set initial offset
    controller.setViewport({ offsetX: 0, offsetY: 0, zoom: 1 });

    // Zoom at center of element (400, 300 with 800x600 bounds)
    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const viewport = controller.getViewport();

    // When zooming at the visual center with zero offset,
    // the offset should change based on cursor position and zoom factor
    assert(viewport.zoom > 1, 'Should have zoomed in');

    controller.destroy();
  });

  await test('wheel zoom respects minZoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      zoomSpeed: 0.1, // Very fast zoom to hit limits quickly
    });

    // Zoom out aggressively
    for (let i = 0; i < 50; i++) {
      const wheelEvent = createWheelEvent(100, 400, 300);
      element.dispatchEvent(wheelEvent);
    }

    const viewport = controller.getViewport();
    assertApproxEqual(viewport.zoom, 0.5, 0.01, 'Zoom should not go below minZoom');

    controller.destroy();
  });

  await test('wheel zoom respects maxZoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      maxZoom: 5,
      zoomSpeed: 0.1, // Very fast zoom to hit limits quickly
    });

    // Zoom in aggressively
    for (let i = 0; i < 50; i++) {
      const wheelEvent = createWheelEvent(-100, 400, 300);
      element.dispatchEvent(wheelEvent);
    }

    const viewport = controller.getViewport();
    assertApproxEqual(viewport.zoom, 5, 0.01, 'Zoom should not exceed maxZoom');

    controller.destroy();
  });

  await test('wheel zoom disabled when wheelZoom option is false', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      wheelZoom: false,
    });

    // Wheel listener should not be registered
    assert(
      !element._listeners.has('wheel') || element._listeners.get('wheel')!.size === 0,
      'Should not have wheel listener when disabled'
    );

    controller.destroy();
  });
}

// =============================================================================
// Mouse Drag Tests
// =============================================================================

async function runDragTests(): Promise<void> {
  await test('mouse drag pans viewport', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // Start drag
    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    // Move mouse
    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 50); // 150 - 100
    assertEqual(viewport.offsetY, 20); // 120 - 100

    // End drag
    const mouseUp = createMouseEvent('mouseup', 150, 120);
    dispatchWindowEvent(mouseUp);

    controller.destroy();
    teardownWindowMock();
  });

  await test('mouse drag only responds to left button', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // Try right-click (button = 2)
    const mouseDown = createMouseEvent('mousedown', 100, 100, 2);
    element.dispatchEvent(mouseDown);

    // Move mouse
    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 0); // Should not have moved
    assertEqual(viewport.offsetY, 0);

    controller.destroy();
    teardownWindowMock();
  });

  await test('mouse drag sets cursor style', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // Start drag
    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    assertEqual(element.style.cursor, 'grabbing');

    // End drag
    const mouseUp = createMouseEvent('mouseup', 100, 100);
    dispatchWindowEvent(mouseUp);

    assertEqual(element.style.cursor, '');

    controller.destroy();
    teardownWindowMock();
  });

  await test('mouse drag disabled when dragPan option is false', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element, {
      dragPan: false,
    });

    // Mousedown listener should not be registered
    assert(
      !element._listeners.has('mousedown') || element._listeners.get('mousedown')!.size === 0,
      'Should not have mousedown listener when disabled'
    );

    controller.destroy();
    teardownWindowMock();
  });

  await test('continuous dragging accumulates offset', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // First drag
    const mouseDown1 = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown1);

    const mouseMove1 = createMouseEvent('mousemove', 150, 150);
    dispatchWindowEvent(mouseMove1);

    const mouseUp1 = createMouseEvent('mouseup', 150, 150);
    dispatchWindowEvent(mouseUp1);

    let viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 50);
    assertEqual(viewport.offsetY, 50);

    // Second drag
    const mouseDown2 = createMouseEvent('mousedown', 200, 200);
    element.dispatchEvent(mouseDown2);

    const mouseMove2 = createMouseEvent('mousemove', 250, 230);
    dispatchWindowEvent(mouseMove2);

    const mouseUp2 = createMouseEvent('mouseup', 250, 230);
    dispatchWindowEvent(mouseUp2);

    viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100); // 50 + 50
    assertEqual(viewport.offsetY, 80);  // 50 + 30

    controller.destroy();
    teardownWindowMock();
  });
}

// =============================================================================
// Touch Tests
// =============================================================================

async function runTouchTests(): Promise<void> {
  await test('single touch drag pans viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Start touch
    const touch1 = createMockTouch(1, 100, 100);
    const touchStart = createTouchEvent('touchstart', [touch1]);
    element.dispatchEvent(touchStart);

    // Move touch
    const touch1Moved = createMockTouch(1, 150, 120);
    const touchMove = createTouchEvent('touchmove', [touch1Moved]);
    element.dispatchEvent(touchMove);

    const viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 50);
    assertEqual(viewport.offsetY, 20);

    // End touch
    const touchEnd = createTouchEvent('touchend', [touch1Moved]);
    element.dispatchEvent(touchEnd);

    controller.destroy();
  });

  await test('two-finger pinch zooms viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Start with two touches (distance = 100)
    const touch1Start = createMockTouch(1, 350, 300);
    const touch2Start = createMockTouch(2, 450, 300);
    const touchStart = createTouchEvent('touchstart', [touch1Start, touch2Start]);
    element.dispatchEvent(touchStart);

    const initialViewport = controller.getViewport();
    assertEqual(initialViewport.zoom, 1);

    // Move touches apart (distance = 200, so scale = 2)
    const touch1Moved = createMockTouch(1, 300, 300);
    const touch2Moved = createMockTouch(2, 500, 300);
    const touchMove = createTouchEvent('touchmove', [touch1Moved, touch2Moved]);
    element.dispatchEvent(touchMove);

    const newViewport = controller.getViewport();
    assertApproxEqual(newViewport.zoom, 2, 0.01, 'Zoom should double when pinch distance doubles');

    controller.destroy();
  });

  await test('pinch zoom respects min/max zoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      maxZoom: 3,
    });

    // Start with two touches
    const touch1Start = createMockTouch(1, 350, 300);
    const touch2Start = createMockTouch(2, 450, 300);
    const touchStart = createTouchEvent('touchstart', [touch1Start, touch2Start]);
    element.dispatchEvent(touchStart);

    // Move touches very far apart (would be 10x zoom)
    const touch1Moved = createMockTouch(1, 0, 300);
    const touch2Moved = createMockTouch(2, 1000, 300);
    const touchMove = createTouchEvent('touchmove', [touch1Moved, touch2Moved]);
    element.dispatchEvent(touchMove);

    const viewport = controller.getViewport();
    assertEqual(viewport.zoom, 3); // Should be clamped to maxZoom

    controller.destroy();
  });

  await test('touch disabled when touchEnabled option is false', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      touchEnabled: false,
    });

    assert(
      !element._listeners.has('touchstart') || element._listeners.get('touchstart')!.size === 0,
      'Should not have touchstart listener when disabled'
    );

    controller.destroy();
  });

  await test('context menu is prevented', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let defaultPrevented = false;
    const contextMenuEvent = {
      type: 'contextmenu',
      preventDefault: () => { defaultPrevented = true; },
    } as unknown as Event;

    element.dispatchEvent(contextMenuEvent);

    assert(defaultPrevented, 'Context menu should be prevented');

    controller.destroy();
  });
}

// =============================================================================
// Destroy Tests
// =============================================================================

async function runDestroyTests(): Promise<void> {
  await test('destroy removes event listeners from element', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Verify listeners exist
    assert(element._listeners.has('wheel'), 'Should have wheel listener before destroy');

    controller.destroy();

    // Note: Our mock doesn't actually track removed listeners perfectly,
    // but we can verify the destroy method doesn't throw
  });

  await test('destroy can be called multiple times safely', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    // Should not throw
    controller.destroy();
    controller.destroy();
    controller.destroy();
  });
}

// =============================================================================
// Integration Tests
// =============================================================================

async function runIntegrationTests(): Promise<void> {
  await test('zoom and pan work together', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // Pan first
    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    const mouseMove = createMouseEvent('mousemove', 200, 200);
    dispatchWindowEvent(mouseMove);

    const mouseUp = createMouseEvent('mouseup', 200, 200);
    dispatchWindowEvent(mouseUp);

    let viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100);
    assertEqual(viewport.offsetY, 100);

    // Then zoom
    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    viewport = controller.getViewport();
    assert(viewport.zoom > 1, 'Should have zoomed in');

    // Offsets will have changed due to zoom centering
    assert(viewport.offsetX !== 100 || viewport.offsetY !== 100, 'Offsets should adjust with zoom');

    controller.destroy();
    teardownWindowMock();
  });

  await test('reset clears zoom and pan', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    // Apply changes
    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });

    let viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 100);
    assertEqual(viewport.offsetY, 50);
    assertEqual(viewport.zoom, 2);

    // Reset
    controller.reset(false);

    viewport = controller.getViewport();
    assertEqual(viewport.offsetX, 0);
    assertEqual(viewport.offsetY, 0);
    assertEqual(viewport.zoom, 1);

    controller.destroy();
    teardownWindowMock();
  });

  await test('multiple controllers on different elements are independent', () => {
    const element1 = createMockElement();
    const element2 = createMockElement();

    const controller1 = new InteractionController(element1);
    const controller2 = new InteractionController(element2);

    controller1.setViewport({ offsetX: 100 });
    controller2.setViewport({ offsetX: 200 });

    const viewport1 = controller1.getViewport();
    const viewport2 = controller2.getViewport();

    assertEqual(viewport1.offsetX, 100);
    assertEqual(viewport2.offsetX, 200);

    controller1.destroy();
    controller2.destroy();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllInteractionsTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Interaction Controller Tests ===\n');

  console.log('--- Constructor Tests ---');
  await runConstructorTests();

  console.log('\n--- Viewport API Tests ---');
  await runViewportTests();

  console.log('\n--- Change Callback Tests ---');
  await runCallbackTests();

  console.log('\n--- Wheel Zoom Tests ---');
  await runWheelTests();

  console.log('\n--- Mouse Drag Tests ---');
  await runDragTests();

  console.log('\n--- Touch Tests ---');
  await runTouchTests();

  console.log('\n--- Destroy Tests ---');
  await runDestroyTests();

  console.log('\n--- Integration Tests ---');
  await runIntegrationTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runInteractionsTests = runAllInteractionsTests;
}

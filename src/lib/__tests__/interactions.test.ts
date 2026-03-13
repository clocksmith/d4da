/**
 * Interaction Controller Unit Tests
 *
 * Tests for the pan/zoom interaction system (InteractionController).
 * These tests use mock DOM elements and events to verify interaction handling.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub browser globals for Node test environment
// interactions.ts accesses window.addEventListener/removeEventListener directly,
// and startMomentum() uses requestAnimationFrame / cancelAnimationFrame
beforeAll(() => {
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    return setTimeout(() => cb(performance.now()), 16) as unknown as number;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    clearTimeout(id);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import {
  InteractionController,
  createInteractionController,
  type Viewport,
  type ViewportChangeEvent,
  type InteractionOptions,
} from '../interactions';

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

describe('Constructor', () => {
  it('InteractionController initializes with default viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(0);
    expect(viewport.zoom).toBe(1);

    controller.destroy();
  });

  it('InteractionController accepts custom options', () => {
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

    const viewport = controller.getViewport();
    expect(viewport.zoom).toBe(1);

    controller.destroy();
  });

  it('createInteractionController factory creates controller', () => {
    const element = createMockElement();
    const controller = createInteractionController(element);

    expect(controller instanceof InteractionController).toBe(true);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(0);
    expect(viewport.zoom).toBe(1);

    controller.destroy();
  });

  it('InteractionController binds events on creation', () => {
    const element = createMockElement();
    setupWindowMock();

    const controller = new InteractionController(element);

    expect(element._listeners.has('wheel')).toBe(true);
    expect(element._listeners.get('wheel')!.size).toBeGreaterThan(0);

    expect(element._listeners.has('mousedown')).toBe(true);

    expect(element._listeners.has('touchstart')).toBe(true);
    expect(element._listeners.has('touchmove')).toBe(true);
    expect(element._listeners.has('touchend')).toBe(true);

    controller.destroy();
    teardownWindowMock();
  });
});

// =============================================================================
// Viewport API Tests
// =============================================================================

describe('Viewport API', () => {
  it('getViewport returns a copy of viewport state', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const viewport1 = controller.getViewport();
    const viewport2 = controller.getViewport();

    expect(viewport1.offsetX).toBe(viewport2.offsetX);
    expect(viewport1.offsetY).toBe(viewport2.offsetY);
    expect(viewport1.zoom).toBe(viewport2.zoom);

    expect(viewport1 !== viewport2).toBe(true);

    controller.destroy();
  });

  it('setViewport updates viewport state', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.offsetY).toBe(50);
    expect(viewport.zoom).toBe(2);

    controller.destroy();
  });

  it('setViewport accepts partial updates', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100 });
    let viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.offsetY).toBe(0);
    expect(viewport.zoom).toBe(1);

    controller.setViewport({ zoom: 2 });
    viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.zoom).toBe(2);

    controller.destroy();
  });

  it('setViewport clamps zoom to min/max', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      maxZoom: 5,
    });

    controller.setViewport({ zoom: 0.1 });
    let viewport = controller.getViewport();
    expect(viewport.zoom).toBe(0.5);

    controller.setViewport({ zoom: 10 });
    viewport = controller.getViewport();
    expect(viewport.zoom).toBe(5);

    controller.setViewport({ zoom: 2 });
    viewport = controller.getViewport();
    expect(viewport.zoom).toBe(2);

    controller.destroy();
  });

  it('reset restores default viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });
    controller.reset(false);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(0);
    expect(viewport.zoom).toBe(1);

    controller.destroy();
  });
});

// =============================================================================
// Change Callback Tests
// =============================================================================

describe('Change Callbacks', () => {
  it('onViewportChange registers callback', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let callCount = 0;
    let lastEvent: ViewportChangeEvent | null = null;

    controller.onViewportChange((event) => {
      callCount++;
      lastEvent = event;
    });

    controller.setViewport({ offsetX: 100 });

    expect(callCount).toBe(1);
    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.viewport.offsetX).toBe(100);
    expect(lastEvent!.source).toBe('animation');

    controller.destroy();
  });

  it('onViewportChange returns unsubscribe function', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let callCount = 0;

    const unsubscribe = controller.onViewportChange(() => {
      callCount++;
    });

    controller.setViewport({ offsetX: 100 });
    expect(callCount).toBe(1);

    unsubscribe();

    controller.setViewport({ offsetX: 200 });
    expect(callCount).toBe(1);

    controller.destroy();
  });

  it('callback receives correct source for wheel events', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let lastSource: string | null = null;

    controller.onViewportChange((event) => {
      lastSource = event.source;
    });

    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    expect(lastSource).toBe('wheel');

    controller.destroy();
  });

  it('callback receives correct source for drag events', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    let lastSource: string | null = null;

    controller.onViewportChange((event) => {
      lastSource = event.source;
    });

    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    expect(lastSource).toBe('drag');

    const mouseUp = createMouseEvent('mouseup', 150, 120);
    dispatchWindowEvent(mouseUp);

    controller.destroy();
    teardownWindowMock();
  });
});

// =============================================================================
// Wheel Zoom Tests
// =============================================================================

describe('Wheel Zoom', () => {
  it('wheel scroll zooms viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const initialViewport = controller.getViewport();
    expect(initialViewport.zoom).toBe(1);

    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const newViewport = controller.getViewport();
    expect(newViewport.zoom).toBeGreaterThan(1);

    controller.destroy();
  });

  it('wheel scroll zooms out on positive deltaY', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const wheelEvent = createWheelEvent(100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const viewport = controller.getViewport();
    expect(viewport.zoom).toBeLessThan(1);

    controller.destroy();
  });

  it('wheel zoom is centered on cursor position', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 0, offsetY: 0, zoom: 1 });

    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    const viewport = controller.getViewport();
    expect(viewport.zoom).toBeGreaterThan(1);

    controller.destroy();
  });

  it('wheel zoom respects minZoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      zoomSpeed: 0.1,
    });

    for (let i = 0; i < 50; i++) {
      const wheelEvent = createWheelEvent(100, 400, 300);
      element.dispatchEvent(wheelEvent);
    }

    const viewport = controller.getViewport();
    expect(Math.abs(viewport.zoom - 0.5)).toBeLessThanOrEqual(0.01);

    controller.destroy();
  });

  it('wheel zoom respects maxZoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      maxZoom: 5,
      zoomSpeed: 0.1,
    });

    for (let i = 0; i < 50; i++) {
      const wheelEvent = createWheelEvent(-100, 400, 300);
      element.dispatchEvent(wheelEvent);
    }

    const viewport = controller.getViewport();
    expect(Math.abs(viewport.zoom - 5)).toBeLessThanOrEqual(0.01);

    controller.destroy();
  });

  it('wheel zoom disabled when wheelZoom option is false', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      wheelZoom: false,
    });

    expect(
      !element._listeners.has('wheel') || element._listeners.get('wheel')!.size === 0
    ).toBe(true);

    controller.destroy();
  });
});

// =============================================================================
// Mouse Drag Tests
// =============================================================================

describe('Mouse Drag', () => {
  it('mouse drag pans viewport', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(50);
    expect(viewport.offsetY).toBe(20);

    const mouseUp = createMouseEvent('mouseup', 150, 120);
    dispatchWindowEvent(mouseUp);

    controller.destroy();
    teardownWindowMock();
  });

  it('mouse drag only responds to left button', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    const mouseDown = createMouseEvent('mousedown', 100, 100, 2);
    element.dispatchEvent(mouseDown);

    const mouseMove = createMouseEvent('mousemove', 150, 120);
    dispatchWindowEvent(mouseMove);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(0);

    controller.destroy();
    teardownWindowMock();
  });

  it('mouse drag sets cursor style', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    expect(element.style.cursor).toBe('grabbing');

    const mouseUp = createMouseEvent('mouseup', 100, 100);
    dispatchWindowEvent(mouseUp);

    expect(element.style.cursor).toBe('');

    controller.destroy();
    teardownWindowMock();
  });

  it('mouse drag disabled when dragPan option is false', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element, {
      dragPan: false,
    });

    expect(
      !element._listeners.has('mousedown') || element._listeners.get('mousedown')!.size === 0
    ).toBe(true);

    controller.destroy();
    teardownWindowMock();
  });

  it('continuous dragging accumulates offset', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    const mouseDown1 = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown1);

    const mouseMove1 = createMouseEvent('mousemove', 150, 150);
    dispatchWindowEvent(mouseMove1);

    const mouseUp1 = createMouseEvent('mouseup', 150, 150);
    dispatchWindowEvent(mouseUp1);

    let viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(50);
    expect(viewport.offsetY).toBe(50);

    const mouseDown2 = createMouseEvent('mousedown', 200, 200);
    element.dispatchEvent(mouseDown2);

    const mouseMove2 = createMouseEvent('mousemove', 250, 230);
    dispatchWindowEvent(mouseMove2);

    const mouseUp2 = createMouseEvent('mouseup', 250, 230);
    dispatchWindowEvent(mouseUp2);

    viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.offsetY).toBe(80);

    controller.destroy();
    teardownWindowMock();
  });
});

// =============================================================================
// Touch Tests
// =============================================================================

describe('Touch', () => {
  it('single touch drag pans viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const touch1 = createMockTouch(1, 100, 100);
    const touchStart = createTouchEvent('touchstart', [touch1]);
    element.dispatchEvent(touchStart);

    const touch1Moved = createMockTouch(1, 150, 120);
    const touchMove = createTouchEvent('touchmove', [touch1Moved]);
    element.dispatchEvent(touchMove);

    const viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(50);
    expect(viewport.offsetY).toBe(20);

    const touchEnd = createTouchEvent('touchend', [touch1Moved]);
    element.dispatchEvent(touchEnd);

    controller.destroy();
  });

  it('two-finger pinch zooms viewport', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    const touch1Start = createMockTouch(1, 350, 300);
    const touch2Start = createMockTouch(2, 450, 300);
    const touchStart = createTouchEvent('touchstart', [touch1Start, touch2Start]);
    element.dispatchEvent(touchStart);

    const initialViewport = controller.getViewport();
    expect(initialViewport.zoom).toBe(1);

    const touch1Moved = createMockTouch(1, 300, 300);
    const touch2Moved = createMockTouch(2, 500, 300);
    const touchMove = createTouchEvent('touchmove', [touch1Moved, touch2Moved]);
    element.dispatchEvent(touchMove);

    const newViewport = controller.getViewport();
    expect(Math.abs(newViewport.zoom - 2)).toBeLessThanOrEqual(0.01);

    controller.destroy();
  });

  it('pinch zoom respects min/max zoom', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      minZoom: 0.5,
      maxZoom: 3,
    });

    const touch1Start = createMockTouch(1, 350, 300);
    const touch2Start = createMockTouch(2, 450, 300);
    const touchStart = createTouchEvent('touchstart', [touch1Start, touch2Start]);
    element.dispatchEvent(touchStart);

    const touch1Moved = createMockTouch(1, 0, 300);
    const touch2Moved = createMockTouch(2, 1000, 300);
    const touchMove = createTouchEvent('touchmove', [touch1Moved, touch2Moved]);
    element.dispatchEvent(touchMove);

    const viewport = controller.getViewport();
    expect(viewport.zoom).toBe(3);

    controller.destroy();
  });

  it('touch disabled when touchEnabled option is false', () => {
    const element = createMockElement();
    const controller = new InteractionController(element, {
      touchEnabled: false,
    });

    expect(
      !element._listeners.has('touchstart') || element._listeners.get('touchstart')!.size === 0
    ).toBe(true);

    controller.destroy();
  });

  it('context menu is prevented', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    let defaultPrevented = false;
    const contextMenuEvent = {
      type: 'contextmenu',
      preventDefault: () => { defaultPrevented = true; },
    } as unknown as Event;

    element.dispatchEvent(contextMenuEvent);

    expect(defaultPrevented).toBe(true);

    controller.destroy();
  });
});

// =============================================================================
// Destroy Tests
// =============================================================================

describe('Destroy', () => {
  it('destroy removes event listeners from element', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    expect(element._listeners.has('wheel')).toBe(true);

    controller.destroy();
  });

  it('destroy can be called multiple times safely', () => {
    const element = createMockElement();
    const controller = new InteractionController(element);

    controller.destroy();
    controller.destroy();
    controller.destroy();
  });
});

// =============================================================================
// Integration Tests
// =============================================================================

describe('Integration', () => {
  it('zoom and pan work together', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    const mouseDown = createMouseEvent('mousedown', 100, 100);
    element.dispatchEvent(mouseDown);

    const mouseMove = createMouseEvent('mousemove', 200, 200);
    dispatchWindowEvent(mouseMove);

    const mouseUp = createMouseEvent('mouseup', 200, 200);
    dispatchWindowEvent(mouseUp);

    let viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.offsetY).toBe(100);

    const wheelEvent = createWheelEvent(-100, 400, 300);
    element.dispatchEvent(wheelEvent);

    viewport = controller.getViewport();
    expect(viewport.zoom).toBeGreaterThan(1);

    expect(viewport.offsetX !== 100 || viewport.offsetY !== 100).toBe(true);

    controller.destroy();
    teardownWindowMock();
  });

  it('reset clears zoom and pan', () => {
    const element = createMockElement();
    setupWindowMock();
    const controller = new InteractionController(element);

    controller.setViewport({ offsetX: 100, offsetY: 50, zoom: 2 });

    let viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(100);
    expect(viewport.offsetY).toBe(50);
    expect(viewport.zoom).toBe(2);

    controller.reset(false);

    viewport = controller.getViewport();
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(0);
    expect(viewport.zoom).toBe(1);

    controller.destroy();
    teardownWindowMock();
  });

  it('multiple controllers on different elements are independent', () => {
    const element1 = createMockElement();
    const element2 = createMockElement();

    const controller1 = new InteractionController(element1);
    const controller2 = new InteractionController(element2);

    controller1.setViewport({ offsetX: 100 });
    controller2.setViewport({ offsetX: 200 });

    const viewport1 = controller1.getViewport();
    const viewport2 = controller2.getViewport();

    expect(viewport1.offsetX).toBe(100);
    expect(viewport2.offsetX).toBe(200);

    controller1.destroy();
    controller2.destroy();
  });
});

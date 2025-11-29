/**
 * Pan/Zoom Interaction System
 *
 * Provides smooth, hardware-accelerated interactions for time-series visualization:
 * - Mouse wheel zoom (centered on cursor)
 * - Mouse drag pan
 * - Touch pinch-to-zoom
 * - Touch drag pan
 * - Momentum scrolling
 * - Smooth animations via requestAnimationFrame
 *
 * @see TODO.md Section 1.5 "Implement pan/zoom interactions"
 */

// =============================================================================
// Types
// =============================================================================

/** Current viewport state. */
export interface Viewport {
  /** X offset in pixels (positive = panned right). */
  offsetX: number;
  /** Y offset in pixels (positive = panned down). */
  offsetY: number;
  /** Zoom level (1.0 = 100%, 2.0 = 200%). */
  zoom: number;
}

/** Viewport change event. */
export interface ViewportChangeEvent {
  viewport: Viewport;
  source: 'wheel' | 'drag' | 'pinch' | 'momentum' | 'animation';
}

/** Interaction options. */
export interface InteractionOptions {
  /** Enable wheel zoom. Default: true. */
  wheelZoom?: boolean;
  /** Enable drag pan. Default: true. */
  dragPan?: boolean;
  /** Enable touch gestures. Default: true. */
  touchEnabled?: boolean;
  /** Enable momentum scrolling. Default: true. */
  momentum?: boolean;
  /** Minimum zoom level. Default: 0.1 (10%). */
  minZoom?: number;
  /** Maximum zoom level. Default: 100 (10000%). */
  maxZoom?: number;
  /** Zoom speed factor. Default: 0.001. */
  zoomSpeed?: number;
  /** Momentum friction (0-1). Default: 0.95. */
  friction?: number;
  /** Animation duration in ms. Default: 300. */
  animationDuration?: number;
}

/** Touch point for gesture tracking. */
interface TouchPoint {
  id: number;
  x: number;
  y: number;
}

// =============================================================================
// InteractionController
// =============================================================================

/**
 * Manages pan/zoom interactions for a canvas element.
 */
export class InteractionController {
  private readonly element: HTMLElement;
  private readonly options: Required<InteractionOptions>;

  // State
  private viewport: Viewport = { offsetX: 0, offsetY: 0, zoom: 1 };
  private isDragging = false;
  private dragStart = { x: 0, y: 0 };
  private dragViewportStart = { x: 0, y: 0 };

  // Momentum
  private velocity = { x: 0, y: 0 };
  private lastDragTime = 0;
  private lastDragPos = { x: 0, y: 0 };
  private momentumFrame: number | null = null;

  // Touch
  private activeTouches: Map<number, TouchPoint> = new Map();
  private initialPinchDistance = 0;
  private initialPinchZoom = 1;
  private pinchCenter = { x: 0, y: 0 };

  // Animation
  private animationFrame: number | null = null;

  // Callbacks
  private onChange: ((event: ViewportChangeEvent) => void) | null = null;

  constructor(element: HTMLElement, options: InteractionOptions = {}) {
    this.element = element;
    this.options = {
      wheelZoom: options.wheelZoom ?? true,
      dragPan: options.dragPan ?? true,
      touchEnabled: options.touchEnabled ?? true,
      momentum: options.momentum ?? true,
      minZoom: options.minZoom ?? 0.1,
      maxZoom: options.maxZoom ?? 100,
      zoomSpeed: options.zoomSpeed ?? 0.001,
      friction: options.friction ?? 0.95,
      animationDuration: options.animationDuration ?? 300,
    };

    this.bindEvents();
  }

  // ===========================================================================
  // Public API
  // ===========================================================================

  /** Get current viewport. */
  getViewport(): Readonly<Viewport> {
    return { ...this.viewport };
  }

  /** Set viewport directly. */
  setViewport(viewport: Partial<Viewport>, animate = false): void {
    const target = {
      offsetX: viewport.offsetX ?? this.viewport.offsetX,
      offsetY: viewport.offsetY ?? this.viewport.offsetY,
      zoom: this.clampZoom(viewport.zoom ?? this.viewport.zoom),
    };

    if (animate) {
      this.animateTo(target);
    } else {
      this.viewport = target;
      this.emitChange('animation');
    }
  }

  /** Reset viewport to initial state. */
  reset(animate = true): void {
    this.setViewport({ offsetX: 0, offsetY: 0, zoom: 1 }, animate);
  }

  /** Subscribe to viewport changes. */
  onViewportChange(callback: (event: ViewportChangeEvent) => void): () => void {
    this.onChange = callback;
    return () => {
      this.onChange = null;
    };
  }

  /** Clean up event listeners. */
  destroy(): void {
    this.unbindEvents();
    if (this.momentumFrame) cancelAnimationFrame(this.momentumFrame);
    if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
  }

  // ===========================================================================
  // Event Binding
  // ===========================================================================

  private bindEvents(): void {
    // Mouse events
    if (this.options.wheelZoom) {
      this.element.addEventListener('wheel', this.handleWheel, { passive: false });
    }
    if (this.options.dragPan) {
      this.element.addEventListener('mousedown', this.handleMouseDown);
      window.addEventListener('mousemove', this.handleMouseMove);
      window.addEventListener('mouseup', this.handleMouseUp);
    }

    // Touch events
    if (this.options.touchEnabled) {
      this.element.addEventListener('touchstart', this.handleTouchStart, { passive: false });
      this.element.addEventListener('touchmove', this.handleTouchMove, { passive: false });
      this.element.addEventListener('touchend', this.handleTouchEnd);
      this.element.addEventListener('touchcancel', this.handleTouchEnd);
    }

    // Prevent context menu on long press
    this.element.addEventListener('contextmenu', this.handleContextMenu);
  }

  private unbindEvents(): void {
    this.element.removeEventListener('wheel', this.handleWheel);
    this.element.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.element.removeEventListener('touchstart', this.handleTouchStart);
    this.element.removeEventListener('touchmove', this.handleTouchMove);
    this.element.removeEventListener('touchend', this.handleTouchEnd);
    this.element.removeEventListener('touchcancel', this.handleTouchEnd);
    this.element.removeEventListener('contextmenu', this.handleContextMenu);
  }

  // ===========================================================================
  // Mouse Handlers
  // ===========================================================================

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();

    const rect = this.element.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    // Calculate zoom delta (normalize across browsers)
    const delta = -e.deltaY * this.options.zoomSpeed;
    const newZoom = this.clampZoom(this.viewport.zoom * (1 + delta));
    const zoomFactor = newZoom / this.viewport.zoom;

    // Zoom centered on cursor
    this.viewport = {
      offsetX: cursorX - (cursorX - this.viewport.offsetX) * zoomFactor,
      offsetY: cursorY - (cursorY - this.viewport.offsetY) * zoomFactor,
      zoom: newZoom,
    };

    this.emitChange('wheel');
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return; // Left button only

    this.isDragging = true;
    this.dragStart = { x: e.clientX, y: e.clientY };
    this.dragViewportStart = { x: this.viewport.offsetX, y: this.viewport.offsetY };
    this.lastDragPos = { x: e.clientX, y: e.clientY };
    this.lastDragTime = performance.now();
    this.velocity = { x: 0, y: 0 };

    // Stop momentum
    if (this.momentumFrame) {
      cancelAnimationFrame(this.momentumFrame);
      this.momentumFrame = null;
    }

    this.element.style.cursor = 'grabbing';
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.isDragging) return;

    const dx = e.clientX - this.dragStart.x;
    const dy = e.clientY - this.dragStart.y;

    this.viewport = {
      ...this.viewport,
      offsetX: this.dragViewportStart.x + dx,
      offsetY: this.dragViewportStart.y + dy,
    };

    // Track velocity for momentum
    const now = performance.now();
    const dt = now - this.lastDragTime;
    if (dt > 0) {
      this.velocity = {
        x: (e.clientX - this.lastDragPos.x) / dt * 16, // Normalize to ~60fps
        y: (e.clientY - this.lastDragPos.y) / dt * 16,
      };
    }
    this.lastDragPos = { x: e.clientX, y: e.clientY };
    this.lastDragTime = now;

    this.emitChange('drag');
  };

  private handleMouseUp = (): void => {
    if (!this.isDragging) return;

    this.isDragging = false;
    this.element.style.cursor = '';

    // Start momentum if enabled and velocity is significant
    if (this.options.momentum && (Math.abs(this.velocity.x) > 0.5 || Math.abs(this.velocity.y) > 0.5)) {
      this.startMomentum();
    }
  };

  // ===========================================================================
  // Touch Handlers
  // ===========================================================================

  private handleTouchStart = (e: TouchEvent): void => {
    e.preventDefault();

    // Track all touches
    for (const touch of Array.from(e.changedTouches)) {
      this.activeTouches.set(touch.identifier, {
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
      });
    }

    if (this.activeTouches.size === 1) {
      // Single touch: prepare for pan
      const touchResult = this.activeTouches.values().next();
      if (touchResult.done || !touchResult.value) return;
      const touch = touchResult.value;
      this.isDragging = true;
      this.dragStart = { x: touch.x, y: touch.y };
      this.dragViewportStart = { x: this.viewport.offsetX, y: this.viewport.offsetY };
      this.lastDragPos = { x: touch.x, y: touch.y };
      this.lastDragTime = performance.now();
      this.velocity = { x: 0, y: 0 };

      if (this.momentumFrame) {
        cancelAnimationFrame(this.momentumFrame);
        this.momentumFrame = null;
      }
    } else if (this.activeTouches.size === 2) {
      // Two touches: prepare for pinch
      this.isDragging = false;
      const touches = Array.from(this.activeTouches.values());
      this.initialPinchDistance = this.getTouchDistance(touches[0], touches[1]);
      this.initialPinchZoom = this.viewport.zoom;
      this.pinchCenter = this.getTouchCenter(touches[0], touches[1]);
    }
  };

  private handleTouchMove = (e: TouchEvent): void => {
    e.preventDefault();

    // Update touch positions
    for (const touch of Array.from(e.changedTouches)) {
      const existing = this.activeTouches.get(touch.identifier);
      if (existing) {
        existing.x = touch.clientX;
        existing.y = touch.clientY;
      }
    }

    if (this.activeTouches.size === 1 && this.isDragging) {
      // Single touch pan
      const touchResult = this.activeTouches.values().next();
      if (touchResult.done || !touchResult.value) return;
      const touch = touchResult.value;
      const dx = touch.x - this.dragStart.x;
      const dy = touch.y - this.dragStart.y;

      this.viewport = {
        ...this.viewport,
        offsetX: this.dragViewportStart.x + dx,
        offsetY: this.dragViewportStart.y + dy,
      };

      // Track velocity
      const now = performance.now();
      const dt = now - this.lastDragTime;
      if (dt > 0) {
        this.velocity = {
          x: (touch.x - this.lastDragPos.x) / dt * 16,
          y: (touch.y - this.lastDragPos.y) / dt * 16,
        };
      }
      this.lastDragPos = { x: touch.x, y: touch.y };
      this.lastDragTime = now;

      this.emitChange('drag');
    } else if (this.activeTouches.size === 2) {
      // Pinch zoom
      const touches = Array.from(this.activeTouches.values());
      const distance = this.getTouchDistance(touches[0], touches[1]);
      const center = this.getTouchCenter(touches[0], touches[1]);

      const scale = distance / this.initialPinchDistance;
      const newZoom = this.clampZoom(this.initialPinchZoom * scale);
      const zoomFactor = newZoom / this.viewport.zoom;

      // Zoom centered on pinch
      const rect = this.element.getBoundingClientRect();
      const cx = center.x - rect.left;
      const cy = center.y - rect.top;

      this.viewport = {
        offsetX: cx - (cx - this.viewport.offsetX) * zoomFactor,
        offsetY: cy - (cy - this.viewport.offsetY) * zoomFactor,
        zoom: newZoom,
      };

      this.emitChange('pinch');
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    for (const touch of Array.from(e.changedTouches)) {
      this.activeTouches.delete(touch.identifier);
    }

    if (this.activeTouches.size === 0 && this.isDragging) {
      this.isDragging = false;

      // Start momentum
      if (this.options.momentum && (Math.abs(this.velocity.x) > 0.5 || Math.abs(this.velocity.y) > 0.5)) {
        this.startMomentum();
      }
    } else if (this.activeTouches.size === 1) {
      // Transition from pinch to pan
      const touchResult = this.activeTouches.values().next();
      if (touchResult.done || !touchResult.value) return;
      const touch = touchResult.value;
      this.isDragging = true;
      this.dragStart = { x: touch.x, y: touch.y };
      this.dragViewportStart = { x: this.viewport.offsetX, y: this.viewport.offsetY };
    }
  };

  private handleContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  // ===========================================================================
  // Touch Helpers
  // ===========================================================================

  private getTouchDistance(a: TouchPoint, b: TouchPoint): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private getTouchCenter(a: TouchPoint, b: TouchPoint): { x: number; y: number } {
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  }

  // ===========================================================================
  // Momentum
  // ===========================================================================

  private startMomentum(): void {
    const tick = () => {
      this.velocity.x *= this.options.friction;
      this.velocity.y *= this.options.friction;

      if (Math.abs(this.velocity.x) < 0.1 && Math.abs(this.velocity.y) < 0.1) {
        this.momentumFrame = null;
        return;
      }

      this.viewport = {
        ...this.viewport,
        offsetX: this.viewport.offsetX + this.velocity.x,
        offsetY: this.viewport.offsetY + this.velocity.y,
      };

      this.emitChange('momentum');
      this.momentumFrame = requestAnimationFrame(tick);
    };

    this.momentumFrame = requestAnimationFrame(tick);
  }

  // ===========================================================================
  // Animation
  // ===========================================================================

  private animateTo(target: Viewport): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
    }

    const start = { ...this.viewport };
    const startTime = performance.now();
    const duration = this.options.animationDuration;

    const tick = () => {
      const elapsed = performance.now() - startTime;
      const t = Math.min(1, elapsed / duration);

      // Ease out cubic
      const ease = 1 - Math.pow(1 - t, 3);

      this.viewport = {
        offsetX: start.offsetX + (target.offsetX - start.offsetX) * ease,
        offsetY: start.offsetY + (target.offsetY - start.offsetY) * ease,
        zoom: start.zoom + (target.zoom - start.zoom) * ease,
      };

      this.emitChange('animation');

      if (t < 1) {
        this.animationFrame = requestAnimationFrame(tick);
      } else {
        this.animationFrame = null;
      }
    };

    this.animationFrame = requestAnimationFrame(tick);
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private clampZoom(zoom: number): number {
    return Math.max(this.options.minZoom, Math.min(this.options.maxZoom, zoom));
  }

  private emitChange(source: ViewportChangeEvent['source']): void {
    if (this.onChange) {
      this.onChange({ viewport: { ...this.viewport }, source });
    }
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create an interaction controller for an element.
 */
export function createInteractionController(
  element: HTMLElement,
  options?: InteractionOptions
): InteractionController {
  return new InteractionController(element, options);
}

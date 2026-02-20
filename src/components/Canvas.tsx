import { useRef, useEffect, useCallback } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { Governor } from '../platform/governor';
import { drawSeriesPath2D, type TransitionState } from '../lib/renderer';
import { InteractionController, type Viewport, type ViewportChangeEvent } from '../lib/interactions';

interface Props {
  width: number;
  height: number;
  timestamps: Float64Array;
  values: Float64Array;
  color?: string;
  /** Called when viewport changes. */
  onViewportChange?: (viewport: Viewport) => void;
  /** Initial viewport state. */
  initialViewport?: Partial<Viewport>;
  /** Transition animation state for drop/rise effect. */
  transition?: TransitionState;
  /** Show debug HUD (LOD, zoom, and indicator bar). */
  showHUD?: boolean;
}

export const TimeSeriesCanvas: FunctionComponent<Props> = ({
  width,
  height,
  timestamps,
  values,
  color = '#00ff41',
  onViewportChange,
  initialViewport,
  transition,
  showHUD = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const governorRef = useRef(new Governor());
  const controllerRef = useRef<InteractionController | null>(null);
  const viewportRef = useRef<Viewport>({
    offsetX: initialViewport?.offsetX ?? 0,
    offsetY: initialViewport?.offsetY ?? 0,
    zoom: initialViewport?.zoom ?? 1,
  });

  // Handle viewport changes from interaction controller
  const handleViewportChange = useCallback((event: ViewportChangeEvent) => {
    viewportRef.current = event.viewport;
    onViewportChange?.(event.viewport);
  }, [onViewportChange]);

  // Initialize interaction controller
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Create controller
    controllerRef.current = new InteractionController(canvas, {
      wheelZoom: true,
      dragPan: true,
      touchEnabled: true,
      momentum: true,
      minZoom: 0.1,
      maxZoom: 50,
    });

    // Set initial viewport
    if (initialViewport) {
      controllerRef.current.setViewport(initialViewport, false);
    }

    // Subscribe to changes
    const unsubscribe = controllerRef.current.onViewportChange(handleViewportChange);

    return () => {
      unsubscribe();
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
  }, [handleViewportChange, initialViewport]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || timestamps.length === 0 || values.length === 0) return;

    const governor = governorRef.current;

    const render = (lod: number) => {
      const viewport = viewportRef.current;

      // Apply zoom to effective scroll offset
      // Higher zoom = more detail, less scroll range
      const effectiveScrollX = -viewport.offsetX / viewport.zoom;

      drawSeriesPath2D(
        ctx,
        timestamps,
        values,
        width,
        height,
        effectiveScrollX,
        undefined,
        undefined,
        Math.max(1, Math.floor(lod / viewport.zoom)),
        transition
      );

      if (showHUD) {
        // Draw HUD overlay
        ctx.fillStyle = '#ffffff';
        ctx.font = '10px monospace';
        const transitionInfo = transition ? ` | ${transition.phase} ${(transition.progress * 100).toFixed(0)}%` : '';
        ctx.fillText(`LOD: ${lod} | Zoom: ${viewport.zoom.toFixed(2)}x${transitionInfo}`, 10, 16);

        // Draw zoom indicator bar
        const zoomBarWidth = 60;
        const zoomBarHeight = 4;
        const zoomBarX = width - zoomBarWidth - 10;
        const zoomBarY = height - 20;

        ctx.fillStyle = '#333';
        ctx.fillRect(zoomBarX, zoomBarY, zoomBarWidth, zoomBarHeight);

        const zoomPercent = Math.log(viewport.zoom) / Math.log(50); // Log scale
        const zoomFillWidth = Math.max(2, Math.min(zoomBarWidth, (zoomPercent + 0.5) * zoomBarWidth));
        ctx.fillStyle = color;
        ctx.fillRect(zoomBarX, zoomBarY, zoomFillWidth, zoomBarHeight);
      }
    };

    const stop = governor.run(render);
    return () => stop();
  }, [width, height, timestamps, values, color, transition, showHUD]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ cursor: 'grab', touchAction: 'none' }}
    />
  );
};

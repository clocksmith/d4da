import { useRef, useEffect } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { Governor } from '../platform/governor';
import { drawSeriesPath2D } from '../lib/renderer';

interface Props {
  width: number;
  height: number;
  timestamps: Float64Array;
  values: Float64Array;
  color?: string;
}

export const TimeSeriesCanvas: FunctionComponent<Props> = ({
  width,
  height,
  timestamps,
  values,
  color = '#00ff41',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const governorRef = useRef(new Governor());
  const scrollRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || timestamps.length === 0 || values.length === 0) return;

    const governor = governorRef.current;

    const render = (lod: number) => {
      drawSeriesPath2D(
        ctx,
        timestamps,
        values,
        width,
        height,
        scrollRef.current,
        undefined,
        undefined,
        lod
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = '10px monospace';
      ctx.fillText(`LOD: ${lod}`, 10, 16);
    };

    const stop = governor.run(render);
    return () => stop();
  }, [width, height, timestamps, values, color]);

  return <canvas ref={canvasRef} width={width} height={height} />;
};

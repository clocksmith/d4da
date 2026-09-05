import { useEffect, useRef } from 'preact/hooks';
import type { ForecastResult, InputSnapshot } from '../../rooms/types';

export function ForecastChart({ input, results, unit }: { input: InputSnapshot | null; results: ForecastResult[]; unit: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !input) return;
    const draw = () => {
      const width = canvas.clientWidth, height = 270;
      const ratio = devicePixelRatio || 1;
      canvas.width = width * ratio; canvas.height = height * ratio;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      ctx.scale(ratio, ratio); ctx.clearRect(0, 0, width, height);
      const observed = input.values.slice(-104);
      const forecast = results.flatMap(r => r.output.quantiles.flat());
      const min = Math.min(...observed, ...forecast), max = Math.max(...observed, ...forecast);
      const span = max - min || 1, pad = 45;
      const count = observed.length + Math.max(1, ...results.map(r => r.output.point.length));
      const x = (i: number) => pad + i / (count - 1) * (width - pad - 20);
      const y = (v: number) => 20 + (max - v) / span * (height - 65);
      ctx.font = '11px ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const value = min + span * i / 4;
        ctx.strokeStyle = '#293332'; ctx.beginPath(); ctx.moveTo(pad, y(value)); ctx.lineTo(width - 20, y(value)); ctx.stroke();
        ctx.fillStyle = '#a5b5b1'; ctx.fillText(value.toFixed(0), 3, y(value) + 4);
      }
      ctx.strokeStyle = '#dce9e3'; ctx.lineWidth = 1.6; ctx.beginPath();
      observed.forEach((value, i) => i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value))); ctx.stroke();
      const colors = ['#a5d6ff', '#edc981', '#dba9ee', '#b9f47c'];
      results.forEach((result, r) => {
        ctx.strokeStyle = colors[r % colors.length]; ctx.fillStyle = colors[r % colors.length];
        result.output.point.forEach((value, i) => {
          const position = x(observed.length + i), q = result.output.quantiles[i];
          ctx.globalAlpha = 0.45; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(position, y(q[0])); ctx.lineTo(position, y(q.at(-1)!)); ctx.stroke();
          ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(position, y(value), 3.5, 0, Math.PI * 2); ctx.fill();
        });
      });
      ctx.fillStyle = '#a5b5b1'; ctx.fillText(input.timestamps.at(-observed.length)!.slice(0, 10), pad, height - 12);
      ctx.fillText('Latest observations → forecast · ' + unit, Math.max(pad, width - 320), height - 12);
    };
    const observer = new ResizeObserver(draw); observer.observe(canvas); draw();
    return () => observer.disconnect();
  }, [input, results, unit]);
  return <canvas ref={ref} className="room-chart" aria-label={'Observed series and forecast intervals in ' + unit} role="img" />;
}

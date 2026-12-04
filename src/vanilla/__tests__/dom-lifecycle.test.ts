import { describe, expect, it } from 'vitest';
import { DiagnosticsLog } from '../core/diagnostics';
import { createFailure, formatFailure } from '../core/failure';
import { batch, computed, effect, Scope, signal } from '../dom/lifecycle';

describe('vanilla core and lifecycle', () => {
  it('runs Scope disposers LIFO and collects multiple disposal errors without skipping earlier disposers', () => {
    const scope = new Scope();
    const order: string[] = [];

    scope.onDispose(() => {
      order.push('first');
    });
    scope.onDispose(() => {
      order.push('second-throws');
      throw new Error('boom-2');
    });
    scope.onDispose(() => {
      order.push('third');
    });

    expect(() => scope.dispose()).toThrow('boom-2');
    expect(order).toEqual(['third', 'second-throws', 'first']);
    expect(scope.disposed).toBe(true);
  });

  it('flushes mutated signals when batch() throws without masking the body error', () => {
    const a = signal(0);
    const seen: number[] = [];
    a.subscribe(() => seen.push(a.get()));

    expect(() =>
      batch(() => {
        a.set(1);
        throw new Error('batch-body-failure');
      }),
    ).toThrow('batch-body-failure');

    expect(seen).toEqual([1]);
  });

  it('computes derived values and cleans up effects on scope disposal', () => {
    const scope = new Scope();
    const base = signal(10);
    const doubled = computed(scope, [base], () => base.get() * 2);
    const observed: number[] = [];
    let cleanups = 0;

    effect(scope, [doubled], () => {
      observed.push(doubled.get());
      return () => {
        cleanups++;
      };
    });

    base.set(15);
    expect(observed).toEqual([20, 30]);
    expect(cleanups).toBe(1);

    scope.dispose();
    base.set(25);
    expect(observed).toEqual([20, 30]);
    expect(cleanups).toBe(2);
  });

  it('bounds DiagnosticsLog to capacity and formats typed failures', () => {
    const log = new DiagnosticsLog(2);
    log.record('chart-render', 'first', 1.23);
    log.record('chart-render', 'second', 2.34);
    log.record('receipt-verify', 'third', 3.45);

    expect(log.entries().map((e) => e.detail)).toEqual(['second', 'third']);
    expect(log.latest('chart-render')?.detail).toBe('second');

    const err = createFailure('cutoff-passed', 'Cutoff closed', { detail: '14:30Z' });
    expect(formatFailure(err)).toBe('Cutoff closed (14:30Z)');
    expect(err.failure.retryable).toBe(false);
  });
});

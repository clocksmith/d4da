/**
 * Scoped cleanup and minimal synchronous reactivity for vanilla-web UIs.
 * Ensures throwing batch callbacks still flush mutated signals without masking errors.
 */

export type Disposer = () => void;

export interface ReadableSignal<T> {
  get(): T;
  subscribe(listener: () => void): Disposer;
}

export class Scope {
  #disposed = false;
  readonly #disposers: Disposer[] = [];
  readonly #children = new Set<Scope>();

  get disposed(): boolean {
    return this.#disposed;
  }

  onDispose(fn: Disposer): Disposer {
    if (this.#disposed) {
      fn();
      return () => {};
    }
    this.#disposers.push(fn);
    return () => {
      const idx = this.#disposers.lastIndexOf(fn);
      if (idx !== -1) this.#disposers.splice(idx, 1);
    };
  }

  child(): Scope {
    const sub = new Scope();
    if (this.#disposed) {
      sub.dispose();
      return sub;
    }
    this.#children.add(sub);
    this.onDispose(() => {
      this.#children.delete(sub);
      sub.dispose();
    });
    return sub;
  }

  listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): Disposer;
  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (ev: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): Disposer;
  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): Disposer;
  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | ((ev: never) => void),
    options?: boolean | AddEventListenerOptions,
  ): Disposer {
    const fn = listener as EventListenerOrEventListenerObject;
    target.addEventListener(type, fn, options);
    return this.onDispose(() => {
      target.removeEventListener(type, fn, options);
    });
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const errors: unknown[] = [];

    for (const sub of [...this.#children].reverse()) {
      try {
        sub.dispose();
      } catch (err) {
        errors.push(err);
      }
    }
    this.#children.clear();

    for (let i = this.#disposers.length - 1; i >= 0; i--) {
      try {
        this.#disposers[i]!();
      } catch (err) {
        errors.push(err);
      }
    }
    this.#disposers.length = 0;

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, 'Multiple errors during scope disposal');
    }
  }
}

let batchDepth = 0;
const queuedSignals = new Set<Signal<unknown>>();

export class Signal<T> implements ReadableSignal<T> {
  #value: T;
  readonly #equals: (a: T, b: T) => boolean;
  readonly #listeners = new Set<() => void>();

  constructor(initial: T, equals: (a: T, b: T) => boolean = Object.is) {
    this.#value = initial;
    this.#equals = equals;
  }

  get(): T {
    return this.#value;
  }

  set(next: T): boolean {
    if (this.#equals(this.#value, next)) return false;
    this.#value = next;
    if (batchDepth > 0) {
      queuedSignals.add(this as Signal<unknown>);
    } else {
      this.#flush();
    }
    return true;
  }

  update(fn: (current: T) => T): boolean {
    return this.set(fn(this.#value));
  }

  subscribe(listener: () => void): Disposer {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #flush(): void {
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }

  _flushQueued(): void {
    this.#flush();
  }
}

export function signal<T>(initial: T, equals?: (a: T, b: T) => boolean): Signal<T> {
  return new Signal(initial, equals);
}

export function batch<T>(fn: () => T): T {
  batchDepth++;
  let result!: T;
  let hasBodyError = false;
  let bodyError: unknown;
  try {
    result = fn();
  } catch (err) {
    hasBodyError = true;
    bodyError = err;
  } finally {
    batchDepth--;
  }

  if (batchDepth === 0) {
    let firstFlushError: unknown;
    let hasFlushError = false;
    while (queuedSignals.size > 0) {
      const pending = [...queuedSignals];
      queuedSignals.clear();
      for (const sig of pending) {
        try {
          sig._flushQueued();
        } catch (err) {
          if (!hasFlushError) {
            firstFlushError = err;
            hasFlushError = true;
          }
        }
      }
    }
    if (!hasBodyError && hasFlushError) {
      throw firstFlushError;
    }
  }

  if (hasBodyError) {
    throw bodyError;
  }
  return result;
}

export function computed<T>(
  scope: Scope,
  deps: readonly ReadableSignal<unknown>[],
  derive: () => T,
  equals: (a: T, b: T) => boolean = Object.is,
): ReadableSignal<T> {
  const out = new Signal(derive(), equals);
  for (const dep of deps) {
    const unsub = dep.subscribe(() => {
      out.set(derive());
    });
    scope.onDispose(unsub);
  }
  return out;
}

export function effect(
  scope: Scope,
  deps: readonly ReadableSignal<unknown>[],
  run: () => void | Disposer,
): void {
  let cleanup: Disposer | undefined;
  const invoke = () => {
    if (scope.disposed) return;
    if (cleanup) {
      const prev = cleanup;
      cleanup = undefined;
      prev();
    }
    const nextCleanup = run();
    if (typeof nextCleanup === 'function') {
      cleanup = nextCleanup;
    }
  };
  scope.onDispose(() => {
    if (cleanup) {
      const prev = cleanup;
      cleanup = undefined;
      prev();
    }
  });
  for (const dep of deps) {
    scope.onDispose(dep.subscribe(invoke));
  }
  invoke();
}

/**
 * Ring-buffered diagnostics log for the vanilla release workbench.
 * Captures performance timings and verification events in memory.
 */

export type DiagnosticEventKind =
  | 'chart-render'
  | 'vintage-load'
  | 'receipt-submit'
  | 'receipt-verify'
  | 'source-refresh';

export interface DiagnosticEntry {
  readonly id: number;
  readonly kind: DiagnosticEventKind;
  readonly at: string;
  readonly durationMs?: number;
  readonly detail: string;
}

export class DiagnosticsLog {
  readonly #capacity: number;
  readonly #entries: DiagnosticEntry[] = [];
  readonly #listeners = new Set<() => void>();
  #nextId = 1;

  constructor(capacity = 120) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error('DiagnosticsLog capacity must be a positive integer');
    }
    this.#capacity = capacity;
  }

  record(
    kind: DiagnosticEventKind,
    detail: string,
    durationMs?: number,
    nowMs = Date.now(),
  ): DiagnosticEntry {
    const entry: DiagnosticEntry = {
      id: this.#nextId++,
      kind,
      at: new Date(nowMs).toISOString(),
      durationMs:
        durationMs !== undefined && Number.isFinite(durationMs)
          ? Math.round(durationMs * 100) / 100
          : undefined,
      detail,
    };
    this.#entries.push(entry);
    if (this.#entries.length > this.#capacity) {
      this.#entries.splice(0, this.#entries.length - this.#capacity);
    }
    for (const listener of [...this.#listeners]) {
      listener();
    }
    return entry;
  }

  entries(): readonly DiagnosticEntry[] {
    return this.#entries;
  }

  latest(kind?: DiagnosticEventKind): DiagnosticEntry | null {
    for (let i = this.#entries.length - 1; i >= 0; i--) {
      const entry = this.#entries[i]!;
      if (!kind || entry.kind === kind) return entry;
    }
    return null;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  clear(): void {
    if (this.#entries.length === 0) return;
    this.#entries.length = 0;
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }
}

/**
 * Reusable D4DA vanilla UI primitives bound to `.d4-*` design-system tokens.
 */

import { el } from '../dom/dom';
import type { Scope } from '../dom/lifecycle';

export function createActionButton(options: {
  label: string;
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  title?: string;
  ariaLabel?: string;
  onClick: (ev: MouseEvent) => void;
}): HTMLButtonElement {
  const classes = ['d4-btn'];
  if (options.variant === 'primary') classes.push('d4-btn--primary');
  else if (options.variant === 'ghost') classes.push('d4-btn--ghost');
  else if (options.variant === 'danger') classes.push('d4-btn--danger');
  if (options.size === 'sm') classes.push('d4-btn--sm');

  return el('button', {
    className: classes.join(' '),
    title: options.title,
    text: options.label,
    attrs: {
      type: 'button',
      'aria-label': options.ariaLabel ?? null,
    },
    on: {
      click: options.onClick,
    },
  });
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function createSegmentedControl<T extends string>(options: {
  ariaLabel: string;
  choices: readonly SegmentedOption<T>[];
  initial: T;
  onSelect: (value: T) => void;
}): { element: HTMLElement; setActive(value: T): void } {
  const buttons = new Map<T, HTMLButtonElement>();
  let current = options.initial;

  const setActive = (next: T) => {
    current = next;
    for (const [val, btn] of buttons) {
      const active = val === next;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('d4-btn--primary', active);
    }
  };

  const group = el(
    'div',
    {
      className: 'd4-btn-group d4-btn-group--compact',
      attrs: { role: 'group', 'aria-label': options.ariaLabel },
    },
    options.choices.map((choice) => {
      const btn = el('button', {
        className: `d4-btn d4-btn--sm${choice.value === current ? ' d4-btn--primary' : ''}`,
        text: choice.label,
        attrs: {
          type: 'button',
          'aria-pressed': choice.value === current ? 'true' : 'false',
        },
        on: {
          click: () => {
            if (current === choice.value) return;
            setActive(choice.value);
            options.onSelect(choice.value);
          },
        },
      });
      buttons.set(choice.value, btn);
      return btn;
    }),
  );

  return { element: group, setActive };
}

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export function createNoticeBar(): {
  element: HTMLElement;
  show(message: string, tone?: NoticeTone): void;
  clear(): void;
} {
  const messageEl = el('span', { className: 'd4-release-notice__text' });
  const dismissBtn = createActionButton({
    label: 'Dismiss',
    variant: 'ghost',
    size: 'sm',
    onClick: () => clear(),
  });
  const root = el(
    'div',
    {
      className: 'd4-release-notice',
      attrs: { role: 'status', 'aria-live': 'polite', hidden: true },
    },
    messageEl,
    dismissBtn,
  );

  function show(message: string, tone: NoticeTone = 'info') {
    root.dataset.tone = tone;
    messageEl.textContent = message;
    root.hidden = false;
  }

  function clear() {
    root.hidden = true;
    messageEl.textContent = '';
    delete root.dataset.tone;
  }

  return { element: root, show, clear };
}

export function createCopyLinkButton(
  scope: Scope,
  getUrl: () => string = () => window.location.href,
  options?: {
    label?: string;
    copiedLabel?: string;
    variant?: 'default' | 'primary' | 'ghost';
    size?: 'sm' | 'md';
  },
): HTMLButtonElement {
  let resetTimer: number | null = null;
  scope.onDispose(() => {
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
  });

  const baseLabel = options?.label ?? 'Copy link';
  const copiedLabel = options?.copiedLabel ?? 'Copied link';
  const classes = ['d4-btn'];
  if (options?.variant === 'primary') classes.push('d4-btn--primary');
  else if (options?.variant === 'ghost') classes.push('d4-btn--ghost');
  if ((options?.size ?? 'sm') === 'sm') classes.push('d4-btn--sm');

  const btn = el('button', {
    className: classes.join(' '),
    text: baseLabel,
    title: 'Copy persistent link to this release & comparison',
    attrs: { type: 'button' },
  });

  btn.addEventListener('click', () => {
    const url = getUrl();
    const confirmCopied = () => {
      btn.textContent = copiedLabel;
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        if (!scope.disposed) btn.textContent = baseLabel;
        resetTimer = null;
      }, 1800);
    };

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(confirmCopied).catch(() => {
        confirmCopied();
      });
    } else {
      confirmCopied();
    }
  });

  return btn;
}

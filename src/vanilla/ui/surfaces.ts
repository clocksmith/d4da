/**
 * Imperative vanilla layout primitives aligned with @vanilla-web-starter/ui
 * surfaces and bound exclusively to `.d4-*` design tokens.
 */

import { el, setChildren, setText, type Child } from '../dom/dom';

export interface SectionHeadingProps {
  readonly eyebrow?: string;
  readonly title: string;
  readonly description?: string;
}

export interface SectionHeadingHandle {
  readonly element: HTMLElement;
  update(props: SectionHeadingProps): void;
}

/** Focused vertical stack shared by pages, cards, and forms. */
export function createSection(options: {
  children: Child | readonly Child[];
  className?: string;
}): HTMLDivElement {
  const classes = options.className ? `d4-vs-section ${options.className}` : 'd4-vs-section';
  return el('div', { className: classes }, options.children);
}

/** In-place updatable section heading with eyebrow, title, and muted description. */
export function createSectionHeading(initial: SectionHeadingProps): SectionHeadingHandle {
  const eyebrowEl = el('p', { className: 'd4-vs-eyebrow' });
  const titleEl = el('h1', { className: 'd4-vs-title' });
  const descriptionEl = el('p', { className: 'd4-vs-description' });
  const root = el('header', { className: 'd4-vs-heading' });

  function update(next: SectionHeadingProps): void {
    setText(eyebrowEl, next.eyebrow ?? '');
    setText(titleEl, next.title);
    setText(descriptionEl, next.description ?? '');
    setChildren(root, [
      next.eyebrow ? eyebrowEl : null,
      titleEl,
      next.description ? descriptionEl : null,
    ]);
  }

  update(initial);
  return { element: root, update };
}

/** Elevated content card with consistent inner spacing. */
export function createContentCard(options: {
  children: Child | readonly Child[];
  className?: string;
}): HTMLElement {
  const classes = options.className
    ? `d4-card d4-vs-card ${options.className}`
    : 'd4-card d4-vs-card';
  return el('section', { className: classes }, createSection({ children: options.children }));
}

/** Wrapping row of primary/secondary actions with comfortable touch spacing. */
export function createActionGroup(children: Child | readonly Child[]): HTMLDivElement {
  return el('div', { className: 'd4-vs-actions' }, children);
}

/** Single-column page frame: minimal header bar + centered 760px content lane. */
export function createPageSurface(options: {
  brand: string;
  brandHref?: string;
  onBrandClick?: (ev: MouseEvent) => void;
  subtitle?: string;
  actions?: Child | readonly Child[];
  children: Child | readonly Child[];
}): HTMLDivElement {
  const brandNode = el('a', {
    className: 'd4-vs-brand',
    text: options.brand,
    attrs: { href: options.brandHref ?? '#explorer' },
    on: options.onBrandClick ? { click: options.onBrandClick } : undefined,
  });

  const leftWrap = options.subtitle
    ? el(
        'div',
        { className: 'd4-vs-bar__left' },
        brandNode,
        el('span', { className: 'd4-vs-bar__sub', text: options.subtitle }),
      )
    : brandNode;

  const actionsWrap = options.actions
    ? el('nav', { className: 'd4-vs-bar__nav', attrs: { 'aria-label': 'Workspace navigation' } }, options.actions)
    : null;

  return el(
    'div',
    { className: 'd4-vs-page' },
    el(
      'header',
      { className: 'd4-vs-page-bar' },
      el('div', { className: 'd4-vs-page-bar__inner' }, leftWrap, actionsWrap),
    ),
    el(
      'main',
      { className: 'd4-vs-main' },
      el('div', { className: 'd4-vs-content' }, createSection({ children: options.children })),
    ),
  );
}

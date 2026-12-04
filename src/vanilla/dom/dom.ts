/**
 * Direct DOM construction and keyed reconciliation for the vanilla D4DA surface.
 */

import { Scope, type ReadableSignal } from './lifecycle';

export type Child = Node | string | number | boolean | null | undefined | readonly Child[];

export type EventMap = {
  [K in keyof HTMLElementEventMap]?: (ev: HTMLElementEventMap[K]) => void;
};

export interface ElementProps<K extends keyof HTMLElementTagNameMap> {
  className?: string;
  id?: string;
  title?: string;
  text?: string;
  dataset?: Record<string, string | undefined>;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  style?: Partial<CSSStyleDeclaration>;
  on?: EventMap;
  ref?: (element: HTMLElementTagNameMap[K]) => void;
}

function appendChildValue(parent: Node, child: Child): void {
  if (child === null || child === undefined || typeof child === 'boolean') return;
  if (Array.isArray(child)) {
    for (const item of child) appendChildValue(parent, item);
    return;
  }
  if (child instanceof Node) {
    parent.appendChild(child);
    return;
  }
  parent.appendChild(document.createTextNode(String(child)));
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElementProps<K> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props) {
    if (props.id !== undefined) node.id = props.id;
    if (props.className !== undefined) node.className = props.className;
    if (props.title !== undefined) node.title = props.title;
    if (props.dataset) {
      for (const [k, v] of Object.entries(props.dataset)) {
        if (v === undefined) delete node.dataset[k];
        else node.dataset[k] = v;
      }
    }
    if (props.attrs) {
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === null || v === undefined || v === false) continue;
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    if (props.style) {
      Object.assign(node.style, props.style);
    }
    if (props.on) {
      for (const [eventName, handler] of Object.entries(props.on)) {
        if (typeof handler === 'function') {
          node.addEventListener(eventName, handler as EventListener);
        }
      }
    }
    if (props.text !== undefined) {
      node.textContent = props.text;
    }
  }
  for (const child of children) {
    appendChildValue(node, child);
  }
  if (props?.ref) {
    props.ref(node);
  }
  return node;
}

export function setChildren(parent: HTMLElement, nextChildren: readonly Child[]): void {
  const flat: Node[] = [];
  const push = (item: Child) => {
    if (item === null || item === undefined || typeof item === 'boolean') return;
    if (Array.isArray(item)) {
      for (const entry of item) push(entry);
      return;
    }
    flat.push(item instanceof Node ? item : document.createTextNode(String(item)));
  };
  for (const child of nextChildren) push(child);

  const existing = parent.childNodes;
  if (
    existing.length === flat.length &&
    flat.every((node, i) => existing[i] === node)
  ) {
    return;
  }

  for (let i = 0; i < flat.length; i++) {
    const target = flat[i]!;
    const current = parent.childNodes[i];
    if (current === target) continue;
    if (current) {
      parent.insertBefore(target, current);
    } else {
      parent.appendChild(target);
    }
  }
  while (parent.childNodes.length > flat.length) {
    parent.lastChild?.remove();
  }
}

export function setText(node: Node, value: string): void {
  if (node.textContent !== value) {
    node.textContent = value;
  }
}

export function keyedList<T>(
  parent: HTMLElement,
  scope: Scope,
  source: ReadableSignal<readonly T[]>,
  getKey: (item: T) => string,
  renderItem: (item: T, itemScope: Scope) => {
    element: HTMLElement;
    update?: (item: T) => void;
  },
  emptyState?: () => HTMLElement,
): void {
  const entries = new Map<
    string,
    { itemScope: Scope; element: HTMLElement; update?: (item: T) => void }
  >();
  let emptyNode: HTMLElement | null = null;

  const reconcile = () => {
    if (scope.disposed) return;
    const items = source.get();
    if (items.length === 0) {
      for (const entry of entries.values()) {
        entry.element.remove();
        entry.itemScope.dispose();
      }
      entries.clear();
      if (emptyState) {
        if (!emptyNode) emptyNode = emptyState();
        setChildren(parent, [emptyNode]);
      } else {
        setChildren(parent, []);
      }
      return;
    }

    if (emptyNode) {
      emptyNode.remove();
      emptyNode = null;
    }

    const nextKeys = new Set<string>();
    const orderedNodes: HTMLElement[] = [];

    for (const item of items) {
      const key = getKey(item);
      nextKeys.add(key);
      let entry = entries.get(key);
      if (!entry) {
        const itemScope = scope.child();
        const created = renderItem(item, itemScope);
        entry = { itemScope, element: created.element, update: created.update };
        entries.set(key, entry);
      } else {
        entry.update?.(item);
      }
      orderedNodes.push(entry.element);
    }

    for (const [key, entry] of [...entries]) {
      if (!nextKeys.has(key)) {
        entry.element.remove();
        entry.itemScope.dispose();
        entries.delete(key);
      }
    }

    setChildren(parent, orderedNodes);
  };

  scope.onDispose(() => {
    for (const entry of entries.values()) {
      entry.itemScope.dispose();
    }
    entries.clear();
  });
  scope.onDispose(source.subscribe(reconcile));
  reconcile();
}

export function mount(
  container: HTMLElement,
  render: (scope: Scope) => Node | readonly Node[],
): Scope {
  const scope = new Scope();
  const content = render(scope);
  const nodes = Array.isArray(content) ? content : [content];
  container.replaceChildren(...nodes);
  scope.onDispose(() => {
    container.replaceChildren();
  });
  return scope;
}

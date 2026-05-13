// vendor/readability/dom-shim.js
//
// Minimal HTML parser + DOM tree shim for headless contexts. Sufficient to
// feed the Readability port; intentionally tiny — no scripts, no styles,
// no comments preserved (stripped), no DOCTYPE handling beyond skipping.

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr"
]);

const RAW_TEXT_TAGS = new Set(["script", "style"]);

function decodeEntities(s) {
  if (!s || s.indexOf("&") < 0) return s;
  return String(s)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, d) => {
      const cp = Number(d);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return "";
      return String.fromCodePoint(cp);
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const cp = parseInt(h, 16);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return "";
      return String.fromCodePoint(cp);
    });
}

class DomNode {
  constructor(type) {
    this.nodeType = type;
    this.parentNode = null;
    this.children = [];
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i < 0) return null;
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
}

class TextNode extends DomNode {
  constructor(value) { super(3); this.value = String(value == null ? "" : value); }
  get textContent() { return this.value; }
  set textContent(v) { this.value = String(v == null ? "" : v); }
  get nodeName() { return "#text"; }
}

class ElementNode extends DomNode {
  constructor(tagName) {
    super(1);
    this.tagName = String(tagName || "").toLowerCase();
    this.attribs = Object.create(null);
  }
  get nodeName() { return this.tagName.toUpperCase(); }
  getAttribute(name) {
    const v = this.attribs[String(name).toLowerCase()];
    return v == null ? null : v;
  }
  setAttribute(name, value) {
    this.attribs[String(name).toLowerCase()] = String(value == null ? "" : value);
  }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attribs, String(name).toLowerCase()); }
  get className() { return this.attribs.class || ""; }
  get id() { return this.attribs.id || ""; }
  get textContent() {
    let out = "";
    for (const c of this.children) out += c.textContent;
    return out;
  }
  *iterDescendants() {
    for (const c of this.children) {
      if (c.nodeType === 1) {
        yield c;
        yield* c.iterDescendants();
      }
    }
  }
  getElementsByTagName(name) {
    const tag = String(name || "").toLowerCase();
    const out = [];
    for (const el of this.iterDescendants()) {
      if (tag === "*" || el.tagName === tag) out.push(el);
    }
    return out;
  }
  querySelector(sel) {
    // Only supports "tagname" selectors. Sufficient for our needs.
    const all = this.getElementsByTagName(sel);
    return all[0] || null;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
}

class DocumentNode extends DomNode {
  constructor() {
    super(9);
    this.documentElement = null;
    this.head = null;
    this.body = null;
    this.lang = "";
  }
  createElement(tag) { return new ElementNode(tag); }
  createTextNode(text) { return new TextNode(text); }
  getElementsByTagName(name) {
    const out = [];
    if (this.documentElement) {
      const tag = String(name || "").toLowerCase();
      if (tag === "*" || this.documentElement.tagName === tag) out.push(this.documentElement);
      for (const el of this.documentElement.iterDescendants()) {
        if (tag === "*" || el.tagName === tag) out.push(el);
      }
    }
    return out;
  }
  querySelector(sel) {
    const all = this.getElementsByTagName(sel);
    return all[0] || null;
  }
  get title() {
    const t = this.querySelector("title");
    return t ? t.textContent.trim() : "";
  }
}

function parseAttributes(s) {
  const out = Object.create(null);
  const re = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : "";
    out[name] = decodeEntities(val);
  }
  return out;
}

export function parseHTML(html) {
  const src = String(html == null ? "" : html);
  const doc = new DocumentNode();
  let stack = [];
  let cursor = null;
  let i = 0;

  function pushElement(name, attribs, selfClosing) {
    const el = new ElementNode(name);
    el.attribs = attribs;
    if (cursor) cursor.appendChild(el);
    else if (!doc.documentElement) {
      doc.documentElement = el;
    } else {
      doc.documentElement.appendChild(el);
    }
    if (!selfClosing && !VOID_TAGS.has(el.tagName)) {
      stack.push(el);
      cursor = el;
    }
    if (el.tagName === "head") doc.head = el;
    if (el.tagName === "body") doc.body = el;
    if (el.tagName === "html") {
      const lang = el.attribs.lang || el.attribs["xml:lang"] || "";
      if (lang) doc.lang = lang;
    }
    return el;
  }

  function popUntil(tag) {
    for (let k = stack.length - 1; k >= 0; k--) {
      if (stack[k].tagName === tag) {
        stack = stack.slice(0, k);
        cursor = stack[stack.length - 1] || null;
        return true;
      }
    }
    return false;
  }

  while (i < src.length) {
    if (src[i] !== "<") {
      const next = src.indexOf("<", i);
      const end = next < 0 ? src.length : next;
      const text = decodeEntities(src.slice(i, end));
      if (text && cursor) cursor.appendChild(new TextNode(text));
      i = end;
      continue;
    }

    // Comment <!-- ... -->
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    // CDATA / DOCTYPE / processing instr — skip the entire <...> block.
    if (src.startsWith("<!", i) || src.startsWith("<?", i)) {
      const end = src.indexOf(">", i);
      i = end < 0 ? src.length : end + 1;
      continue;
    }

    // Closing tag.
    if (src[i + 1] === "/") {
      const end = src.indexOf(">", i + 2);
      const name = src.slice(i + 2, end < 0 ? src.length : end).trim().toLowerCase();
      i = end < 0 ? src.length : end + 1;
      popUntil(name);
      continue;
    }

    // Opening tag.
    const end = src.indexOf(">", i + 1);
    if (end < 0) break;
    let inner = src.slice(i + 1, end);
    let selfClosing = false;
    if (inner.endsWith("/")) { inner = inner.slice(0, -1); selfClosing = true; }
    const m = inner.match(/^([a-zA-Z][a-zA-Z0-9-]*)(?:\s+([\s\S]*))?$/);
    if (!m) { i = end + 1; continue; }
    const name = m[1].toLowerCase();
    const attribs = m[2] ? parseAttributes(m[2]) : Object.create(null);
    pushElement(name, attribs, selfClosing);
    i = end + 1;

    // Raw text nodes (script/style): skip until matching close.
    if (RAW_TEXT_TAGS.has(name)) {
      const closeIdx = src.toLowerCase().indexOf(`</${name}>`, i);
      i = closeIdx < 0 ? src.length : closeIdx + name.length + 3;
      stack.pop();
      cursor = stack[stack.length - 1] || null;
    }
  }

  if (!doc.documentElement) {
    // Wrap loose content into a synthetic html/body for downstream code.
    const html = new ElementNode("html");
    const body = new ElementNode("body");
    html.appendChild(body);
    doc.documentElement = html;
    doc.body = body;
  } else if (!doc.body) {
    // Ensure a body reference for downstream readability scoring.
    const found = doc.documentElement.tagName === "body" ? doc.documentElement
      : doc.documentElement.getElementsByTagName("body")[0]
      || doc.documentElement;
    doc.body = found;
  }
  return doc;
}

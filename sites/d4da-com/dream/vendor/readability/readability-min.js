// vendor/readability/readability-min.js
//
// Pure-JS Readability port. Derived in spirit from Mozilla's Readability
// project (https://github.com/mozilla/readability, Apache-2.0).
//
// Pipeline:
//   1. parseHTML -> DocumentNode with head/body
//   2. strip script/style/nav/aside/footer/header noise
//   3. score paragraph-bearing block-level ancestors
//   4. pick top candidate; promote sibling content blocks
//   5. emit { title, byline, plainText, html, lang, excerpt }

import { parseHTML } from "./dom-shim.js";

const BLOCK_TAGS = new Set([
  "div", "section", "article", "main", "body", "td", "li"
]);

const POSITIVE_RE = /article|body|content|entry|hentry|h-entry|main|page|pagination|post|text|blog|story/i;
const NEGATIVE_RE = /-ad-|hidden|^hid$|hid$|hid|banner|combx|comment|com-|contact|foot|footer|footnote|gdpr|masthead|media|meta|outbrain|promo|related|scroll|share|shoutbox|sidebar|skyscraper|sponsor|shopping|tags|widget/i;
const UNLIKELY_RE = /-ad-|ai2html|banner|breadcrumbs|combx|comment|community|cover-wrap|disqus|extra|footer|gdpr|header|legends|menu|related|remark|replies|rss|shoutbox|sidebar|skyscraper|social|sponsor|supplemental|ad-break|agegate|pagination|pager|popup|yom-remote/i;

const STRIP_TAGS = new Set([
  "script", "style", "noscript", "form", "iframe", "svg", "canvas",
  "nav", "aside", "footer", "header", "button"
]);

function isElement(node) { return node && node.nodeType === 1; }
function isText(node) { return node && node.nodeType === 3; }

function elementText(el) {
  if (!el) return "";
  return el.textContent.replace(/\s+/g, " ").trim();
}

function classAndId(el) {
  return `${el.attribs?.class || ""} ${el.attribs?.id || ""}`;
}

function stripUnlikely(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!isElement(node)) continue;
    if (STRIP_TAGS.has(node.tagName)) {
      node.remove();
      continue;
    }
    const flag = classAndId(node);
    if (UNLIKELY_RE.test(flag) && !POSITIVE_RE.test(flag) && node.tagName !== "body" && node.tagName !== "html" && node.tagName !== "article") {
      node.remove();
      continue;
    }
    for (const c of [...node.children]) stack.push(c);
  }
}

function classBoost(el) {
  let score = 0;
  const flag = classAndId(el);
  if (POSITIVE_RE.test(flag)) score += 25;
  if (NEGATIVE_RE.test(flag)) score -= 25;
  return score;
}

function tagInitial(tag) {
  switch (tag) {
    case "article": case "main": return 10;
    case "section": case "div": return 5;
    case "blockquote": return 3;
    case "pre": case "td": return 3;
    case "address": case "ol": case "ul": case "dl": case "dd": case "dt":
    case "li": case "form": return -3;
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
    case "th": return -5;
    default: return 0;
  }
}

function linkDensity(el) {
  const text = elementText(el);
  if (!text) return 0;
  let linkText = 0;
  for (const a of el.getElementsByTagName("a")) {
    linkText += elementText(a).length;
  }
  return linkText / Math.max(text.length, 1);
}

function score(root) {
  const candidates = new Map();
  function ensureScore(el) {
    if (!candidates.has(el)) {
      candidates.set(el, tagInitial(el.tagName) + classBoost(el));
    }
    return candidates;
  }

  const paragraphs = root.getElementsByTagName("p");
  for (const p of paragraphs) {
    const inner = elementText(p);
    if (inner.length < 25) continue;
    const ancestors = [];
    let cur = p.parentNode;
    let depth = 0;
    while (cur && isElement(cur) && depth < 5) {
      ancestors.push(cur);
      cur = cur.parentNode;
      depth += 1;
    }
    let contentScore = 1 + Math.min(Math.floor(inner.length / 100), 3);
    contentScore += (inner.match(/,/g) || []).length;
    for (let i = 0; i < ancestors.length; i++) {
      const a = ancestors[i];
      ensureScore(a);
      const divisor = i === 0 ? 1 : i === 1 ? 2 : i * 3;
      candidates.set(a, candidates.get(a) + contentScore / divisor);
    }
  }

  let top = null;
  let topScore = -Infinity;
  for (const [el, raw] of candidates.entries()) {
    const adj = raw * (1 - linkDensity(el));
    if (adj > topScore) { topScore = adj; top = el; }
  }
  return { top, topScore };
}

function siblingPromote(top) {
  if (!top) return [];
  const out = [];
  const parent = top.parentNode;
  const siblings = parent && isElement(parent) ? parent.children : [top];
  const threshold = 20;
  for (const s of siblings) {
    if (s === top) { out.push(s); continue; }
    if (!isElement(s)) continue;
    const text = elementText(s);
    if (text.length >= threshold && linkDensity(s) < 0.5) {
      out.push(s);
    }
  }
  return out;
}

function findMeta(doc, names) {
  if (!doc.head) return "";
  const metas = doc.head.getElementsByTagName("meta");
  for (const m of metas) {
    for (const key of ["name", "property", "itemprop"]) {
      const v = (m.attribs[key] || "").toLowerCase();
      if (names.includes(v)) {
        const c = m.attribs.content || "";
        if (c) return c.trim();
      }
    }
  }
  return "";
}

function findTitle(doc) {
  const t = doc.title;
  if (t) return t;
  const m = findMeta(doc, ["og:title", "twitter:title"]);
  if (m) return m;
  const h1 = doc.querySelector("h1");
  return h1 ? elementText(h1) : "";
}

function findByline(doc) {
  return findMeta(doc, ["author", "article:author", "byline"]) ||
    (() => {
      const candidates = doc.getElementsByTagName("*");
      for (const el of candidates) {
        const flag = classAndId(el);
        if (/byline|author|writer|credit/i.test(flag)) {
          const t = elementText(el);
          if (t && t.length < 200) return t;
        }
      }
      return "";
    })();
}

function findExcerpt(doc) {
  return findMeta(doc, ["description", "og:description", "twitter:description"]) || "";
}

function elementHTML(el) {
  if (!el) return "";
  if (el.nodeType === 3) return el.value;
  const attrs = Object.entries(el.attribs || {})
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`)
    .join(" ");
  const open = `<${el.tagName}${attrs ? " " + attrs : ""}>`;
  const inner = (el.children || []).map(elementHTML).join("");
  return `${open}${inner}</${el.tagName}>`;
}

function elementsToHTML(elements) {
  return elements.map(elementHTML).join("\n");
}

function elementsToText(elements) {
  return elements.map((el) => elementText(el)).filter(Boolean).join("\n\n");
}

export function extractArticle(html) {
  const doc = parseHTML(html);
  const lang = doc.lang || (doc.documentElement?.attribs?.lang || "");
  const title = findTitle(doc);
  const byline = findByline(doc);
  const excerpt = findExcerpt(doc);

  if (!doc.body) {
    return { ok: false, reason: "no-body", title, byline, lang, excerpt };
  }

  // Mutate body: strip noise.
  stripUnlikely(doc.body);
  const { top } = score(doc.body);
  if (!top) {
    const fallback = elementText(doc.body);
    return {
      ok: !!fallback,
      title,
      byline,
      lang,
      excerpt,
      plainText: fallback,
      html: elementHTML(doc.body)
    };
  }
  const promoted = siblingPromote(top);
  const plainText = elementsToText(promoted);
  const out = {
    ok: !!plainText,
    title,
    byline,
    lang,
    excerpt,
    plainText,
    html: elementsToHTML(promoted)
  };
  return out;
}

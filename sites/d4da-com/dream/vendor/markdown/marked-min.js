// vendor/markdown/marked-min.js
//
// Focused CommonMark-subset parser for Dream's markdown.parse.v0 op.
// Derived in spirit from `marked` (MIT, https://github.com/markedjs/marked).
//
// Intentionally minimal:
// - Block: ATX headings (# .. ######), fenced code (``` / ~~~), unordered
//   lists (-, +, *), ordered lists (1.), blockquotes (>), paragraphs,
//   horizontal rules.
// - Inline: code (`x`), strong (**x**), emphasis (*x*), links ([t](u)).
// - Output is an AST of plain JSON nodes (no class instances) and a
//   plainText render so downstream embed/rerank can work on text.

const HEADING_RE = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const FENCE_RE = /^([`~]{3,})[ \t]*([^\n`~]*)$/;
const HR_RE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const UL_ITEM_RE = /^([ \t]*)([-+*])[ \t]+(.*)$/;
const OL_ITEM_RE = /^([ \t]*)(\d+)\.[ \t]+(.*)$/;
const BLOCKQUOTE_RE = /^[ \t]*>[ \t]?(.*)$/;

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 96);
}

function splitLines(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

// Inline tokenizer. Produces a sequence of inline AST nodes.
function tokenizeInline(text) {
  const out = [];
  const src = String(text || "");
  let i = 0;
  let buf = "";
  function flushText() {
    if (buf) {
      out.push({ type: "text", value: buf });
      buf = "";
    }
  }
  while (i < src.length) {
    const ch = src[i];

    // Backtick code: `...`
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i) {
        flushText();
        out.push({ type: "code", value: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Strong: **...**
    if (ch === "*" && src[i + 1] === "*") {
      const end = src.indexOf("**", i + 2);
      if (end > i + 1) {
        flushText();
        out.push({ type: "strong", children: tokenizeInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Emphasis: *...*
    if (ch === "*") {
      const end = src.indexOf("*", i + 1);
      if (end > i) {
        flushText();
        out.push({ type: "emphasis", children: tokenizeInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    // Link: [text](href)
    if (ch === "[") {
      const close = src.indexOf("]", i + 1);
      if (close > i && src[close + 1] === "(") {
        const end = src.indexOf(")", close + 2);
        if (end > close) {
          flushText();
          const linkText = src.slice(i + 1, close);
          const href = src.slice(close + 2, end).trim();
          out.push({ type: "link", href, children: tokenizeInline(linkText) });
          i = end + 1;
          continue;
        }
      }
    }

    buf += ch;
    i += 1;
  }
  flushText();
  return out;
}

function inlineToText(nodes) {
  if (!Array.isArray(nodes)) return "";
  let out = "";
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    if (n.type === "text") out += n.value || "";
    else if (n.type === "code") out += n.value || "";
    else if (n.type === "strong" || n.type === "emphasis") out += inlineToText(n.children);
    else if (n.type === "link") out += inlineToText(n.children);
  }
  return out;
}

function parseBlocks(lines) {
  const out = [];
  let i = 0;

  while (i < lines.length) {
    let line = lines[i];

    // Blank lines separate blocks.
    if (!line.trim()) { i += 1; continue; }

    // Fenced code block.
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang = fenceMatch[2].trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length) {
        const ln = lines[i];
        if (ln.startsWith(fence) && ln.slice(fence.length).trim() === "") {
          i += 1;
          break;
        }
        codeLines.push(ln);
        i += 1;
      }
      out.push({ type: "code_block", lang, value: codeLines.join("\n") });
      continue;
    }

    // ATX heading.
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const depth = headingMatch[1].length;
      const text = headingMatch[2];
      const inline = tokenizeInline(text);
      out.push({ type: "heading", depth, children: inline });
      i += 1;
      continue;
    }

    // Horizontal rule.
    if (HR_RE.test(line)) {
      out.push({ type: "thematic_break" });
      i += 1;
      continue;
    }

    // Blockquote (consecutive > lines).
    if (BLOCKQUOTE_RE.test(line)) {
      const inner = [];
      while (i < lines.length) {
        const m = lines[i].match(BLOCKQUOTE_RE);
        if (!m) break;
        inner.push(m[1]);
        i += 1;
      }
      out.push({ type: "blockquote", children: parseBlocks(inner) });
      continue;
    }

    // Lists (UL or OL). Collect contiguous list items at the same base indent.
    const ulMatch = line.match(UL_ITEM_RE);
    const olMatch = line.match(OL_ITEM_RE);
    if (ulMatch || olMatch) {
      const ordered = !!olMatch;
      const items = [];
      while (i < lines.length) {
        const ln = lines[i];
        if (!ln.trim()) {
          // Allow a single blank line within a list; if next is not a list item, stop.
          const next = lines[i + 1] || "";
          if (!UL_ITEM_RE.test(next) && !OL_ITEM_RE.test(next)) break;
          i += 1;
          continue;
        }
        const m = ordered ? ln.match(OL_ITEM_RE) : ln.match(UL_ITEM_RE);
        if (!m) break;
        const text = m[3];
        items.push({ type: "list_item", children: [{ type: "paragraph", children: tokenizeInline(text) }] });
        i += 1;
      }
      out.push({ type: "list", ordered, children: items });
      continue;
    }

    // Setext heading: line + ===== or -----
    const next = lines[i + 1] || "";
    if (/^=+[ \t]*$/.test(next) && line.trim()) {
      out.push({ type: "heading", depth: 1, children: tokenizeInline(line.trim()) });
      i += 2;
      continue;
    }
    if (/^-+[ \t]*$/.test(next) && line.trim()) {
      out.push({ type: "heading", depth: 2, children: tokenizeInline(line.trim()) });
      i += 2;
      continue;
    }

    // Paragraph: collect contiguous non-blank lines that aren't block starts.
    const buf = [line];
    i += 1;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.trim()) break;
      if (HEADING_RE.test(ln) || FENCE_RE.test(ln) || HR_RE.test(ln) ||
          UL_ITEM_RE.test(ln) || OL_ITEM_RE.test(ln) || BLOCKQUOTE_RE.test(ln)) {
        break;
      }
      buf.push(ln);
      i += 1;
    }
    out.push({ type: "paragraph", children: tokenizeInline(buf.join(" ")) });
  }

  return out;
}

function nodeToText(node) {
  if (!node || typeof node !== "object") return "";
  switch (node.type) {
    case "heading":
    case "paragraph":
      return inlineToText(node.children);
    case "list_item":
      return (node.children || []).map(nodeToText).filter(Boolean).join(" ");
    case "code_block":
      return String(node.value || "");
    case "blockquote":
    case "list":
      return (node.children || []).map(nodeToText).filter(Boolean).join("\n");
    case "thematic_break":
      return "";
    default:
      return "";
  }
}

export function parseMarkdown(input) {
  const text = String(input == null ? "" : input);
  const lines = splitLines(text);
  const blocks = parseBlocks(lines);
  const ast = { type: "root", children: blocks };
  const headings = [];
  for (const b of blocks) {
    if (b.type === "heading") {
      const t = inlineToText(b.children).trim();
      headings.push({ depth: b.depth, text: t, anchor: slugify(t) });
    }
  }
  const plainText = blocks.map(nodeToText).filter((s) => s && s.length > 0).join("\n\n").trim();
  return { ast, plainText, headings };
}

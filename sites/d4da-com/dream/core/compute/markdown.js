// core/compute/markdown.js
//
// Wrapper around the vendored markdown parser for the
// `markdown.parse.v0` Compute.Run op. Isolates the third-party surface
// so the rest of the codebase does not take a transitive import.

import { parseMarkdown } from "../../vendor/markdown/marked-min.js";

export function runMarkdownParse({ text } = {}) {
  const src = String(text == null ? "" : text);
  if (!src.trim()) {
    return { ok: false, error: { code: "markdown.parse.no_input", message: "markdown.parse.v0: text is empty" } };
  }
  try {
    const { ast, plainText, headings } = parseMarkdown(src);
    return {
      ok: true,
      ast,
      plainText,
      headings
    };
  } catch (err) {
    return {
      ok: false,
      error: { code: "markdown.parse.invalid", message: `markdown.parse.v0: ${String(err?.message || err)}` }
    };
  }
}

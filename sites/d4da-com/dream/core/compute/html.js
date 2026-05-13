// core/compute/html.js
//
// Wrapper around the vendored Readability port for the
// `html.extract.v0` Compute.Run op. Pure JS, no DOMParser dependency.

import { extractArticle } from "../../vendor/readability/readability-min.js";

export function runHtmlExtract({ text } = {}) {
  const html = String(text == null ? "" : text);
  if (!html.trim()) {
    return { ok: false, error: { code: "html.extract.no_input", message: "html.extract.v0: text is empty" } };
  }
  try {
    const result = extractArticle(html);
    if (!result.ok) {
      return { ok: false, error: { code: "html.extract.parse_failed", message: "html.extract.v0: parse failed" } };
    }
    return {
      ok: true,
      title: result.title || "",
      byline: result.byline || "",
      lang: result.lang || "",
      excerpt: result.excerpt || "",
      plainText: result.plainText || "",
      html: result.html || ""
    };
  } catch (err) {
    return {
      ok: false,
      error: { code: "html.extract.parse_failed", message: `html.extract.v0: ${String(err?.message || err)}` }
    };
  }
}

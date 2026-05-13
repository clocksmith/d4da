// core/compute/pdf.js
//
// Wrapper around the vendored pdf-extract module for the
// `pdf.extract.v0` Compute.Run op. Bytes in, plain-text per page out.

import { extractPdfText } from "../../vendor/pdfjs/pdf-extract-min.js";
import { base64ToBytes } from "../util/base64.js";

export async function runPdfExtract({ bytesBase64, mime, maxPages = 50 } = {}) {
  const cap = Number.isFinite(maxPages) && maxPages > 0 ? Math.min(Math.floor(maxPages), 1000) : 50;
  if (!bytesBase64 || typeof bytesBase64 !== "string") {
    return { ok: false, error: { code: "pdf.extract.no_source", message: "pdf.extract.v0: bytesBase64 required" } };
  }
  const declaredMime = String(mime || "").toLowerCase();
  if (declaredMime && declaredMime !== "application/pdf") {
    return { ok: false, error: { code: "pdf.extract.wrong_mime", message: `pdf.extract.v0: expected application/pdf (got ${declaredMime})` } };
  }
  let bytes;
  try {
    bytes = base64ToBytes(bytesBase64);
  } catch (err) {
    return { ok: false, error: { code: "pdf.extract.parse_failed", message: `pdf.extract.v0: invalid base64 (${String(err?.message || err)})` } };
  }
  let result;
  try {
    result = await extractPdfText(bytes);
  } catch (err) {
    return { ok: false, error: { code: "pdf.extract.parse_failed", message: `pdf.extract.v0: ${String(err?.message || err)}` } };
  }
  if (result.pageCount > cap) {
    return { ok: false, error: { code: "pdf.extract.too_many_pages", message: `pdf.extract.v0: ${result.pageCount} pages exceeds maxPages=${cap}` } };
  }
  return {
    ok: true,
    pageCount: result.pageCount,
    pages: result.pages,
    plainText: result.plainText,
    mime: "application/pdf"
  };
}

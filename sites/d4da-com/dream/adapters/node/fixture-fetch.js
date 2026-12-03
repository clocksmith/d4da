import { readFile } from "node:fs/promises";
import path from "node:path";

import { bytesToBase64 } from "../../core/util/base64.js";

function guessMimeFromExt(p) {
  const ext = String(path.extname(p) || "").toLowerCase();
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".html" || ext === ".htm") return "text/html; charset=utf-8";
  if (ext === ".txt" || ext === ".md") return "text/plain; charset=utf-8";
  if (ext === ".csv") return "text/csv; charset=utf-8";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".mp4") return "video/mp4";
  return "application/octet-stream";
}

// Returns a Net.Fetch handler that serves fixture URLs from the local workspace.
// Supports both `${origin}/dream/app/fixtures/...` and `${origin}/app/fixtures/...`.
export function makeNodeFixtureFetchHandler({ origin, repoRootDir } = {}) {
  const o = String(origin || "");
  const root = String(repoRootDir || "");
  if (!o) throw new Error("makeNodeFixtureFetchHandler: origin required");
  if (!root) throw new Error("makeNodeFixtureFetchHandler: repoRootDir required");

  return async (eff) => {
    const url = String(eff?.args?.url || "");
    if (!url.startsWith(o)) return { ok: false, status: 404, text: "unknown origin" };
    const u = new URL(url);
    const pathname = u.pathname;
    const relCandidates = [];
    if (pathname.startsWith("/dream/app/fixtures/")) {
      // root may point at the parent of dream/, OR at the worktree itself
      // (in which case the dream/ prefix is redundant).
      relCandidates.push(pathname.slice(1));
      relCandidates.push(pathname.slice("/dream/".length));
    } else if (pathname.startsWith("/app/fixtures/")) {
      relCandidates.push(pathname.slice(1));
      relCandidates.push(`dream${pathname}`);
    } else {
      return { ok: false, status: 404, text: "unknown path" };
    }

    let buf = null;
    let filePath = null;
    let lastReadError = null;
    for (const rel of relCandidates) {
      const candidatePath = path.join(root, rel);
      try {
        buf = await readFile(candidatePath);
        filePath = candidatePath;
        break;
      } catch (error) {
        lastReadError = error;
      }
    }
    if (!buf || !filePath) {
      if (lastReadError) throw lastReadError;
      return { ok: false, status: 404, text: "fixture not found" };
    }

    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const mime = guessMimeFromExt(filePath);
    const bytesBase64 = bytesToBase64(bytes);

    // Provide text for text-ish types.
    let text = null;
    if (mime.startsWith("text/") || mime.includes("json")) {
      try { text = new TextDecoder().decode(bytes); } catch { text = null; }
    }

    return { ok: true, status: 200, mime, bytesBase64, ...(text ? { text } : {}) };
  };
}

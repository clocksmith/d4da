import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(el2) {
  while (el2.firstChild) el2.removeChild(el2.firstChild);
}

function toObjectURL(bytes, mime) {
  const blob = new Blob([bytes], { type: mime || "application/octet-stream" });
  return URL.createObjectURL(blob);
}

const bundle = {
  async deriveOutputs() {
    return { ui: null };
  },

  async mount({ root }) {
    const header = el("div", "ui-note", "Offline pack viewer (from local KV + blobs)");
    const meta = el("div", "ui-row-meta", "");
    const grid = el("div", "preview", "");
    root.appendChild(header);
    root.appendChild(meta);
    root.appendChild(grid);

    let seq = 0;
    const urls = new Set();

    function revokeAll() {
      for (const u of urls) {
        try { URL.revokeObjectURL(u); } catch {}
      }
      urls.clear();
    }

    async function render({ inputs, ctx }) {
      const token = ++seq;
      revokeAll();
      clearEl(grid);

      const kv = ctx?.kv;
      const blobs = ctx?.blobs;
      if (!kv || !blobs) {
        meta.textContent = "Missing KV/blob adapters.";
        return;
      }

      const pack = inputs?.pack && typeof inputs.pack === "object" ? inputs.pack : null;
      const manifestKey = pack?.manifestKey ? String(pack.manifestKey) : "";
      if (!manifestKey) {
        meta.textContent = "Waiting for pack manifestKey…";
        return;
      }

      const manifest = await kv.get({ namespace: "packs", key: manifestKey });
      if (token !== seq) return;
      if (!manifest || !Array.isArray(manifest.items)) {
        meta.textContent = `Missing/invalid manifest packs/${manifestKey}`;
        return;
      }

      meta.textContent = `packs/${manifestKey}  items=${manifest.items.length}  totalBytes=${manifest.totalBytes || 0}`;

      for (const it of manifest.items) {
        const card = el("div", "card", "");
        card.appendChild(el("div", "title", it?.title || it?.url || "item"));
        card.appendChild(el("div", "meta", `${it?.mime || ""}  ${it?.bytes || 0} bytes`.trim()));

        const hex = it?.blobHash?.hex ? String(it.blobHash.hex) : "";
        const mime = String(it?.mime || "application/octet-stream");
        const bytes = hex ? await blobs.get({ hex }) : null;
        if (token !== seq) return;

        if (!bytes) {
          card.appendChild(el("pre", "mono", "(missing blob)"));
          grid.appendChild(card);
          continue;
        }

        if (mime.startsWith("image/")) {
          const u = toObjectURL(bytes, mime);
          urls.add(u);
          const img = el("img", "", "");
          img.src = u;
          img.alt = String(it?.title || "image");
          card.appendChild(img);
        } else if (mime.startsWith("audio/")) {
          const u = toObjectURL(bytes, mime);
          urls.add(u);
          const audio = el("audio", "", "");
          audio.controls = true;
          audio.src = u;
          card.appendChild(audio);
        } else {
          let text = null;
          try { text = new TextDecoder().decode(bytes); } catch { text = null; }
          card.appendChild(el("pre", "mono", text ? text.slice(0, 900) : `(binary: ${bytes.length} bytes)`));
        }

        grid.appendChild(card);
      }
    }

    return {
      async update({ inputs, ctx }) {
        await render({ inputs, ctx });
      },
      unmount() {
        revokeAll();
        clearEl(root);
      }
    };
  }
};

export default withChoreography(bundle);

// adapters/web/floating-drawer.js
//
// Lightweight collapsible-drawer wrapper for floating side panels (theme
// knobs, run review). Wraps a host element + content with:
//   - a header bar containing a label + chevron toggle
//   - a collapsed state that shows only the chevron pill
//   - auto-collapse below a viewport breakpoint
//   - persistent open/closed state in localStorage
//
// The drawer never blocks the underlying app: even fully expanded it is
// `position: fixed` against an edge, and collapsing it shrinks to a small
// floating chip that the user can click to re-open.

const COLLAPSE_BREAKPOINT_PX = 1100;

function loadState(storageKey, defaultOpen) {
  try {
    if (typeof localStorage === "undefined") return defaultOpen;
    const raw = localStorage.getItem(storageKey);
    if (raw === "open") return true;
    if (raw === "collapsed") return false;
    return defaultOpen;
  } catch { return defaultOpen; }
}
function saveState(storageKey, open) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(storageKey, open ? "open" : "collapsed");
  } catch { /* ignore */ }
}

// Wraps `host` to be a fixed-position drawer at the given edge
// (`"bottom-right" | "top-right" | "left"`). The host's existing children
// remain inside; we add a header bar on top with a label + collapse button.
// Returns { setOpen, toggle, isOpen, dispose }.
export function wrapAsFloatingDrawer({
  host,
  label = "Panel",
  edge = "bottom-right",
  storageKey = null,
  defaultOpen = true,
  collapseBelowPx = COLLAPSE_BREAKPOINT_PX
} = {}) {
  if (!host || typeof host.appendChild !== "function") {
    throw new Error("wrapAsFloatingDrawer: host element required");
  }
  const doc = host.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("wrapAsFloatingDrawer: document unavailable");

  // Outer wrapper — fixed to the chosen edge, manages open/closed state.
  const wrapper = doc.createElement("div");
  wrapper.dataset.dreamDrawer = label.toLowerCase().replace(/\s+/g, "-");
  Object.assign(wrapper.style, {
    position: "fixed",
    zIndex: "1100",
    display: "flex",
    flexDirection: "column",
    gap: "0",
    fontFamily: "var(--font-a, system-ui, sans-serif)"
  });
  if (edge === "bottom-right") {
    Object.assign(wrapper.style, { right: "16px", bottom: "16px", maxWidth: "min(360px, calc(100vw - 32px))", maxHeight: "calc(100vh - 32px)" });
  } else if (edge === "top-right") {
    Object.assign(wrapper.style, { right: "16px", top: "16px", maxWidth: "min(420px, calc(100vw - 32px))", maxHeight: "calc(100vh - 32px)" });
  } else {
    Object.assign(wrapper.style, { left: "16px", bottom: "16px", maxWidth: "min(360px, calc(100vw - 32px))", maxHeight: "calc(100vh - 32px)" });
  }

  // Header (always visible — includes the toggle).
  const header = doc.createElement("button");
  header.type = "button";
  Object.assign(header.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "8px 12px",
    border: "1px solid var(--theme-color-borderDefault, rgba(255,255,255,0.18))",
    borderRadius: "var(--theme-radius-md, 8px)",
    background: "var(--theme-color-surfaceElevated, #162033)",
    color: "var(--theme-color-fgPrimary, #E9EEF7)",
    cursor: "pointer",
    fontSize: "12px",
    fontWeight: "600",
    width: "100%",
    minWidth: "120px"
  });
  const headerLabel = doc.createElement("span");
  headerLabel.textContent = label;
  const chevron = doc.createElement("span");
  chevron.style.fontSize = "10px";
  chevron.style.opacity = "0.7";
  chevron.textContent = "▾";
  header.appendChild(headerLabel);
  header.appendChild(chevron);

  // Body container — wraps the original host content. We do NOT move host
  // out of its original parent; instead we move host INTO the wrapper, then
  // wrapper into the original parent. This keeps any cached references
  // valid.
  const originalParent = host.parentNode;
  const originalNextSibling = host.nextSibling;
  if (originalParent) originalParent.insertBefore(wrapper, originalNextSibling);
  Object.assign(host.style, {
    overflow: "auto",
    maxHeight: "calc(100vh - 96px)",
    transition: "max-height var(--theme-motion-duration-base, 220ms) var(--theme-motion-ease-standard, ease)"
  });
  wrapper.appendChild(header);
  wrapper.appendChild(host);

  let open = loadState(storageKey, defaultOpen);
  let userOverride = false;

  function applyOpenState() {
    chevron.textContent = open ? "▾" : "▸";
    host.style.display = open ? "" : "none";
    if (open) {
      Object.assign(wrapper.style, { maxHeight: "calc(100vh - 32px)" });
    } else {
      Object.assign(wrapper.style, { maxHeight: "auto" });
    }
  }

  function setOpen(next, { silent = false } = {}) {
    if (open === next) return;
    open = next;
    if (!silent) {
      userOverride = true;
      if (storageKey) saveState(storageKey, open);
    }
    applyOpenState();
  }

  function toggle() {
    setOpen(!open);
  }

  header.addEventListener("click", () => toggle());

  // Auto-collapse on narrow viewports unless the user has explicitly
  // toggled (in which case their preference wins). Wide viewports never
  // auto-open — the drawer stays closed until the user clicks.
  function handleViewport() {
    if (userOverride) return;
    if (typeof window === "undefined") return;
    if (open && window.innerWidth < collapseBelowPx) {
      setOpen(false, { silent: true });
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("resize", handleViewport);
    handleViewport();
  }

  applyOpenState();

  return {
    wrapper,
    header,
    setOpen,
    toggle,
    get isOpen() { return open; },
    dispose() {
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", handleViewport);
      }
      try { wrapper.remove(); } catch { /* ignore */ }
    }
  };
}

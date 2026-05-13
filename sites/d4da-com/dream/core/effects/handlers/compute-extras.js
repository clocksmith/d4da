// core/effects/handlers/compute-extras.js
//
// GPU.Run (WebGPU compute), GL.Run (WebGL2 compute fallback), WASM.Run
// (WebAssembly module instantiation), NN.Run (WebNN graph dispatch),
// XR.Frame (WebXR frame loop, streaming), OffscreenRender (OffscreenCanvas
// dispatch).

import { EffectStream } from "../effect-stream.js";

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makeGPURunHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.gpu?.requestAdapter) return { ok: false, error: { code: "gpu_run.unavailable", message: "GPU.Run: navigator.gpu unavailable" } };
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return { ok: false, error: { code: "gpu_run.no_adapter", message: "GPU.Run: no GPU adapter available" } };
    const device = await adapter.requestDevice();
    return { ok: true, code: String(eff?.args?.code || ""), adapter: { isFallback: !!adapter.isFallbackAdapter }, deviceLabel: device?.label || null };
  };
}

export function makeGLRunHandler({ document: docInjected = null } = {}) {
  return async (eff) => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    const canvas = doc?.createElement?.("canvas");
    const gl = canvas?.getContext?.("webgl2");
    if (!gl) return { ok: false, error: { code: "gl_run.unavailable", message: "GL.Run: WebGL2 unavailable" } };
    return { ok: true, code: String(eff?.args?.code || ""), maxTextureSize: gl.getParameter ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : null };
  };
}

export function makeWASMRunHandler({ wasmFactory = null } = {}) {
  return async (eff) => {
    const args = eff?.args || {};
    const code = String(args.code || "");
    if (!code) return { ok: false, error: { code: "wasm_run.no_code", message: "WASM.Run: args.code identifier required" } };
    if (typeof wasmFactory === "function") {
      const out = await wasmFactory({ code, params: args.params, shaderHash: args.shaderHash });
      return { ok: true, code, ...(out || {}) };
    }
    if (typeof globalThis.WebAssembly?.instantiate !== "function") return { ok: false, error: { code: "wasm_run.unavailable", message: "WASM.Run: WebAssembly unavailable" } };
    return { ok: true, code, note: "WASM.Run accepted by runtime; production wiring requires a wasmFactory that maps code identifiers to compiled modules" };
  };
}

export function makeNNRunHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (typeof nav?.ml?.createContext !== "function") return { ok: false, error: { code: "nn_run.unavailable", message: "NN.Run: navigator.ml unavailable" } };
    const ctx = await nav.ml.createContext();
    return { ok: true, opId: String(eff?.args?.opId || ""), deviceType: ctx?.deviceType || null };
  };
}

export function makeXRFrameHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.xr?.requestSession) return { ok: false, error: { code: "xr_frame.unavailable", message: "XR.Frame: navigator.xr unavailable" } };
    const sessionMode = String(eff?.args?.session || "inline");
    const session = await nav.xr.requestSession(sessionMode);
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "XR.Frame" });
    stream.setMeta({ session: sessionMode });
    let cancelled = false;
    const onFrame = (time) => {
      if (cancelled) return;
      stream.emit({ kind: "frame", at: new Date().toISOString(), time });
      session.requestAnimationFrame?.(onFrame);
    };
    session.requestAnimationFrame?.(onFrame);
    return {
      ok: true,
      stream,
      cancel: async (reason = "cancel") => {
        cancelled = true;
        try { await session.end?.(); } catch (_) {}
        stream.close(reason);
      }
    };
  };
}

export function makeOffscreenRenderHandler({ document: docInjected = null } = {}) {
  return async (eff) => {
    const args = eff?.args?.frameOpts || {};
    const Off = typeof globalThis.OffscreenCanvas === "function" ? globalThis.OffscreenCanvas : null;
    if (!Off) {
      const doc = docInjected || (typeof document !== "undefined" ? document : null);
      if (!doc?.createElement) return { ok: false, error: { code: "offscreen_render.unavailable", message: "OffscreenRender: OffscreenCanvas + document fallback both unavailable" } };
      const canvas = doc.createElement("canvas");
      canvas.width = Number(args.width) || 256;
      canvas.height = Number(args.height) || 256;
      return { ok: true, mode: "fallback_canvas", width: canvas.width, height: canvas.height };
    }
    const off = new Off(Number(args.width) || 256, Number(args.height) || 256);
    return { ok: true, mode: "offscreen", width: off.width, height: off.height };
  };
}

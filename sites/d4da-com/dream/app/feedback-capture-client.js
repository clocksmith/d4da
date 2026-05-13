function feedbackBundleEndpoint() {
  try {
    return new URL("../api/feedback/bundle", window.location.href).toString();
  } catch {
    return "/dream/api/feedback/bundle";
  }
}

export function serverFeedbackCaptureAvailable() {
  return typeof window !== "undefined"
    && typeof fetch === "function"
    && /^https?:$/i.test(String(window.location?.protocol || ""));
}

export async function captureFeedbackBundle({ bundleType, payload } = {}) {
  if (!serverFeedbackCaptureAvailable()) {
    throw new Error("server feedback capture unavailable");
  }
  const res = await fetch(feedbackBundleEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bundleType, payload })
  });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok || body?.ok === false) {
    throw new Error(body?.error || `feedback capture failed (${res.status})`);
  }
  return body;
}

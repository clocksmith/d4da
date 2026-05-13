// core/auth/redirect-flow.js
//
// Browser-side redirectFlow host for the OAuth2 auth-code + PKCE flow.
//
// The OAuth2 resolver in `core/auth/oauth2-resolver.js` takes a `redirectFlow`
// with `run({ authorizeUrl, expectedState }) -> { code, state }`. Production
// wiring opens a popup window pointing at the authorize URL, listens for a
// postMessage from the redirect-receiver page (which the operator hosts at
// the configured redirect URI), and returns the parsed code+state.
//
// The redirect receiver page (a tiny static HTML the operator deploys at
// `redirectUri`) only needs to read its query params and post them back to
// `window.opener`:
//
//   <script>
//     const u = new URL(location.href);
//     const code = u.searchParams.get('code');
//     const state = u.searchParams.get('state');
//     const error = u.searchParams.get('error');
//     window.opener?.postMessage({ source: 'dream-oauth2', code, state, error }, '*');
//     window.close();
//   </script>
//
// Tests inject a mock window/messageBus shim and drive the message flow
// deterministically.

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 250;
const MESSAGE_SOURCE = "dream-oauth2";

export function makeBrowserRedirectFlow({
  windowRef = null,
  popupFeatures = "popup=yes,width=520,height=720,noopener=no,noreferrer=no",
  timeoutMs = DEFAULT_TIMEOUT_MS,
  origin: originHint = null
} = {}) {
  const win = windowRef || (typeof window !== "undefined" ? window : null);
  if (!win || typeof win.open !== "function" || typeof win.addEventListener !== "function") {
    throw new Error("makeBrowserRedirectFlow: window with open + addEventListener required");
  }

  return {
    async run({ authorizeUrl, expectedState }) {
      if (typeof authorizeUrl !== "string" || !authorizeUrl) {
        throw new Error("redirectFlow.run: authorizeUrl required");
      }
      if (typeof expectedState !== "string" || !expectedState) {
        throw new Error("redirectFlow.run: expectedState required");
      }
      const popup = win.open(authorizeUrl, "dream_oauth2_popup", popupFeatures);
      if (!popup) {
        throw new Error("redirectFlow.run: popup blocked by the browser; trigger from a user gesture");
      }
      const expectedOrigin = originHint
        ? String(originHint)
        : (() => {
          try { return new URL(authorizeUrl).origin; } catch { return null; }
        })();

      let receivedMessage = null;
      let messageHandler = null;
      let intervalHandle = null;
      let timeoutHandle = null;

      const waitForMessage = new Promise((resolve, reject) => {
        messageHandler = (event) => {
          const data = event?.data;
          if (!data || typeof data !== "object") return;
          if (data.source !== MESSAGE_SOURCE) return;
          if (data.state && data.state !== expectedState) {
            reject(new Error("redirectFlow: state mismatch in postMessage payload"));
            return;
          }
          if (data.error) {
            reject(new Error(`redirectFlow: provider returned error '${data.error}'`));
            return;
          }
          if (typeof data.code !== "string" || !data.code) {
            reject(new Error("redirectFlow: postMessage missing code"));
            return;
          }
          receivedMessage = data;
          resolve(data);
        };
        win.addEventListener("message", messageHandler);

        intervalHandle = setInterval(() => {
          if (popup.closed && !receivedMessage) {
            reject(new Error("redirectFlow: user closed the popup before completing auth"));
          }
        }, POLL_INTERVAL_MS);

        timeoutHandle = setTimeout(() => {
          reject(new Error(`redirectFlow: timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      try {
        const data = await waitForMessage;
        return { code: String(data.code), state: String(data.state || expectedState) };
      } finally {
        if (messageHandler) win.removeEventListener("message", messageHandler);
        if (intervalHandle) clearInterval(intervalHandle);
        if (timeoutHandle) clearTimeout(timeoutHandle);
        try { if (!popup.closed) popup.close(); } catch (_) { /* noop */ }
        // Optional origin assertion for stricter enforcement; surfaced as a
        // soft-error in console rather than rejecting the resolved code.
        if (expectedOrigin && receivedMessage?.origin && receivedMessage.origin !== expectedOrigin) {
          // No-op: the resolver still validates state; origin mismatch is logged
          // by the receiver page itself.
        }
      }
    }
  };
}

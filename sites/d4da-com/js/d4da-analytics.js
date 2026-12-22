// Optional world analytics. The build switch stays off until authorized.
// Basic Consent Mode: no provider script or requests before explicit consent.
(function installD4DAAnalytics(win) {
  'use strict';
  const DESTINATION = 'G-8QPKEV06ZP';
  const CONSENT_KEY = 'd4da:world-analytics-consent:v1';
  const COLLECTION_ENABLED = false;
  const SITE_ORIGIN = 'https://d4da.com';
  const BUCKETS = ['under_1s', '1_to_3s', '3_to_10s', '10s_or_more', 'unknown'];
  const inactive = Object.freeze({ ready: () => false, failed: () => false });

  function createGate({ browser = win, enabled = false, observeStorage = true } = {}) {
    let revision = 0;
    let revoked = false;
    const observers = new Set();
    const invalidate = () => { revision += 1; for (const observer of observers) observer(); };
    if (enabled && observeStorage) browser.addEventListener?.('storage', event => {
      if (event.key === null || event.key === CONSENT_KEY) invalidate();
    });
    function status() {
      if (enabled !== true) return 'off';
      try {
        if (revoked || browser.top !== browser.self
          || browser.navigator?.globalPrivacyControl === true
          || browser['ga-disable-' + DESTINATION] === true) return 'blocked';
        const stored = browser.localStorage.getItem(CONSENT_KEY);
        return stored === 'granted' ? 'allowed' : stored === 'denied' ? 'blocked' : 'awaiting_consent';
      } catch {
        return 'blocked';
      }
    }
    const eligible = () => status() === 'allowed';
    function choose(value) {
      if (!enabled) return false;
      if (value === 'denied') { revoked = true; invalidate(); }
      if (value === 'granted' && browser.navigator?.globalPrivacyControl === true) return false;
      try {
        browser.localStorage.setItem(CONSENT_KEY, value);
        if (value === 'granted') revoked = false;
        return true;
      } catch {
        return false;
      }
    }
    return Object.freeze({ eligible, status, revision: () => revision,
      observe: callback => observers.add(callback),
      grant: () => choose('granted'), revoke: () => choose('denied'),
    });
  }

  function createReadiness({ gate, send, now = () => win.performance.now() }) {
    if (typeof send !== 'function' || !gate?.eligible()) return inactive;
    const revision = gate.revision();
    const startedAt = now();
    const emit = (event, fields) => {
      if (!gate.eligible() || gate.revision() !== revision) return false;
      try { return send(DESTINATION, event, Object.freeze({ experience_id: 'world', ...fields })) !== false; }
      catch { return false; }
    };
    if (!emit('experience_start')) return inactive;
    let ended = false;
    function terminal(event, fields) {
      if (ended) return false;
      ended = true;
      const elapsed = now() - startedAt;
      const time_bucket = !Number.isFinite(elapsed) || elapsed < 0 ? 'unknown'
        : elapsed < 1000 ? 'under_1s' : elapsed < 3000 ? '1_to_3s'
          : elapsed < 10000 ? '3_to_10s' : '10s_or_more';
      return emit(event, { ...fields, time_bucket });
    }
    return Object.freeze({
      ready(backend) {
        const renderer = backend === 'webgpu' ? 'webgpu'
          : backend === 'webgl' || backend === 'fallback' ? 'fallback' : 'unknown';
        return terminal('experience_ready', { renderer });
      },
      failed() { return terminal('experience_outcome', { outcome: 'failed' }); },
    });
  }

  function createGoogleTagSender({ browser = win, gate }) {
    const disableKey = 'ga-disable-' + DESTINATION;
    const buffered = [];
    let script, layer, loaded = false, stopped = false;
    function stop() {
      stopped = true;
      buffered.length = 0;
      browser[disableKey] = true;
      if (!loaded && layer) layer.length = 0;
      script?.remove();
    }
    gate.observe(stop);
    function command() { layer.push(arguments); }
    function emit(name, fields) {
      command('event', name, { ...fields, send_to: DESTINATION,
        page_location: 'https://d4da.com/', page_referrer: '', page_title: 'D4DA World' });
    }
    return function send(destination, name, fields) {
      if (stopped || !gate.eligible() || destination !== DESTINATION || fields?.experience_id !== 'world') return false;
      const clean = { experience_id: 'world' };
      if (name === 'experience_ready' || name === 'experience_outcome') {
        if (!BUCKETS.includes(fields.time_bucket)) return false;
        clean.time_bucket = fields.time_bucket;
        if (name === 'experience_ready') {
          if (!['webgpu', 'fallback', 'unknown'].includes(fields.renderer)) return false;
          clean.renderer = fields.renderer;
        } else {
          if (fields.outcome !== 'failed') return false;
          clean.outcome = 'failed';
        }
      } else if (name !== 'experience_start') return false;
      if (loaded) { emit(name, clean); return true; }
      if (buffered.length >= 2 || (!script && (browser.dataLayer != null || browser.gtag != null))) return false;
      buffered.push([name, clean]);
      if (script) return true;
      const revision = gate.revision();
      script = browser.document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + DESTINATION;
      layer = browser.dataLayer = [];
      command('consent', 'default', { analytics_storage: 'granted',
        ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      command('js', new Date());
      command('config', DESTINATION, { send_page_view: false,
        allow_google_signals: false, allow_ad_personalization_signals: false,
        page_location: 'https://d4da.com/', page_referrer: '', page_title: 'D4DA World' });
      script.addEventListener('load', () => {
        if (stopped || gate.revision() !== revision || !gate.eligible()) { stop(); return; }
        loaded = true;
        for (const [event, payload] of buffered.splice(0)) emit(event, payload);
      }, { once: true });
      script.addEventListener('error', stop, { once: true });
      browser.document.head.append(script);
      return true;
    };
  }

  function mountPreferences(gate) {
    if (!win.document?.body || win.top !== win.self || win.navigator?.globalPrivacyControl === true) return;
    const details = win.document.createElement('details');
    details.style.cssText = 'position:fixed;bottom:1rem;right:1rem;z-index:20;padding:.5rem;background:Canvas;color:CanvasText';
    const summary = win.document.createElement('summary');
    const notice = win.document.createElement('p');
    const allow = win.document.createElement('button');
    const revoke = win.document.createElement('button');
    const status = win.document.createElement('p');
    summary.textContent = 'Analytics preferences';
    notice.textContent = 'Optional: share whether the D4DA world starts, roughly how long startup takes, and the renderer category. Google Analytics may use cookies or browser identifiers, device information, and approximate location. You can turn this off anytime.';
    status.setAttribute('role', 'status');
    const updateStatus = () => { status.textContent = gate.eligible() ? 'Analytics is allowed in this browser.' : 'Analytics is off.'; };
    updateStatus();
    gate.observe(updateStatus);
    allow.type = revoke.type = 'button';
    allow.textContent = 'Allow analytics and reload';
    revoke.textContent = 'Turn analytics off';
    allow.addEventListener('click', event => {
      if (!event.isTrusted) return;
      if (gate.grant()) win.location.reload();
      else status.textContent = 'Consent could not be saved. Analytics stays off.';
    });
    revoke.addEventListener('click', event => {
      if (!event.isTrusted) return;
      if (gate.revoke()) win.location.reload();
      else status.textContent = 'Analytics stopped for this page, but the preference could not be saved.';
    });
    details.append(summary, notice, status, allow, revoke);
    win.document.body.append(details);
  }

  let gate, send;
  function beginWorld() {
    if (!COLLECTION_ENABLED || win.location?.origin !== SITE_ORIGIN) return inactive;
    if (!gate) {
      gate = createGate({ enabled: COLLECTION_ENABLED });
      send = createGoogleTagSender({ gate });
      mountPreferences(gate);
    }
    return createReadiness({ gate, send });
  }

  win.D4DAAnalytics = Object.freeze({
    track: () => false,
    isReady: () => false,
    consentStatus() {
      if (!COLLECTION_ENABLED || win.location?.origin !== SITE_ORIGIN) return 'off';
      return (gate || createGate({ enabled: true, observeStorage: false })).status();
    },
    pageView: () => false,
    beginWorld,
  });

  if (typeof module === 'object' && module.exports) {
    module.exports = { DESTINATION, CONSENT_KEY, COLLECTION_ENABLED,
      createGate, createReadiness, createGoogleTagSender };
  }
})(window);

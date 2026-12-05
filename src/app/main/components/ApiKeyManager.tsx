/**
 * API Key Manager Panel
 *
 * Lets users enter free-tier API keys for sources that require registration.
 * Keys are persisted in localStorage and passed to fetchers at fetch time.
 * Without keys, origin requests stay unavailable until the user explicitly
 * chooses a bundled example snapshot.
 */

import type { FunctionComponent } from 'preact';
import { useState, useCallback } from 'preact/hooks';
import {
  API_KEY_DEFS,
  getApiKey,
  setApiKey,
  clearApiKey,
  type ApiKeyProvider,
} from '../../../lib/api-keys';

const PROVIDERS = Object.keys(API_KEY_DEFS) as ApiKeyProvider[];

interface RowState {
  draft: string;
  saved: boolean;
  visible: boolean;
}

function initRowState(): Record<ApiKeyProvider, RowState> {
  const out = {} as Record<ApiKeyProvider, RowState>;
  for (const p of PROVIDERS) {
    const existing = getApiKey(p);
    out[p] = { draft: existing ?? '', saved: !!existing, visible: false };
  }
  return out;
}

export const ApiKeyManager: FunctionComponent<{
  onKeysChange?: () => void;
  defaultOpen?: boolean;
  highlightProvider?: string | null;
}> = ({ onKeysChange, defaultOpen = true, highlightProvider = null }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [storageError, setStorageError] = useState('');
  const [rows, setRows] = useState<Record<ApiKeyProvider, RowState>>(initRowState);

  const configuredCount = PROVIDERS.filter((p) => rows[p]!.saved).length;

  const updateRow = useCallback((provider: ApiKeyProvider, patch: Partial<RowState>) => {
    setRows((prev) => ({ ...prev, [provider]: { ...prev[provider]!, ...patch } }));
  }, []);

  const handleSave = useCallback((provider: ApiKeyProvider) => {
    const draft = rows[provider]!.draft.trim();
    if (!draft) return;
    if (!setApiKey(provider, draft)) {
      setStorageError('Could not save this key. Allow local storage in your browser and try again.');
      return;
    }
    setStorageError('');
    updateRow(provider, { saved: true });
    onKeysChange?.();
  }, [rows, updateRow, onKeysChange]);

  const handleClear = useCallback((provider: ApiKeyProvider) => {
    if (!clearApiKey(provider)) {
      setStorageError('Could not remove this key. Allow local storage in your browser and try again.');
      return;
    }
    setStorageError('');
    updateRow(provider, { draft: '', saved: false, visible: false });
    onKeysChange?.();
  }, [updateRow, onKeysChange]);

  return (
    <div style={{ marginTop: 'var(--d4-space-6)' }}>
      <button
        type="button"
        aria-expanded={open}
        className="d4-btn d4-btn--ghost d4-section-title"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          Data provider keys
          {configuredCount > 0 && (
            <span className="d4-badge d4-badge--success" style={{ marginLeft: 'var(--d4-space-4)' }}>
              {configuredCount}/{PROVIDERS.length} saved
            </span>
          )}
        </span>
        <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
          {open ? 'Hide' : 'Show'}
        </span>
      </button>

      {storageError && <p role="alert">{storageError}</p>}
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--d4-space-4)' }}>
          {PROVIDERS.map((provider) => {
            const def = API_KEY_DEFS[provider];
            const row = rows[provider]!;
            const highlighted = highlightProvider === provider;
            return (
              <div
                key={provider}
                className="d4-card d4-card--elevated"
                style={{
                  padding: 'var(--d4-space-6)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--d4-space-4)',
                  borderColor: highlighted ? 'var(--d4-color-lime)' : undefined,
                }}
              >
                {/* Header row */}
                <div className="d4-flex d4-items-center d4-justify-between">
                  <div className="d4-flex d4-items-center" style={{ gap: 'var(--d4-space-4)' }}>
                    <span style={{ color: 'var(--d4-text-primary)', fontWeight: 600 }}>{def.label}</span>
                    {row.saved && (
                      <span className="d4-badge d4-badge--success">saved</span>
                    )}
                  </div>
                  <a
                    href={def.registrationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="d4-btn d4-btn--sm d4-btn--ghost"
                    style={{ fontSize: 'var(--d4-text-sm)' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    Get free key
                  </a>
                </div>

                {/* Unlocks */}
                <div className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
                  {def.hint} &mdash; unlocks: {def.unlocks.join(', ')}
                </div>

                {/* Input row */}
                <div className="d4-input-group">
                  <input
                    type={row.visible ? 'text' : 'password'}
                    className={`d4-input d4-input--sm ${row.saved ? 'd4-input--success' : ''}`}
                    aria-label={`${def.label} API key`}
                    placeholder={row.saved ? '(key saved)' : 'Paste key here...'}
                    value={row.draft}
                    onInput={(e) => updateRow(provider, { draft: (e.target as HTMLInputElement).value, saved: false })}
                    style={{ fontFamily: 'var(--d4-font-mono)' }}
                    spellcheck={false}
                    autocomplete="off"
                  />
                  <button
                    className="d4-btn d4-btn--sm d4-btn--ghost"
                    onClick={() => updateRow(provider, { visible: !row.visible })}
                    aria-label={`${row.visible ? 'Hide' : 'Show'} ${def.label} key`}
                    style={{ flexShrink: 0 }}
                  >
                    {row.visible ? '⊖' : '⊕'}
                  </button>
                  <button
                    className="d4-btn d4-btn--sm d4-btn--primary"
                    onClick={() => handleSave(provider)}
                    disabled={!row.draft.trim() || row.saved}
                    style={{ flexShrink: 0 }}
                  >
                    Save
                  </button>
                  {row.saved && (
                    <button
                      className="d4-btn d4-btn--sm d4-btn--ghost"
                      onClick={() => handleClear(provider)}
                      style={{ flexShrink: 0, color: 'var(--d4-color-error)' }}
                      aria-label={`Remove ${def.label} key`}
                    >
                      ✄
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

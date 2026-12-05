/**
 * API Key Manager
 *
 * Persists user-supplied API keys in localStorage so fetchers that require
 * free-tier registration tokens can use real data instead of demo fallbacks.
 *
 * Keys stored: noaa, epa, fred, bls
 */

const STORAGE_KEY = 'd4da_api_keys';

export type ApiKeyProvider = 'noaa' | 'epa' | 'fred' | 'bls' | 'eia';

export interface ApiKeyDef {
  label: string;
  registrationUrl: string;
  hint: string;
  /** Feeds unlocked by this key */
  unlocks: string[];
}

export const API_KEY_DEFS: Record<ApiKeyProvider, ApiKeyDef> = {
  noaa: {
    label: 'NOAA CDO',
    registrationUrl: 'https://www.ncdc.noaa.gov/cdo-web/token',
    hint: 'Free token — instant email delivery',
    unlocks: ['NYC/LA/Chicago Temperature', 'HDD/CDD Degree Days'],
  },
  epa: {
    label: 'AirNow (EPA)',
    registrationUrl: 'https://docs.airnowapi.org/account/request/',
    hint: 'Free key — approved within 1 business day',
    unlocks: ['NYC AQI', 'LA AQI'],
  },
  fred: {
    label: 'FRED',
    registrationUrl: 'https://fred.stlouisfed.org/docs/api/api_key.html',
    hint: 'Free key — instant, raises rate limits',
    unlocks: ['Fed Funds Rate', 'CPI', 'Unemployment Rate'],
  },
  bls: {
    label: 'BLS',
    registrationUrl: 'https://data.bls.gov/registrationEngine/',
    hint: 'Free registration — raises request limits',
    unlocks: ['Nonfarm Payrolls', 'BLS Unemployment'],
  },
  eia: {
    label: 'EIA (Energy)',
    registrationUrl: 'https://www.eia.gov/opendata/register.php',
    hint: 'Free key — instant, no approval needed',
    unlocks: ['US Solar Generation', 'Wind Generation', 'Coal', 'Natural Gas', 'Nuclear'],
  },
};

function loadKeys(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const decoded: unknown = raw ? JSON.parse(raw) : null;
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) return {};
    return Object.fromEntries(Object.entries(decoded).filter(([provider, key]) =>
      isApiKeyProvider(provider) && typeof key === 'string',
    ));
  } catch {
    return {};
  }
}

function saveKeys(keys: Record<string, string>): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
    return true;
  } catch {
    return false;
  }
}

export function getApiKey(provider: ApiKeyProvider): string | null {
  const val = loadKeys()[provider];
  return val && val.trim() ? val.trim() : null;
}

export function isApiKeyProvider(provider: string): provider is ApiKeyProvider {
  return Object.hasOwn(API_KEY_DEFS, provider);
}

export function setApiKey(provider: ApiKeyProvider, key: string): boolean {
  const keys = loadKeys();
  const trimmed = key.trim();
  if (trimmed) {
    keys[provider] = trimmed;
  } else {
    delete keys[provider];
  }
  return saveKeys(keys);
}

export function clearApiKey(provider: ApiKeyProvider): boolean {
  const keys = loadKeys();
  delete keys[provider];
  return saveKeys(keys);
}

/** Returns a snapshot of all currently configured providers. */
export function getConfiguredProviders(): ApiKeyProvider[] {
  const keys = loadKeys();
  return (Object.keys(API_KEY_DEFS) as ApiKeyProvider[]).filter(
    (p) => keys[p] && keys[p]!.trim(),
  );
}

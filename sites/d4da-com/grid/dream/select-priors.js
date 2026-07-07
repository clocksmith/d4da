import { makeEmbedProvider } from './embed.js';

const providerCache = new WeakMap();

function corpusOf(components) {
  return components.map((c) => `${c.displayName} ${c.description} ${(c.tags || []).join(' ')}`);
}

function getDefaultProvider(components) {
  let provider = providerCache.get(components);
  if (provider) return provider;
  provider = makeEmbedProvider(corpusOf(components));
  providerCache.set(components, provider);
  return provider;
}

export function selectPriors({ intentText, components, profile, embedProvider }) {
  const provider = embedProvider || getDefaultProvider(components);
  const intentVec = provider.encode(intentText);
  const ranked = [];
  for (const c of components) {
    const text = `${c.displayName} ${c.description} ${(c.tags || []).join(' ')}`;
    const cv = provider.encode(text);
    let score = provider.score(intentVec, cv);
    score += (profile?.boosts?.[c.componentId] || 0);
    ranked.push({ component: c, score });
  }
  ranked.sort((a, b) => b.score - a.score);

  const required = (profile?.required || [])
    .map((id) => components.find((c) => c.componentId === id))
    .filter(Boolean);
  for (const req of required) {
    if (!ranked.find((r) => r.component.componentId === req.componentId)) {
      ranked.unshift({ component: req, score: 1 });
    }
  }
  return ranked;
}

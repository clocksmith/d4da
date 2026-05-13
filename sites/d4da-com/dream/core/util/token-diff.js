// Compute a token patch between two token-id arrays.
//
// This is used by streaming intent ingestion: when the user's text changes,
// we re-tokenize and compute the minimal rollback+append sequence.
export function diffTokens(prevIds, nextIds) {
  const a = Array.isArray(prevIds) ? prevIds : [];
  const b = Array.isArray(nextIds) ? nextIds : [];

  const n = Math.min(a.length, b.length);
  let lcp = 0;
  while (lcp < n && a[lcp] === b[lcp]) lcp++;

  const truncateTo = lcp;
  const append = b.slice(lcp);

  return {
    lcp,
    truncateTo,
    append,
  };
}


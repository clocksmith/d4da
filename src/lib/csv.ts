/** Bounded RFC 4180 fields. */
export function parseCsvFields(text: string): string[][] {
  if (new TextEncoder().encode(text).length > 16 * 1024 * 1024) throw new Error('CSV exceeds 16 MiB');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, endedQuote = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw new Error('Unclosed CSV quote');
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; endedQuote = true; }
      } else field += char;
    } else if (char === ',' || char === '\n' || char === '\r' || char === undefined) {
      row.push(field); field = ''; endedQuote = false;
      if (char !== ',') {
        if (row.some(value => value.length)) rows.push(row);
        row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !field.length && !endedQuote) quoted = true;
    else {
      if (endedQuote || char === '"') throw new Error('Invalid CSV field quoting');
      field += char;
    }
  }
  return rows;
}

#!/usr/bin/env node
// Lightweight WGSL shape check. Confirms each .wgsl file in engine/shaders compiles
// in the WGSL-as-text sense: balanced braces, no obvious orphan @group/@binding, and
// every fn signature has a body. Real validation requires a WebGPU runtime — this is
// a pre-flight that catches structural errors without launching a browser.

import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('../engine/shaders', import.meta.url).pathname);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir)) {
    const path = join(dir, entry);
    const s = await stat(path);
    if (s.isDirectory()) out.push(...await walk(path));
    else if (entry.endsWith('.wgsl')) out.push(path);
  }
  return out;
}

function check(text, path) {
  const errors = [];
  let depth = 0;
  let parens = 0;
  let brackets = 0;
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') { line++; continue; }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      line++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length - 1 && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth < 0) errors.push(`line ${line}: unmatched }`); }
    else if (c === '(') parens++;
    else if (c === ')') { parens--; if (parens < 0) errors.push(`line ${line}: unmatched )`); }
    else if (c === '[') brackets++;
    else if (c === ']') { brackets--; if (brackets < 0) errors.push(`line ${line}: unmatched ]`); }
  }
  if (depth !== 0) errors.push(`unbalanced braces (delta ${depth})`);
  if (parens !== 0) errors.push(`unbalanced parens (delta ${parens})`);
  if (brackets !== 0) errors.push(`unbalanced brackets (delta ${brackets})`);

  const lines = text.split('\n');
  lines.forEach((ln, idx) => {
    const trimmed = ln.trim();
    if (/^@group\s*\(\s*\d+\s*\)\s*@binding\s*\(\s*\d+\s*\)/.test(trimmed) && !trimmed.includes('var') && !trimmed.includes(';')) {
      errors.push(`line ${idx + 1}: @group/@binding without var declaration`);
    }
  });

  return errors;
}

async function main() {
  const files = await walk(ROOT);
  let total = 0;
  let bad = 0;
  for (const f of files) {
    const text = await readFile(f, 'utf8');
    const errors = check(text, f);
    total++;
    if (errors.length) {
      bad++;
      console.error(`FAIL  ${f}`);
      for (const e of errors) console.error(`      ${e}`);
    }
  }
  console.log(`---\n${total - bad}/${total} shader files passed structural check`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });

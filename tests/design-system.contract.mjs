import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = "sites/d4da-com/styles/world-os.css";
const TOKEN_FILE = "sites/d4da-com/styles/tokens.css";
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const clean = text => text.replace(/\/\*[\s\S]*?\*\//g, '');
const imports = text => [...clean(text).matchAll(/@import\s+['"]([^'"]+)['"]\s*;/g)].map(match => match[1]);
function closure(file, stack = []) {
  assert.ok(!stack.includes(file), 'stylesheet import cycle: ' + [...stack, file].join(' -> '));
  const text = read(file);
  const children = imports(text).flatMap(ref => {
    assert.ok(ref.startsWith('.'), 'local relative stylesheet import required: ' + ref);
    const cleanRef = ref.split('?')[0];
    const child = path.normalize(path.join(path.dirname(file), cleanRef));
    assert.ok(!child.startsWith('..'), 'stylesheet escapes repository: ' + child);
    return closure(child, [...stack, file]);
  });
  return [{file, text}, ...children];
}

test('public stylesheet resolves the owned design layers without duplicate loading', () => {
  const files = closure(ENTRY).map(row => row.file);
  assert.equal(new Set(files).size, files.length);
  for (const layer of ["tokens.css","primitives.css","components.css","compositions/world.css"]) assert.ok(imports(read(ENTRY)).some(ref => ref.split('?')[0].endsWith(layer)), layer);
  assert.equal(clean(read(ENTRY)).replace(/@import\s+['"][^'"]+['"]\s*;/g, '').trim(), '', 'entry is composition only');
});

test('literal paint values belong to tokens, not component and page rules', () => {
  const files = closure(ENTRY);
  const tokens = read(TOKEN_FILE);
  const definitions = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]));
  for (const {file, text} of files) {
    if (file === TOKEN_FILE) continue;
    const css = clean(text).replace(/url\([^)]*\)/g, '');
    const values = [...css.matchAll(/(?:^|[;{])\s*[-\w]+\s*:\s*([^;{}]+)/g)].map(match => match[1]).join('\n');
    assert.doesNotMatch(values, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[-.\d]/i, file + ' must consume paint tokens');
    for (const [, name] of css.matchAll(/var\(\s*(--[\w-]*paint-[\w-]+)/g)) assert.ok(definitions.has(name), file + ': missing ' + name);
  }
});

test('page entries use stylesheets instead of inline stylesheet forks', () => {
  for (const file of ["sites/d4da-com/index.html","sites/d4da-com/data/index.html"]) assert.doesNotMatch(read(file), /<style(?:\s|>)/i, file);
});

test('the data application composes controls and binds its panel to design tokens', () => {
  const files = closure('src/styles/index.css');
  assert.ok(files.some(row => row.file === 'src/styles/base.css'));
  assert.ok(files.some(row => row.file === 'src/styles/components/buttons.css'));
  assert.ok(files.some(row => row.file === 'src/styles/compositions/main-app.css'));
  const app = read('src/app/main/MainApp.tsx');
  assert.match(app, /className="d4-system-scrim"/);
  assert.match(app, /data-open=\{panelView !== null/);
  const panel = read('src/styles/compositions/main-app.css');
  assert.match(panel, /\.d4-system-panel\[data-open='true'\]/);
  assert.match(panel, /var\(--d4-system-panel-shadow\)/);
  const tokens = read('src/styles/tokens.css');
  for (const {file, text} of files.filter(row => row.file !== 'src/styles/tokens.css')) {
    const values = [...clean(text).replace(/url\([^)]*\)/g, '').matchAll(/(?:^|[;{])\s*[-\w]+\s*:\s*([^;{}]+)/g)].map(match => match[1]).join('\n');
    assert.doesNotMatch(values, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[-.\d]/i, file);
    for (const [, name] of text.matchAll(/var\(\s*(--d4-[\w-]+)/g)) assert.ok(tokens.includes(name + ':'), file + ': ' + name);
  }
});

test('About and the compatibility route resolve the shared world palette', () => {
  for (const page of ['about', 'data']) {
    const rows = closure(`sites/d4da-com/styles/${page}.css`);
    assert.ok(rows.some(row => row.file === TOKEN_FILE));
    assert.ok(rows.some(row => row.file.endsWith(`/compositions/${page}.css`)));
  }
});

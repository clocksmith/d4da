import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import policy from '../../../emoji.json';
import packageJson from '../../../package.json';

const eslint = new ESLint();
const errors = async (code: string, filePath = 'src/lint-rules-fixture.tsx') => {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(({ severity }) => severity === 2).map(({ ruleId }) => ruleId);
};

const party = String.fromCodePoint(0x1f389);
const check = String.fromCodePoint(0x2705);
const warning = String.fromCodePoint(0x26a0, 0xfe0f);

describe('lint rules from emoji.json, AGENTS.md and the no-eval policy', () => {
  it.each([
    ['string', `export const a = '${party}';`],
    ['template literal', `export const a = (n: number) => \`${check} \${n}\`;`],
    ['JSX text', `export const a = <b>${check} done</b>;`],
    ['presentation selector', `export const a = '${warning}';`],
  ])('rejects emoji in a %s', async (_, code) => {
    expect(await errors(code)).toEqual(['no-restricted-syntax']);
  });

  it('accepts approved symbols', async () => {
    expect(policy.allowEmoji).toBe(false);
    expect(policy.symbols).toEqual(expect.arrayContaining(['●', '★', '☁', '▲', '☒']));
    expect(await errors('export const a = ' + JSON.stringify(policy.symbols.join(' ')) + ';')).toEqual([]);
  });

  it.each([
    ['eval("1")', 'no-eval'],
    ['window.eval("1")', 'no-eval'],
    ['new Function("return 1")()', 'no-new-func'],
    ['setTimeout("run()", 1)', 'no-implied-eval'],
  ])('rejects %s', async (code, rule) => {
    expect(await errors(`${code};`)).toContain(rule);
  });

  it('lets only the storage worker load DuckDB', async () => {
    expect(await errors("import '@duckdb/duckdb-wasm';")).toEqual(['no-restricted-imports']);
    expect(await errors("import '@duckdb/duckdb-wasm/dist/duckdb-browser.mjs';")).toEqual(['no-restricted-imports']);
    expect(await errors("void import('@duckdb/duckdb-wasm');")).toEqual(['no-restricted-syntax']);
    expect(await errors('void import(`@duckdb/duckdb-wasm`);')).toEqual(['no-restricted-syntax']);
    expect(await errors("void import('@duckdb/duckdb-wasm-other');")).toEqual([]);
    expect(await errors("import '@duckdb/duckdb-wasm';", 'src/lib/db_internal.ts')).toEqual([]);
    expect(await errors("void import('@duckdb/duckdb-wasm');", 'src/lib/db_internal.ts')).toEqual([]);
    expect(await errors(`export const a = '${party}';`, 'src/lib/db_internal.ts')).toEqual(['no-restricted-syntax']);
  });

  it('refuses values written into SQL text', async () => {
    expect(await errors('export const f = (c: any, id: string) => c.query(`SELECT * FROM t WHERE id = ${id}`);')).toEqual(['no-restricted-syntax']);
    expect(await errors('export const f = (c: any) => c.prepare(`SELECT * FROM t WHERE id = ?`);', 'src/lib/db_internal.ts')).toEqual([]);
  });

  it('has no second model runtime (AGENTS.md: no ONNX or hosted inference)', () => {
    const { dependencies, devDependencies } = packageJson;
    expect(Object.keys({ ...dependencies, ...devDependencies }).filter((name) => /onnx|transformers|openai|anthropic|generative-ai|genai|web-llm|tensorflow|wllama|mistralai|cohere|ollama|ai-sdk|huggingface/.test(name))).toEqual([]);
  });

  it('accepts a timer with a function', async () => {
    expect(await errors('setTimeout(() => undefined, 1);')).toEqual([]);
  });
});

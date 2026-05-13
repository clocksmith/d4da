import assert from 'node:assert/strict';
import { RANDOM_INTENT_PROMPTS, validateRandomIntentPrompts } from './random-prompts.js';

const validation = validateRandomIntentPrompts(RANDOM_INTENT_PROMPTS);
assert.equal(validation.ok, true, validation.errors.join('\n'));

console.log(`random prompts: ${RANDOM_INTENT_PROMPTS.length}/256 valid`);

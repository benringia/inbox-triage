import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SYSTEM_PROMPT } from '../src/triage/prompt.ts';
import { TriageSchema } from '../src/triage/schema.ts';

test('the prompt shows the budget shape the schema expects', () => {
  const example = SYSTEM_PROMPT.match(/\{"amount"[^}]*\}/)?.[0];
  assert.ok(example, 'no budget example in the prompt');
  assert.ok(TriageSchema.shape.budget.safeParse(JSON.parse(example)).success);
});

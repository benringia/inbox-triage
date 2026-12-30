import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createProvider } from '../src/llm/index.ts';

/** Run one completion against a fake fetch and return the request body sent. */
async function sentBody(t: TestContext, env: NodeJS.ProcessEnv) {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] })),
  );
  await createProvider(env).complete({ system: 's', user: 'u' });
  return JSON.parse(String(fetchMock.mock.calls[0].arguments[1]?.body));
}

test('ollama requests turn thinking off', async (t) => {
  const body = await sentBody(t, { LLM_PROVIDER: 'ollama' });
  assert.equal(body.reasoning_effort, 'none');
});

test('other OpenAI-style providers are not sent reasoning_effort', async (t) => {
  const body = await sentBody(t, { LLM_PROVIDER: 'groq', GROQ_API_KEY: 'test-key' });
  assert.equal('reasoning_effort' in body, false);
});

// qwen3:4b's template opens <think> even with thinking off. In JSON mode the model then loops on blank lines
// until Ollama aborts, so the request closes the think block itself.
test('ollama qwen3 requests end with a closed think block', async (t) => {
  const body = await sentBody(t, { LLM_PROVIDER: 'ollama', LLM_MODEL: 'qwen3:4b' });
  assert.deepEqual(body.messages.at(-1), { role: 'assistant', content: '<think>\n\n</think>\n\n' });
  assert.equal(body.messages.length, 3);
});

test('other ollama models get no prefilled reply', async (t) => {
  const body = await sentBody(t, { LLM_PROVIDER: 'ollama', LLM_MODEL: 'llama3.2:3b' });
  assert.equal(body.messages.at(-1).role, 'user');
});

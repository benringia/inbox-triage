import { AnthropicProvider } from './anthropic.ts';
import { MockProvider } from './mock.ts';
import { OpenAICompatibleProvider } from './openaiCompatible.ts';
import type { LLMProvider } from './types.ts';

const DEFAULT_MODELS: Record<string, string> = {
  ollama: 'qwen3:8b',
  gemini: 'gemini-2.5-flash',
  groq: 'llama-3.3-70b-versatile',
  anthropic: 'claude-haiku-5-5',
};

/** Build the provider named in .env (LLM_PROVIDER, LLM_MODEL and the matching key). */
export function createProvider(env: NodeJS.ProcessEnv = process.env): LLMProvider {
  const name = (env.LLM_PROVIDER || 'mock').toLowerCase();
  const model = env.LLM_MODEL || DEFAULT_MODELS[name];
  const need = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`${key} is missing. Add it to .env (see .env.example).`);
    return value;
  };

  switch (name) {
    case 'mock':
      return new MockProvider();
    case 'ollama':
      // Thinking off: models like qwen3 otherwise spend the whole token limit reasoning and return no JSON.
      // qwen3:4b's template opens <think> regardless, and JSON mode then loops on blank lines until Ollama aborts,
      // so the reply starts with the block already closed.
      return new OpenAICompatibleProvider(
        'ollama',
        model,
        env.OLLAMA_BASE_URL || 'http://localhost:11434/v1',
        undefined,
        { reasoning_effort: 'none' },
        model.startsWith('qwen3:') ? '<think>\n\n</think>\n\n' : undefined,
      );
    case 'gemini':
      return new OpenAICompatibleProvider('gemini', model, 'https://generativelanguage.googleapis.com/v1beta/openai', need('GEMINI_API_KEY'));
    case 'groq':
      return new OpenAICompatibleProvider('groq', model, 'https://api.groq.com/openai/v1', need('GROQ_API_KEY'));
    case 'anthropic':
      return new AnthropicProvider(model, need('ANTHROPIC_API_KEY'));
    default:
      throw new Error(`Unknown LLM_PROVIDER "${name}". Use mock, ollama, gemini, groq or anthropic.`);
  }
}

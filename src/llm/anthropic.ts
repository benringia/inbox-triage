import { postJson } from './http.ts';
import type { CompletionRequest, CompletionResult, LLMProvider } from './types.ts';

/** Claude through the Messages API. The key stays on the server, never in a browser. */
export class AnthropicProvider implements LLMProvider {
  name = 'anthropic';

  constructor(public model: string, private apiKey: string) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const started = performance.now();
    const data = await postJson(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      {
        model: this.model,
        max_tokens: req.maxTokens ?? 1024,
        temperature: 0,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
      },
    );

    const text = (data.content ?? [])
      .filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text)
      .join('');

    return {
      text,
      usage: {
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      },
      ms: Math.round(performance.now() - started),
    };
  }
}

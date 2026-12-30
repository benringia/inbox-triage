import { postJson } from './http.ts';
import type { CompletionRequest, CompletionResult, LLMProvider } from './types.ts';

/**
 * Ollama, Gemini and Groq all accept the OpenAI Chat Completions format,
 * so one provider covers all three.
 */
export class OpenAICompatibleProvider implements LLMProvider {
  constructor(
    public name: string,
    public model: string,
    private baseUrl: string,
    private apiKey?: string,
    private extraBody: Record<string, unknown> = {},
    /** Text the model's reply is taken to start with. */
    private prefill?: string,
  ) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const started = performance.now();
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;

    const data = await postJson(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, headers, {
      model: this.model,
      max_tokens: req.maxTokens ?? 1024,
      temperature: 0,
      ...this.extraBody,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
        ...(this.prefill ? [{ role: 'assistant', content: this.prefill }] : []),
      ],
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
    });

    return {
      text: data.choices?.[0]?.message?.content ?? '',
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      },
      ms: Math.round(performance.now() - started),
    };
  }
}

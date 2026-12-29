export interface CompletionRequest {
  system: string;
  user: string;
  /** Ask the model for a JSON object, where the provider supports it. */
  json?: boolean;
  maxTokens?: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface CompletionResult {
  text: string;
  usage: Usage;
  ms: number;
}

export interface LLMProvider {
  /** "ollama", "gemini", "groq", "anthropic" or "mock" */
  name: string;
  model: string;
  complete(req: CompletionRequest): Promise<CompletionResult>;
}

/** An error worth retrying (rate limit, timeout, server error). */
export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableError';
  }
}

import type { InkConfig } from "../config.js";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatClient {
  complete(messages: ChatMessage[]): Promise<string>;
}

export interface OpenAIChatClientOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  modelTimeoutMs: number;
}

export class ModelError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ModelError";
    this.status = status;
  }
}

export class OpenAIChatClient implements ChatClient {
  private readonly url: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly timeoutMs: number;

  constructor(options: OpenAIChatClientOptions) {
    if (!options.apiKey.trim()) throw new ModelError("INKSOUL_API_KEY is required");
    this.url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.maxTokens = options.maxTokens;
    this.timeoutMs = options.modelTimeoutMs;
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    const body = JSON.stringify({
      model: this.model,
      messages,
      max_tokens: this.maxTokens,
      temperature: 0.8,
      stream: false,
    });
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ModelError(`Model request failed: ${detail}`);
    }
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ModelError(`Failed to read model response: ${detail}`, response.status);
    }
    if (!response.ok) {
      let detail = "";
      try {
        const parsed = JSON.parse(text) as { error?: { message?: unknown } };
        if (typeof parsed.error?.message === "string") detail = parsed.error.message;
      } catch {
        // Keep the raw body as a fallback detail.
      }
      if (!detail) detail = text.trim().slice(0, 500);
      throw new ModelError(`Model HTTP ${response.status}: ${detail || response.statusText}`, response.status);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ModelError("Model returned invalid JSON", response.status);
    }
    const content = (parsed as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new ModelError("Model response did not contain a string message.content", response.status);
    }
    return content;
  }
}

export function createOpenAIChatClient(config: InkConfig): OpenAIChatClient {
  if (!config.apiKey) throw new ModelError("INKSOUL_API_KEY is required");
  return new OpenAIChatClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
    model: config.model,
    maxTokens: config.maxTokens,
    modelTimeoutMs: config.modelTimeoutMs,
  });
}

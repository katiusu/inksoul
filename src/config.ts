export interface InkConfig {
  apiKey?: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  maxTurns: number;
  modelTimeoutMs: number;
}

export const DEFAULT_CONFIG = {
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-chat",
  maxTokens: 8192,
  maxTurns: 6,
  modelTimeoutMs: 120000,
} as const;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^[1-9]\d*$/.test(raw)) throw new ConfigError(`${name} must be a positive integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new ConfigError(`${name} is too large`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): InkConfig {
  const baseUrl = (env.INKSOUL_BASE_URL?.trim() || DEFAULT_CONFIG.baseUrl).replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new ConfigError("INKSOUL_BASE_URL must start with http:// or https://");
  }
  return {
    apiKey: env.INKSOUL_API_KEY?.trim() || undefined,
    baseUrl,
    model: env.INKSOUL_MODEL?.trim() || DEFAULT_CONFIG.model,
    maxTokens: positiveInt(env, "INKSOUL_MAX_TOKENS", DEFAULT_CONFIG.maxTokens),
    maxTurns: positiveInt(env, "INKSOUL_MAX_TURNS", DEFAULT_CONFIG.maxTurns),
    modelTimeoutMs: positiveInt(env, "INKSOUL_MODEL_TIMEOUT_MS", DEFAULT_CONFIG.modelTimeoutMs),
  };
}

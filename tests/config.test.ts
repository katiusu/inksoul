import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigError, DEFAULT_CONFIG, loadConfig } from "../src/config.js";

test("loadConfig uses documented defaults", () => {
  const config = loadConfig({});
  assert.equal(config.apiKey, undefined);
  assert.equal(config.baseUrl, DEFAULT_CONFIG.baseUrl);
  assert.equal(config.model, DEFAULT_CONFIG.model);
  assert.equal(config.maxTokens, DEFAULT_CONFIG.maxTokens);
  assert.equal(config.maxTurns, DEFAULT_CONFIG.maxTurns);
  assert.equal(config.modelTimeoutMs, DEFAULT_CONFIG.modelTimeoutMs);
});

test("loadConfig reads environment overrides", () => {
  const config = loadConfig({
    INKSOUL_API_KEY: "  key  ",
    INKSOUL_BASE_URL: "http://localhost:9999/v1///",
    INKSOUL_MODEL: "custom",
    INKSOUL_MAX_TOKENS: "1234",
    INKSOUL_MAX_TURNS: "9",
    INKSOUL_MODEL_TIMEOUT_MS: "5000",
  });
  assert.equal(config.apiKey, "key");
  assert.equal(config.baseUrl, "http://localhost:9999/v1");
  assert.equal(config.model, "custom");
  assert.equal(config.maxTokens, 1234);
  assert.equal(config.maxTurns, 9);
  assert.equal(config.modelTimeoutMs, 5000);
});

test("loadConfig rejects malformed values", () => {
  assert.throws(() => loadConfig({ INKSOUL_BASE_URL: "ftp://x" }), ConfigError);
  assert.throws(() => loadConfig({ INKSOUL_MAX_TOKENS: "0" }), ConfigError);
  assert.throws(() => loadConfig({ INKSOUL_MAX_TURNS: "1.5" }), ConfigError);
  assert.throws(() => loadConfig({ INKSOUL_MODEL_TIMEOUT_MS: "-1" }), ConfigError);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ModelError,
  createOpenAIChatClient,
} from "../src/model/client.js";
import { startMockServer } from "./helpers.js";

test("sends an OpenAI-compatible request and returns the content", async (t) => {
  let capturedUrl = "";
  let capturedAuth: string | undefined;
  let capturedBody: unknown;
  const server = await startMockServer((request, body, response) => {
    capturedUrl = request.url ?? "";
    capturedAuth = request.headers.authorization;
    capturedBody = JSON.parse(body);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ choices: [{ message: { content: "模型回复" } }] }));
  });
  t.after(() => server.close());
  const client = createOpenAIChatClient({
    apiKey: "secret",
    baseUrl: server.url + "/v1/",
    model: "m",
    maxTokens: 123,
    maxTurns: 3,
    modelTimeoutMs: 5000,
  });
  const reply = await client.complete([{ role: "user", content: "你好" }]);
  assert.equal(reply, "模型回复");
  assert.equal(capturedUrl, "/v1/chat/completions");
  assert.equal(capturedAuth, "Bearer secret");
  assert.deepEqual(capturedBody, {
    model: "m",
    messages: [{ role: "user", content: "你好" }],
    max_tokens: 123,
    temperature: 0.8,
    stream: false,
  });
});

test("reports HTTP errors with the status and provider message", async (t) => {
  const server = await startMockServer((_request, _body, response) => {
    response.writeHead(401, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: { message: "invalid key" } }));
  });
  t.after(() => server.close());
  const client = createOpenAIChatClient({
    apiKey: "secret",
    baseUrl: server.url,
    model: "m",
    maxTokens: 123,
    maxTurns: 3,
    modelTimeoutMs: 5000,
  });
  await assert.rejects(client.complete([]), (error: unknown) => {
    assert.ok(error instanceof ModelError);
    assert.equal(error.status, 401);
    assert.match(error.message, /Model HTTP 401: invalid key/);
    return true;
  });
});

test("reports invalid JSON responses", async (t) => {
  const server = await startMockServer((_request, _body, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end("not json");
  });
  t.after(() => server.close());
  const client = createOpenAIChatClient({
    apiKey: "secret",
    baseUrl: server.url,
    model: "m",
    maxTokens: 123,
    maxTurns: 3,
    modelTimeoutMs: 5000,
  });
  await assert.rejects(client.complete([]), /invalid JSON/);
});

test("aborts a slow model request at the configured timeout", async (t) => {
  const server = await startMockServer((_request, _body, _response) => {
    // Deliberately never answer: the client should time out.
  });
  t.after(() => server.close());
  const client = createOpenAIChatClient({
    apiKey: "secret",
    baseUrl: server.url,
    model: "m",
    maxTokens: 123,
    maxTurns: 3,
    modelTimeoutMs: 50,
  });
  await assert.rejects(client.complete([]), /Model request failed/);
});

test("requires a non-empty API key", () => {
  assert.throws(
    () =>
      createOpenAIChatClient({
        apiKey: "",
        baseUrl: "http://127.0.0.1",
        model: "m",
        maxTokens: 123,
        maxTurns: 3,
        modelTimeoutMs: 5000,
      }),
    /INKSOUL_API_KEY is required/,
  );
});

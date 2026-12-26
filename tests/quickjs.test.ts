import { test } from "node:test";
import assert from "node:assert/strict";
import { QuickJsRuntime } from "../src/ptc/quickjs.js";
import type { InkApi } from "../src/workspace/run.js";

function makeApi() {
  const calls = {
    reads: [] as string[],
    writes: [] as Array<[string, string]>,
    appends: [] as Array<[string, string]>,
    replies: [] as string[],
  };
  const api: InkApi = {
    read(path) {
      calls.reads.push(path);
      return "content:" + path;
    },
    write(path, text) {
      calls.writes.push([path, text]);
    },
    append(path, text) {
      calls.appends.push([path, text]);
    },
    reply(text) {
      calls.replies.push(text);
    },
  };
  return { api, calls };
}

test("executes synchronous ink calls", async () => {
  const { api, calls } = makeApi();
  const runtime = await QuickJsRuntime.create({ timeoutMs: 2000 });
  const result = await runtime.execute(
    'const text = ink.read("input/brief.md"); ink.write("output/a.txt", text); ink.append("output/a.txt", "!"); ink.reply(text + "!");',
    api,
  );
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls.reads, ["input/brief.md"]);
  assert.deepEqual(calls.writes, [["output/a.txt", "content:input/brief.md"]]);
  assert.deepEqual(calls.appends, [["output/a.txt", "!"]]);
  assert.deepEqual(calls.replies, ["content:input/brief.md!"]);
});

test("does not expose Node-like host globals", async () => {
  const { api, calls } = makeApi();
  const runtime = await QuickJsRuntime.create({ timeoutMs: 2000 });
  const result = await runtime.execute(
    'ink.reply([typeof process, typeof require, typeof fetch, typeof console, typeof setTimeout].join(","));',
    api,
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.replies.at(-1), "undefined,undefined,undefined,undefined,undefined");
});

test("turns host errors into failed executions", async () => {
  const api: InkApi = {
    read() {
      throw new Error("missing reference");
    },
    write() {},
    append() {},
    reply() {},
  };
  const runtime = await QuickJsRuntime.create({ timeoutMs: 2000 });
  const result = await runtime.execute('ink.read("input/missing.md");', api);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /missing reference/);
});

test("stopping an infinite loop reports a timeout", async () => {
  const { api } = makeApi();
  const runtime = await QuickJsRuntime.create({ timeoutMs: 50 });
  const result = await runtime.execute("while (true) {}", api);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /timed out/);
});

test("reports syntax errors", async () => {
  const { api } = makeApi();
  const runtime = await QuickJsRuntime.create({ timeoutMs: 2000 });
  const result = await runtime.execute("const = ;", api);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /SyntaxError/);
});

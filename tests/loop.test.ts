import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runAgentLoop } from "../src/agent/loop.js";
import { createRunWorkspace, type RunWorkspace } from "../src/workspace/run.js";
import { ScriptedClient, fence, makeTempDir, removeTempDir } from "./helpers.js";

function makeLoopWorkspace(t: TestContext, brief = "写一个故事"): RunWorkspace {
  const base = makeTempDir("inksoul-loop-");
  t.after(() => removeTempDir(base));
  return createRunWorkspace({ baseDir: join(base, "runs"), brief, runId: "run" });
}

test("completes when the program calls ink.reply", async (t) => {
  const workspace = makeLoopWorkspace(t);
  const program = 'ink.read("input/brief.md"); ink.write("output/draft.md", "稿"); ink.reply("成稿");';
  const client = new ScriptedClient([fence(program)]);
  const result = await runAgentLoop({ client, system: "SYS", workspace, maxTurns: 3 });
  assert.equal(result.status, "completed");
  assert.equal(result.reply, "成稿");
  assert.equal(result.turns, 1);
  assert.deepEqual(result.writtenFiles, ["output/draft.md"]);
  assert.equal(readFileSync(join(workspace.outputDir, "draft.md"), "utf8"), "稿");
  assert.equal(result.messages.length, 3);
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0][0], { role: "system", content: "SYS" });
  assert.match(client.calls[0][1].content, /input\/brief\.md/);
});

test("feeds back a correction when the model returns no code block", async (t) => {
  const workspace = makeLoopWorkspace(t);
  const client = new ScriptedClient(["这里只有正文", fence('ink.reply("好");')]);
  const result = await runAgentLoop({ client, system: "SYS", workspace, maxTurns: 3 });
  assert.equal(result.status, "completed");
  assert.equal(result.reply, "好");
  assert.equal(result.turns, 2);
  assert.equal(client.calls.length, 2);
  const secondCall = client.calls[1];
  const lastMessage = secondCall.at(-1);
  assert.ok(lastMessage);
  assert.match(lastMessage.content, /No JavaScript code block found/);
});

test("feeds back execution errors and lets the model retry", async (t) => {
  const workspace = makeLoopWorkspace(t);
  const client = new ScriptedClient([
    fence('ink.read("input/missing.md");'),
    fence('ink.reply("第二稿");'),
  ]);
  const result = await runAgentLoop({ client, system: "SYS", workspace, maxTurns: 3 });
  assert.equal(result.status, "completed");
  assert.equal(result.reply, "第二稿");
  assert.equal(result.turns, 2);
  const lastMessage = client.calls[1].at(-1);
  assert.ok(lastMessage);
  assert.match(lastMessage.content, /程序执行失败/);
  assert.match(lastMessage.content, /missing|does not exist/i);
});

test("asks for a reply when a program succeeds without ink.reply", async (t) => {
  const workspace = makeLoopWorkspace(t);
  const client = new ScriptedClient([
    fence('ink.read("input/brief.md");'),
    fence('ink.reply("交稿");'),
  ]);
  const result = await runAgentLoop({ client, system: "SYS", workspace, maxTurns: 3 });
  assert.equal(result.status, "completed");
  assert.equal(result.reply, "交稿");
  assert.equal(result.turns, 2);
  const lastMessage = client.calls[1].at(-1);
  assert.ok(lastMessage);
  assert.match(lastMessage.content, /还没有调用 ink\.reply/);
});

test("stops with max-turns when no draft is delivered", async (t) => {
  const workspace = makeLoopWorkspace(t);
  const client = new ScriptedClient([
    fence('ink.read("input/brief.md");'),
    fence('ink.read("input/brief.md");'),
  ]);
  const result = await runAgentLoop({ client, system: "SYS", workspace, maxTurns: 2 });
  assert.equal(result.status, "max-turns");
  assert.equal(result.reply, "");
  assert.equal(result.turns, 2);
  assert.deepEqual(result.writtenFiles, []);
  assert.equal(client.calls.length, 2);
});

test("rejects an invalid maxTurns instead of starting a loop", async (t) => {
  const workspace = makeLoopWorkspace(t);
  await assert.rejects(
    runAgentLoop({ client: new ScriptedClient([]), system: "SYS", workspace, maxTurns: 0 }),
    /positive integer/,
  );
});

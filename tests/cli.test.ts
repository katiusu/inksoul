import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCli } from "../src/cli.js";
import { fence, makeTempDir, removeTempDir, startMockServer } from "./helpers.js";

function makeIo() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (text: string) => stdout.push(text),
      stderr: (text: string) => stderr.push(text),
    },
  };
}

test("prints help without needing a key", async () => {
  const capture = makeIo();
  const code = await runCli(["--help"], { ...capture.io, env: {} });
  assert.equal(code, 0);
  assert.match(capture.stdout.join(""), /--brief-file/);
  assert.match(capture.stdout.join(""), /--dry-run/);
  assert.equal(capture.stderr.join(""), "");
});

test("lists styles and supports a key-free dry run", async () => {
  const listed = makeIo();
  let code = await runCli(["--list-styles"], { ...listed.io, env: {} });
  assert.equal(code, 0);
  assert.match(listed.stdout.join(""), /webnovel-light/);

  const withUnrestricted = makeIo();
  code = await runCli(["--dry-run"], { ...withUnrestricted.io, env: {} });
  assert.equal(code, 0);
  assert.match(withUnrestricted.stdout.join(""), /破限层：写作交付规则/);
  assert.match(withUnrestricted.stdout.join(""), /InkSoul 写作运行时/);

  const withoutUnrestricted = makeIo();
  code = await runCli(["--dry-run", "--no-unrestricted"], { ...withoutUnrestricted.io, env: {} });
  assert.equal(code, 0);
  assert.ok(!withoutUnrestricted.stdout.join("").includes("破限层：写作交付规则"));
});

test("rejects invalid invocations", async () => {
  const missingBrief = makeIo();
  let code = await runCli([], { ...missingBrief.io, env: { INKSOUL_API_KEY: "x" } });
  assert.equal(code, 2);
  assert.match(missingBrief.stderr.join(""), /--brief or --brief-file/);

  const both = makeIo();
  code = await runCli(["--brief", "a", "--brief-file", "b.txt"], { ...both.io, env: {} });
  assert.equal(code, 2);
  assert.match(both.stderr.join(""), /cannot be used together/);

  const unknown = makeIo();
  code = await runCli(["--wat"], { ...unknown.io, env: {} });
  assert.equal(code, 2);
  assert.match(unknown.stderr.join(""), /Unknown argument/);

  const badStyle = makeIo();
  code = await runCli(["--dry-run", "--style", "nope"], { ...badStyle.io, env: {} });
  assert.equal(code, 2);
  assert.match(badStyle.stderr.join(""), /Unknown style/);
});

test("runs end to end against a mock model server", async (t) => {
  const base = makeTempDir("inksoul-cli-");
  t.after(() => removeTempDir(base));
  const requests: Array<{ auth?: string; body: unknown }> = [];
  const server = await startMockServer((request, body, response) => {
    requests.push({ auth: request.headers.authorization, body: JSON.parse(body) });
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [{ message: { content: fence('ink.reply(ink.read("input/brief.md"));') } }],
      }),
    );
  });
  t.after(() => server.close());
  const env = {
    INKSOUL_API_KEY: "test-key",
    INKSOUL_BASE_URL: server.url,
    INKSOUL_MODEL: "test-model",
    INKSOUL_MAX_TOKENS: "256",
    INKSOUL_MAX_TURNS: "2",
    INKSOUL_MODEL_TIMEOUT_MS: "5000",
  };

  const first = makeIo();
  const firstCode = await runCli(
    ["--brief", "写一个测试故事", "--out", join(base, "runs-first")],
    { ...first.io, env },
  );
  assert.equal(firstCode, 0);
  assert.equal(first.stdout.join(""), "写一个测试故事\n");
  assert.match(first.stderr.join(""), /run: /);
  const firstRuns = readdirSync(join(base, "runs-first"));
  assert.equal(firstRuns.length, 1);
  const firstRunDir = join(base, "runs-first", firstRuns[0]);
  assert.equal(readFileSync(join(firstRunDir, "final.md"), "utf8"), "写一个测试故事");
  const firstManifest = JSON.parse(readFileSync(join(firstRunDir, "run.json"), "utf8")) as {
    status: string;
    turns: number;
    model: string;
    styleId: string;
    unrestricted: boolean;
    runId: string;
    writtenFiles: string[];
  };
  assert.equal(firstManifest.status, "completed");
  assert.equal(firstManifest.turns, 1);
  assert.equal(firstManifest.model, "test-model");
  assert.equal(firstManifest.styleId, "webnovel-light");
  assert.equal(firstManifest.unrestricted, true);
  assert.equal(firstManifest.runId, firstRuns[0]);
  assert.deepEqual(firstManifest.writtenFiles, []);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].auth, "Bearer test-key");
  const requestBody = requests[0].body as {
    model: string;
    max_tokens: number;
    messages: Array<{ role: string; content: string }>;
  };
  assert.equal(requestBody.model, "test-model");
  assert.equal(requestBody.max_tokens, 256);
  assert.equal(requestBody.messages[0].role, "system");
  assert.match(requestBody.messages[0].content, /日式轻小说/);
  assert.match(requestBody.messages[1].content, /input\/brief\.md/);

  const briefPath = join(base, "brief.txt");
  writeFileSync(briefPath, "来自文件的题目", "utf8");
  const second = makeIo();
  const secondCode = await runCli(
    ["--brief-file", briefPath, "--out", join(base, "runs-second")],
    { ...second.io, env },
  );
  assert.equal(secondCode, 0);
  assert.equal(second.stdout.join(""), "来自文件的题目\n");
  assert.equal(requests.length, 2);
  const secondRuns = readdirSync(join(base, "runs-second"));
  assert.equal(secondRuns.length, 1);
  const secondRunDir = join(base, "runs-second", secondRuns[0]);
  assert.equal(readFileSync(join(secondRunDir, "final.md"), "utf8"), "来自文件的题目");
});

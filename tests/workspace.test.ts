import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRunWorkspace, WorkspaceError } from "../src/workspace/run.js";
import { makeTempDir, removeTempDir } from "./helpers.js";

test("creates a run workspace and exposes ink operations", (t) => {
  const base = makeTempDir("inksoul-ws-");
  t.after(() => removeTempDir(base));
  const ref = join(base, "ref.txt");
  writeFileSync(ref, "参考材料", "utf8");
  const workspace = createRunWorkspace({
    baseDir: join(base, "runs"),
    brief: "写一个故事",
    refs: [ref],
    runId: "run-1",
  });
  assert.deepEqual(workspace.inputFiles, ["input/brief.md", "input/ref.txt"]);
  assert.equal(workspace.session.read("input/brief.md"), "写一个故事");
  assert.equal(workspace.session.read("input/ref.txt"), "参考材料");
  workspace.session.write("output/draft.md", "第一稿");
  workspace.session.append("output/draft.md", "\n第二段");
  assert.equal(workspace.session.read("output/draft.md"), "第一稿\n第二段");
  assert.deepEqual(workspace.session.writtenFiles, ["output/draft.md"]);
  workspace.session.reply("成稿");
  assert.equal(workspace.session.replyText, "成稿");
  workspace.session.beginTurn();
  assert.equal(workspace.session.replyText, "");
});

test("rejects path traversal, absolute paths, writes to input, and missing files", (t) => {
  const base = makeTempDir("inksoul-ws-");
  t.after(() => removeTempDir(base));
  const workspace = createRunWorkspace({
    baseDir: join(base, "runs"),
    brief: "题目",
    runId: "run-1",
  });
  assert.throws(() => workspace.session.read("input/../secret.txt"), /'\.\.'/);
  assert.throws(() => workspace.session.read("../secret.txt"), /must not contain/);
  assert.throws(() => workspace.session.read("/etc/passwd"), /relative POSIX paths/);
  assert.throws(() => workspace.session.write("input/brief.md", "改写"), /output/);
  assert.throws(() => workspace.session.append("output/../x", "x"), /'\.\.'/);
  assert.throws(() => workspace.session.read("input/missing.md"), /File does not exist/);
  assert.throws(() => workspace.session.write("output", "x"), /must start with input\/ or output\//);
});

test("refuses to read through a symlink that leaves input", (t) => {
  const base = makeTempDir("inksoul-ws-");
  t.after(() => removeTempDir(base));
  const outside = join(base, "secret.txt");
  writeFileSync(outside, "top secret", "utf8");
  const workspace = createRunWorkspace({
    baseDir: join(base, "runs"),
    brief: "题目",
    runId: "run-1",
  });
  symlinkSync(outside, join(workspace.inputDir, "link.md"));
  assert.throws(() => workspace.session.read("input/link.md"), /Refusing to read outside input/);
});

test("deduplicates reference file names and rejects duplicate run ids", (t) => {
  const base = makeTempDir("inksoul-ws-");
  t.after(() => removeTempDir(base));
  mkdirSync(join(base, "a"));
  mkdirSync(join(base, "b"));
  const firstRef = join(base, "a", "x.txt");
  const secondRef = join(base, "b", "x.txt");
  writeFileSync(firstRef, "一", "utf8");
  writeFileSync(secondRef, "二", "utf8");
  const workspace = createRunWorkspace({
    baseDir: join(base, "runs"),
    brief: "题目",
    refs: [firstRef, secondRef],
    runId: "same",
  });
  assert.deepEqual(workspace.inputFiles, ["input/brief.md", "input/x.txt", "input/x-2.txt"]);
  assert.equal(workspace.session.read("input/x-2.txt"), "二");
  assert.throws(
    () => createRunWorkspace({ baseDir: join(base, "runs"), brief: "题目", runId: "same" }),
    WorkspaceError,
  );
  assert.throws(
    () => createRunWorkspace({ baseDir: join(base, "runs"), brief: "   ", runId: "other" }),
    /non-empty string/,
  );
});

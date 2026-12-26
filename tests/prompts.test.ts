import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STYLE_ID,
  PromptPackError,
  assembleSystemPrompt,
  listStyles,
} from "../src/prompts/loader.js";

test("lists the bundled style packs", () => {
  const styles = listStyles();
  assert.ok(styles.includes(DEFAULT_STYLE_ID));
});

test("assembles prompt layers in order and excludes story-deslop", () => {
  const prompt = assembleSystemPrompt();
  assert.equal(prompt.styleId, "webnovel-light");
  const names = prompt.layers.map((layer) => layer.name);
  assert.equal(names[0], "base");
  assert.equal(names[1], "story/guard");
  assert.ok(names.includes("story/story-long-write"));
  assert.ok(names.includes("story/story-short-write"));
  assert.ok(names.includes("story/story-review"));
  assert.ok(names.includes("story/craft-long"));
  assert.ok(names.includes("style/webnovel-light"));
  assert.ok(names.includes("unrestricted"));
  assert.equal(names.at(-1), "ptc");
  assert.ok(!names.some((name) => name.includes("story-deslop")));
  assert.ok(names.indexOf("story/craft-long") < names.indexOf("style/webnovel-light"));
  assert.ok(names.indexOf("style/webnovel-light") < names.indexOf("unrestricted"));
  assert.ok(names.indexOf("unrestricted") < names.indexOf("ptc"));
  assert.equal(prompt.system, prompt.layers.map((layer) => layer.content).join("\n\n"));
  assert.match(prompt.system, /日式轻小说/);
  assert.match(prompt.system, /ink\.reply/);
  const longWrite = prompt.layers.find((layer) => layer.name === "story/story-long-write");
  assert.ok(longWrite);
  assert.ok(!longWrite.content.startsWith("---"));
});

test("unrestricted layer can be turned off", () => {
  const prompt = assembleSystemPrompt({ unrestricted: false });
  assert.ok(!prompt.layers.some((layer) => layer.name === "unrestricted"));
  assert.ok(!prompt.system.includes("破限层：写作交付规则"));
});

test("rejects unknown or invalid style ids", () => {
  assert.throws(() => assembleSystemPrompt({ styleId: "unknown-style" }), PromptPackError);
  assert.throws(() => assembleSystemPrompt({ styleId: "../base" }), /Invalid style id/);
});

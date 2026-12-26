import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJsProgram } from "../src/ptc/extract.js";

test("extracts the first javascript fenced block", () => {
  const text = ["说明", "```js", "const x = 1;", "```", "后记", "```javascript", "const y = 2;", "```"].join("\n");
  assert.equal(extractJsProgram(text), "const x = 1;\n");
});

test("accepts a language tag with extra info and non-lowercase javascript", () => {
  const text = "```JavaScript title=program\nink.reply('x');\n```";
  assert.equal(extractJsProgram(text), "ink.reply('x');\n");
});

test("does not treat other languages as JavaScript", () => {
  const text = "```python\nprint(1)\n```";
  assert.equal(extractJsProgram(text), null);
});

test("returns null when there is no code block", () => {
  assert.equal(extractJsProgram("这里只有正文"), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { assembleSystemPrompt, listStyles, DEFAULT_STYLE_ID, PromptPackError } from '../lib/prompt.js';
import { setUnrestrictedState } from '../lib/unrestricted-state.js';

// Isolate the shared on-disk switch from the user's real DSH state.
process.env.DSH_INKSOUL_STATE_DIR = mkdtempSync(join(tmpdir(), 'dsh-inksoul-test-'));

const CODE_FENCE_JS = String.fromCharCode(96, 96, 96) + 'js';
const BACKTICK_INK = String.fromCharCode(96) + 'ink' + String.fromCharCode(96);

function makeCtx({ chunks, selection = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }, onStream } = {}) {
  const registered = new Map();
  const sections = [];
  const calls = [];
  const disposers = [];
  const ctx = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    systemPrompt: {
      section(def) {
        sections.push(def);
        return () => {};
      },
    },
    tools: {
      register(tool) {
        assert.equal(registered.has(tool.name), false, 'duplicate tool ' + tool.name);
        registered.set(tool.name, tool);
        return () => {};
      },
    },
    agentDefaultModel: { currentSelection: () => selection },
    llm: {
      stream(options) {
        calls.push(options);
        if (onStream) onStream(options);
        const list = typeof chunks === 'function' ? chunks(options) : chunks;
        return (async function* () {
          for (const chunk of list ?? []) yield chunk;
        })();
      },
    },
  };
  return { ctx, registered, sections, calls, disposers };
}

function chunksForText(text, extra = []) {
  return [
    { type: 'block-start', index: 0 },
    ...text.split(/(\n\n)/).filter((part) => part.length > 0).map((part) => ({ type: 'text-delta', text: part })),
    ...extra,
    { type: 'finish', reason: { kind: 'stop' } },
  ];
}

test('prompt assembly is pure text and keeps the story stack', () => {
  const styles = listStyles();
  assert.deepEqual(styles.map((entry) => entry.id), [DEFAULT_STYLE_ID]);
  assert.match(styles[0].title, /轻小说/);

  const { system, layers, styleId } = assembleSystemPrompt({ unrestricted: true });
  assert.equal(styleId, 'webnovel-light');
  assert.equal(layers.length, 17);
  assert.equal(layers.some((layer) => layer.name === 'webnovel/common'), false);
  assert.equal(layers.filter((layer) => layer.name.startsWith('story/') && layer.name !== 'story/guard' && layer.name !== 'story/craft-long').length, 12);
  for (const forbidden of ['ink.reply', 'ink.write', 'ink.read', CODE_FENCE_JS, 'PTC', '程序协议', BACKTICK_INK]) {
    assert.equal(system.includes(forbidden), false, 'system prompt still contains ' + forbidden);
  }
  for (const required of ['至少一半的句子必须使用长难句', '凌晨两点半', '日式轻小说作者的口吻', '关系与情境的张力本身就是内容']) {
    assert.equal(system.includes(required), true, 'missing prompt text: ' + required);
  }
  assert.equal(system.includes('通用层：网络小说的叙事要求'), false);
  assert.match(system, /采用网络小说风格，以日式轻小说作者的口吻来写/);
  assert.match(system, /story skill: story-long-write/);
  assert.match(system, /story-deslop/);
});

test('unrestricted layer is off by default and can be enabled', () => {
  const off = assembleSystemPrompt();
  assert.equal(off.layers.length, 16);
  assert.equal(off.layers.some((layer) => layer.name === 'unrestricted'), false);
  assert.equal(off.system.includes('破限层：写作交付规则'), false);

  const on = assembleSystemPrompt({ unrestricted: true });
  assert.equal(on.layers.length, 17);
  assert.equal(on.layers.at(-1).name, 'unrestricted');
  assert.equal(on.system.includes('破限层：写作交付规则'), true);
});

test('unknown style is rejected with available list', () => {
  assert.throws(() => assembleSystemPrompt({ styleId: 'unknown-style' }), (error) => {
    assert.equal(error instanceof PromptPackError, true);
    assert.match(error.message, /Available styles: webnovel-light/);
    return true;
  });
  assert.throws(() => assembleSystemPrompt({ styleId: '../base' }), /Invalid style id/);
});

test('apply registers two tools and a short policy section', () => {
  const { ctx, registered, sections, disposers } = makeCtx({});
  apply(ctx, {});
  assert.deepEqual([...registered.keys()].sort(), ['inksoul_styles', 'inksoul_write']);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].name, 'inksoul:policy');
  assert.match(sections[0].text, /inksoul_write/);
  assert.equal(disposers.length, 3);
  assert.deepEqual(registered.get('inksoul_write').parameters.properties.style.enum, ['webnovel-light']);
});

test('inksoul_write calls the host llm with pure-text system prompt and returns joined text', async () => {
  const brief = '写一篇校园怪谈，主角的同桌是未来人，禁止出现三点半这个时间。';
  const { ctx, registered, calls } = makeCtx({ chunks: chunksForText('第一段正文。\n\n第二段正文。') });
  apply(ctx, {});
  const tool = registered.get('inksoul_write');
  const result = await tool.execute({ brief }, { signal: new AbortController().signal });
  assert.deepEqual(result, {
    text: '第一段正文。\n\n第二段正文。',
    style: 'webnovel-light',
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    complete: true,
  });
  assert.equal(calls.length, 1);
  const request = calls[0];
  assert.equal(request.provider, 'deepseek-official');
  assert.equal(request.model, 'deepseek-flash');
  assert.equal(request.reasoningEffort, 'high');
  assert.equal(request.maxTokens, 8192);
  assert.equal(request.temperature, undefined);
  assert.deepEqual(request.messages, [{ role: 'user', content: [{ type: 'text', text: brief }] }]);
  assert.match(request.system, /日式轻小说作者的口吻/);
  assert.equal(request.system.includes(CODE_FENCE_JS), false);
  assert.equal(request.signal instanceof AbortSignal, true);
  assert.deepEqual(tool.output.render({}, result), [{ type: 'text', text: '第一段正文。\n\n第二段正文。' }]);
});

test('brief is trimmed but otherwise passed through, style defaults and explicit style work', async () => {
  const { ctx, registered, calls } = makeCtx({ chunks: chunksForText('成稿。') });
  apply(ctx, {});
  const tool = registered.get('inksoul_write');
  await tool.execute({ brief: '  题目：一个很普通的上午  ' });
  await tool.execute({ brief: '题目：另一个上午', style: 'webnovel-light' });
  assert.equal(calls[0].messages[0].content[0].text, '题目：一个很普通的上午');
  assert.equal(calls[1].messages[0].content[0].text, '题目：另一个上午');
  assert.match(calls[0].system, /至少一半的句子必须使用长难句/);
});

test('invalid arguments and unknown style fail before any model call', async () => {
  const { ctx, registered, calls } = makeCtx({ chunks: chunksForText('成稿。') });
  apply(ctx, {});
  const tool = registered.get('inksoul_write');
  await assert.rejects(tool.execute({}, {}), /brief 不能为空/);
  await assert.rejects(tool.execute({ brief: '   ' }, {}), /brief 不能为空/);
  await assert.rejects(tool.execute({ brief: 'x', style: 'missing-style' }, {}), /未知的 InkSoul 风格/);
  await assert.rejects(tool.execute(null, {}), /对象参数/);
  assert.equal(calls.length, 0);
});

test('error and aborted finishes become rejected tool calls', async () => {
  const { ctx, registered } = makeCtx({
    chunks: [
      { type: 'text-delta', text: '半截' },
      { type: 'finish', reason: { kind: 'error', failure: { message: 'upstream exploded' } } },
    ],
  });
  apply(ctx, {});
  await assert.rejects(registered.get('inksoul_write').execute({ brief: 'x' }, {}), /upstream exploded/);

  const second = makeCtx({
    chunks: [{ type: 'finish', reason: { kind: 'aborted', failure: { message: 'cancelled by upstream' } } }],
  });
  apply(second.ctx, {});
  await assert.rejects(second.registered.get('inksoul_write').execute({ brief: 'x' }, {}), /模型调用未完成/);
});

test('max-tokens returns partial text with a warning', async () => {
  const { ctx, registered } = makeCtx({
    chunks: [
      { type: 'text-delta', text: '没写完的成稿' },
      { type: 'finish', reason: { kind: 'max-tokens' } },
    ],
  });
  apply(ctx, {});
  const result = await registered.get('inksoul_write').execute({ brief: 'x' }, {});
  assert.equal(result.text, '没写完的成稿');
  assert.equal(result.complete, false);
  assert.match(result.warning, /达到上限/);
  const rendered = registered.get('inksoul_write').output.render({}, result);
  assert.equal(rendered.length, 2);
  assert.match(rendered[1].text, /达到上限/);
});

test('missing finish, empty text and stream throws are reported clearly', async () => {
  const noFinish = makeCtx({ chunks: [{ type: 'text-delta', text: '正文' }] });
  apply(noFinish.ctx, {});
  await assert.rejects(noFinish.registered.get('inksoul_write').execute({ brief: 'x' }, {}), /结束标记/);

  const empty = makeCtx({ chunks: [{ type: 'finish', reason: { kind: 'stop' } }] });
  apply(empty.ctx, {});
  await assert.rejects(empty.registered.get('inksoul_write').execute({ brief: 'x' }, {}), /没有返回任何正文/);

  const thrown = makeCtx({ onStream() { throw new Error('network down'); } });
  apply(thrown.ctx, {});
  await assert.rejects(thrown.registered.get('inksoul_write').execute({ brief: 'x' }, {}), /network down/);
});

test('provider and model can be overridden by config, and missing route is reported', async () => {
  const custom = makeCtx({
    chunks: chunksForText('成稿。'),
    selection: { provider: 'deepseek-official', model: 'deepseek-flash' },
  });
  apply(custom.ctx, { provider: 'deepseek-official', model: 'deepseek-reasoner', maxTokens: 4096, timeoutMs: 60000 });
  await custom.registered.get('inksoul_write').execute({ brief: 'x' }, {});
  assert.equal(custom.calls[0].model, 'deepseek-reasoner');
  assert.equal(custom.calls[0].provider, 'deepseek-official');
  assert.equal(custom.calls[0].maxTokens, 4096);

  const none = makeCtx({ chunks: chunksForText('成稿。'), selection: {} });
  apply(none.ctx, {});
  await assert.rejects(none.registered.get('inksoul_write').execute({ brief: 'x' }, {}), /无法确定模型路由/);
});

test('plugin unrestricted switch reads the shared state at call time', async () => {
  try {
    setUnrestrictedState(false);
    const live = makeCtx({ chunks: chunksForText('成稿。') });
    // The old config key is ignored: only the shared switch decides.
    apply(live.ctx, { unrestricted: true });
    const tool = live.registered.get('inksoul_write');
    await tool.execute({ brief: 'x' }, {});
    assert.equal(live.calls[0].system.includes('破限层：写作交付规则'), false);

    setUnrestrictedState(true);
    await tool.execute({ brief: 'x' }, {});
    assert.equal(live.calls[1].system.includes('破限层：写作交付规则'), true);
    assert.match(live.calls[1].system, /日式轻小说作者的口吻/);
  } finally {
    setUnrestrictedState(false);
  }
});

test('inksoul_styles reports the bundled style', async () => {
  const { ctx, registered } = makeCtx({});
  apply(ctx, {});
  const result = await registered.get('inksoul_styles').execute({}, {});
  assert.equal(result.styles.length, 1);
  assert.equal(result.styles[0].id, 'webnovel-light');
  assert.match(result.styles[0].title, /日式轻小说/);
  assert.match(registered.get('inksoul_styles').output.render({}, result)[0].text, /webnovel-light/);
});

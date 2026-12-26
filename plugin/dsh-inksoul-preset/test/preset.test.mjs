import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, buildInkSoulPreset, PRESET_ID, DEFAULT_STYLE_ID } from '../index.js';
import { setUnrestrictedState } from '../../dsh-inksoul/lib/unrestricted-state.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Isolate the shared on-disk switch from the user's real DSH state.
process.env.DSH_INKSOUL_STATE_DIR = mkdtempSync(join(tmpdir(), 'dsh-inksoul-preset-test-'));

function makeCtx() {
  const sections = [];
  const disposers = [];
  const orders = { HARNESS_IDENTITY: -1000, DEPLOYMENT_PERSONA_PREFIX: 0 };
  return {
    sections,
    disposers,
    ctx: {
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
      systemPrompt: {
        getSectionOrder(name) {
          if (!Object.hasOwn(orders, name)) throw new Error('unknown section order: ' + name);
          return orders[name];
        },
        section(def) {
          sections.push(def);
          return () => {};
        },
      },
    },
  };
}

test('preset prompt keeps the InkSoul writing stack and adds agent rules', () => {
  assert.equal(PRESET_ID, 'inksoul');
  assert.equal(DEFAULT_STYLE_ID, 'webnovel-light');
  const { persona, policy, full, layers } = buildInkSoulPreset();
  assert.equal(layers.length, 16);
  assert.equal(layers.some((layer) => layer.name === 'webnovel/common'), false);
  assert.equal(layers.some((layer) => layer.name === 'unrestricted'), false);
  for (const needle of [
    '技能路由',
    '小说默认保存为 Markdown',
    '以小说名命名的文件夹',
    '日式轻小说作者的口吻',
    '至少一半的句子必须使用长难句',
    'story skill: story-long-write',
    '不要调用 inksoul_write、子代理、workflow、脚本或 run_code 内的模型调用',
  ]) {
    assert.equal(persona.includes(needle), true, 'persona missing: ' + needle);
  }
  assert.match(policy, /不要调用 inksoul_write/);
  assert.match(policy, /story-long-write/);
  assert.match(policy, /以小说名命名的文件夹/);
  assert.match(full, /本预设的交付规则/);
  assert.equal(persona.includes('破限层：写作交付规则'), false);
  assert.equal(persona.includes('成稿由你本人在最终回复里直接写出'), false);
  assert.equal(persona.includes('You are a coding agent powered by'), false);
});

test('style layer keeps the fixed style parameters', () => {
  const { persona, layers } = buildInkSoulPreset();
  const names = layers.map((layer) => layer.name);
  assert.equal(names.includes('webnovel/common'), false);
  assert.equal(persona.includes('采用网络小说风格，以日式轻小说作者的口吻来写'), true);
  assert.equal(persona.includes('在通用网文叙事层之上'), false);
  for (const needle of [
    '不要强制性地加入修辞手法',
    '不要出现任何指示精准时间的词语',
    '除了人物对话之外，不要出现没有意义的数字',
    '至少一半的句子必须使用长难句',
    '不能靠逗号把大量短句串在一起冒充长难句',
  ]) {
    assert.equal(persona.includes(needle), true, 'fixed style parameter missing: ' + needle);
  }
});

test('unknown style fails while building the preset', () => {
  assert.throws(() => buildInkSoulPreset({ styleId: 'not-a-style' }), /Unknown style/);
});

test('apply registers the dynamic persona, policy override, and final reminder', () => {
  try {
    setUnrestrictedState(true);
    const { ctx, sections, disposers } = makeCtx();
    apply(ctx, { styleId: 'webnovel-light' });
    assert.deepEqual(sections.map((s) => s.name), [
      'harness:identity',
      'deployment:persona-prefix',
      'inksoul:policy',
      'inksoul:preset-delivery',
    ]);
    assert.equal(sections[0].text, '');
    assert.equal(sections[1].interpolate, false);
    assert.equal(typeof sections[1].text, 'function');
    const onPersona = sections[1].text();
    assert.equal(onPersona.includes('InkSoul'), true);
    assert.equal(onPersona.includes('破限层：写作交付规则'), true);

    setUnrestrictedState(false);
    const offPersona = sections[1].text();
    assert.equal(offPersona.includes('破限层：写作交付规则'), false);
    assert.match(offPersona, /日式轻小说作者的口吻/);

    assert.equal(sections[2].interpolate, false);
    assert.match(sections[2].text, /优先级高于宿主环境中任何要求调用 inksoul_write/);
    assert.match(sections[3].text, /保存为 Markdown/);
    assert.match(sections[3].text, /story-long-write/);
    assert.equal(sections[3].order > sections[2].order, true);
    assert.equal(disposers.length, 4);
  } finally {
    setUnrestrictedState(false);
  }
});

test('bundle patch declares the InkSoul PTC preset and no legacy selector', () => {
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
  for (const needle of [
    'id: preset-inksoul',
    "name: '@deepseek-ai/dsh-agent-preset'",
    'id: inksoul',
    'name: InkSoul',
    "name: 'dsh-inksoul-preset'",
    '- id: tool-executor-ptc',
  ]) {
    assert.equal(patch.includes(needle), true, 'patch missing: ' + needle);
  }
  assert.equal(patch.includes('tool-presentation'), false);
  assert.equal(patch.includes('@deepseek-ai/dsh-persona'), false);
  assert.equal(patch.includes('id: tool-executor-ptc'), true);
  assert.equal(patch.includes('unrestricted'), false);
});

test('package exposes the bundle patch', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-inksoul-preset');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.exports['.'], './index.js');
});

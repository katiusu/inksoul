import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleSystemPrompt } from '../dsh-inksoul/lib/prompt.js';
import { isUnrestrictedEnabled } from '../dsh-inksoul/lib/unrestricted-state.js';

export const name = 'inksoul-preset-prompt';
export const inject = ['systemPrompt'];

export const PRESET_ID = 'inksoul';
export const DEFAULT_STYLE_ID = 'webnovel-light';

const PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'prompts');
const POLICY_ORDER = 9600;
const DELIVERY_ORDER = 10150;

const DELIVERY = [
  '## InkSoul 预设最后确认',
  '',
  '小说默认保存为 Markdown，放在当前工作区内以小说名命名的文件夹里，文件夹不存在就新建；长篇先按 story-long-write 完成设定、提纲和细纲再写正文，短篇先按 story-short-write 完成设定和小节大纲。',
  '成稿由你本人写；不要调用 inksoul_write、子代理、workflow、脚本或 run_code 内的模型调用代写正文。最终回复给出保存位置与完成内容，用户要求贴出全文时再贴。',
].join('\n');

function readPrompt(name) {
  return readFileSync(join(PROMPTS_DIR, name), 'utf8').trim();
}

/**
 * Build the InkSoul preset prompt pieces.
 * persona: agent-specific lead + the existing InkSoul writing stack (without its host policy).
 * policy: the delivery policy that replaces the host dsh-inksoul policy for this preset.
 */
export function buildInkSoulPreset(options = {}) {
  const styleId = options.styleId ?? DEFAULT_STYLE_ID;
  const unrestricted = options.unrestricted === true;
  const assembly = assembleSystemPrompt({ styleId, unrestricted });
  const agentLead = readPrompt('agent.md');
  const persona = [agentLead, assembly.system].join('\n\n');
  const policy = readPrompt('policy.md');
  return {
    persona,
    policy,
    full: [persona, policy].join('\n\n'),
    styleId: assembly.styleId,
    layers: assembly.layers,
  };
}

export function apply(ctx, config = {}) {
  const options = config === null || typeof config !== 'object' ? {} : config;
  const styleId = options.styleId ?? DEFAULT_STYLE_ID;
  const agentLead = readPrompt('agent.md');
  const policy = readPrompt('policy.md');

  // Validate the style at load time. The persona itself is rebuilt on every
  // prompt assembly so the shared visual switch applies without a restart.
  assembleSystemPrompt({ styleId, unrestricted: false });
  const persona = () => [
    agentLead,
    assembleSystemPrompt({ styleId, unrestricted: isUnrestrictedEnabled() }).system,
  ].join('\n\n');

  // Empty text is dropped at render; this removes the harness identity line for
  // InkSoul sessions while leaving the rest of the prompt stack intact.
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'harness:identity',
    order: ctx.systemPrompt.getSectionOrder('HARNESS_IDENTITY'),
    text: '',
  }), 'inksoul-preset-prompt.identity()');

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'deployment:persona-prefix',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    text: persona,
    interpolate: false,
  }), 'inksoul-preset-prompt.persona()');

  // Same-named scoped section: override the host dsh-inksoul policy that tells
  // every agent to call inksoul_write for fiction. Only InkSoul agents use this.
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'inksoul:policy',
    order: POLICY_ORDER,
    text: policy,
    interpolate: false,
  }), 'inksoul-preset-prompt.policy()');

  // Last-word reminder in case another later contribution still suggests
  // delegating the fiction text to a tool.
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'inksoul:preset-delivery',
    order: DELIVERY_ORDER,
    text: DELIVERY,
    interpolate: false,
  }), 'inksoul-preset-prompt.delivery()');
}

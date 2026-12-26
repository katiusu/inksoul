import { assembleSystemPrompt, listStyles, DEFAULT_STYLE_ID } from './lib/prompt.js';
import { isUnrestrictedEnabled, setUnrestrictedState } from './lib/unrestricted-state.js';

export const name = 'inksoul';
export const inject = ['llm', 'systemPrompt', 'tools', 'agentDefaultModel'];

const DEFAULT_MAX_TOKENS = 8192;
const DEFAULT_TIMEOUT_MS = 180000;
const POLICY_ORDER = 9600;
const RPC_CHANNEL = '/dsh-inksoul';

function rpcOk(value) {
  return { ok: true, value };
}

function rpcError(message) {
  return { ok: false, error: { code: 'internal', message, details: {} } };
}

async function handleSwitchRpc(endpoint, payload) {
  try {
    if (endpoint === 'status') {
      return rpcOk({ unrestricted: isUnrestrictedEnabled() });
    }
    if (endpoint === 'set') {
      const unrestricted = payload?.unrestricted ?? payload?.args?.unrestricted;
      if (typeof unrestricted !== 'boolean') {
        return rpcError('dsh-inksoul: set 需要布尔值 unrestricted');
      }
      return rpcOk({ unrestricted: setUnrestrictedState(unrestricted) });
    }
    return rpcError('dsh-inksoul: unknown endpoint ' + JSON.stringify(endpoint));
  } catch (error) {
    return rpcError('dsh-inksoul: ' + (error instanceof Error ? error.message : String(error)));
  }
}

const POLICY = `## InkSoul 小说写作工具

当用户明确要求写中文小说、故事，尤其是需要完整成稿的网络小说或轻小说时，使用 \`inksoul_write\`：把用户的全部要求（题材、角色、篇幅、语气、禁止项、已有原文等）写进 brief，工具会用 InkSoul 的专用文风提示生成纯文本成稿并返回 text。拿到成稿后直接完整交付，不要二次改写、压缩或附带工具内部信息；只有用户明确要求修改时才重新调用，并把修改要求写清楚。

如果用户只想讨论想法、列提纲、点评自己的文稿或明确要求不要重写，按用户的要求处理。风格 id 可用 \`inksoul_styles\` 查看；默认的 webnovel-light 已覆盖日式轻小说口吻与长句比例等要求。`;

function positiveInteger(value, fallback, label) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error('InkSoul 配置项 ' + label + ' 必须是正整数');
  }
  return value;
}

function resolveRoute(ctx, config) {
  let selected = {};
  try {
    selected = ctx.agentDefaultModel?.currentSelection?.() ?? {};
  } catch {
    selected = {};
  }
  const provider = config.provider ?? selected.provider;
  const model = config.model ?? selected.model;
  const reasoningEffort = config.reasoningEffort ?? selected.reasoningEffort;
  if (typeof provider !== 'string' || provider.length === 0 || typeof model !== 'string' || model.length === 0) {
    throw new Error('InkSoul 无法确定模型路由：请在 profile 中启用 agent-default-model，或在插件配置里设置 provider 与 model');
  }
  return {
    provider,
    model,
    ...(typeof reasoningEffort === 'string' && reasoningEffort.length > 0 ? { reasoningEffort } : {}),
  };
}

function validateStyle(style, defaultStyle) {
  const styles = listStyles();
  const styleId = style === undefined ? (defaultStyle ?? DEFAULT_STYLE_ID) : style;
  if (typeof styleId !== 'string' || !styles.some((entry) => entry.id === styleId)) {
    throw new Error(
      '未知的 InkSoul 风格 "' + String(styleId) + '"。可用风格：' +
      styles.map((entry) => entry.id).join(', '),
    );
  }
  return styleId;
}

function describeFailure(failure) {
  if (failure === undefined || failure === null) return '未知错误';
  if (typeof failure === 'string') return failure;
  if (typeof failure.message === 'string' && failure.message.length > 0) return failure.message;
  if (typeof failure.code === 'string') return failure.code;
  try {
    return JSON.stringify(failure);
  } catch {
    return String(failure);
  }
}

async function generateStory(ctx, config, args, exec) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('inksoul_write 需要一个包含 brief 的对象参数');
  }
  if (typeof args.brief !== 'string' || args.brief.trim().length === 0) {
    throw new Error('inksoul_write 的 brief 不能为空：请写入完整的写作要求');
  }
  const brief = args.brief.trim();
  const styleId = validateStyle(args.style, config.defaultStyle);
  const unrestricted = isUnrestrictedEnabled();
  const { system } = assembleSystemPrompt({ styleId, unrestricted });
  const route = resolveRoute(ctx, config);
  const maxTokens = positiveInteger(config.maxTokens, DEFAULT_MAX_TOKENS, 'maxTokens');
  const timeoutMs = positiveInteger(config.timeoutMs, DEFAULT_TIMEOUT_MS, 'timeoutMs');
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const toolSignal = exec?.signal;
  const signal = toolSignal ? AbortSignal.any([toolSignal, timeoutSignal]) : timeoutSignal;

  let text = '';
  let finishKind = null;
  let finishFailure = null;
  try {
    const stream = ctx.llm.stream({
      ...route,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: brief }] }],
      maxTokens,
      signal,
    });
    for await (const chunk of stream) {
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
        text += chunk.text;
      } else if (chunk?.type === 'finish') {
        finishKind = chunk.reason?.kind ?? null;
        finishFailure = chunk.reason?.failure ?? null;
      }
    }
  } catch (error) {
    if (timeoutSignal.aborted) {
      throw new Error('InkSoul 写作超过 ' + timeoutMs + ' 毫秒仍未完成，已中止');
    }
    if (toolSignal?.aborted) {
      throw new Error('InkSoul 写作已取消');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error('InkSoul 调用模型失败（' + route.provider + '/' + route.model + '）：' + message, { cause: error });
  }

  if (finishKind === 'error' || finishKind === 'aborted') {
    if (timeoutSignal.aborted) {
      throw new Error('InkSoul 写作超过 ' + timeoutMs + ' 毫秒仍未完成，已中止');
    }
    if (toolSignal?.aborted) {
      throw new Error('InkSoul 写作已取消');
    }
    throw new Error(
      'InkSoul 模型调用未完成（' + route.provider + '/' + route.model + '）：' + describeFailure(finishFailure),
    );
  }
  if (finishKind === 'tool-calls') {
    throw new Error('InkSoul 模型返回了未预期的工具调用终止');
  }
  if (finishKind === null) {
    throw new Error('InkSoul 模型流没有返回结束标记，成稿可能不完整');
  }
  if (text.trim().length === 0) {
    throw new Error('InkSoul 模型没有返回任何正文；请检查模型路由或稍后重试');
  }

  let complete = true;
  let warning;
  if (finishKind === 'max-tokens') {
    complete = false;
    warning = '模型输出达到上限，成稿可能没有写完。';
  } else if (finishKind !== 'stop') {
    complete = false;
    warning = '模型以未预期的状态结束（' + finishKind + '），成稿可能不完整。';
  }

  return {
    text: text.trim(),
    style: styleId,
    provider: route.provider,
    model: route.model,
    complete,
    ...(warning === undefined ? {} : { warning }),
  };
}

export function apply(ctx, config = {}) {
  const pluginConfig = config === null || typeof config !== 'object' ? {} : config;
  const styles = listStyles();

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'inksoul:policy',
    order: POLICY_ORDER,
    text: POLICY,
  }), 'inksoul.policy()');

  ctx.effect(() => ctx.tools.register({
    name: 'inksoul_write',
    description: '用 InkSoul 的专用文风提示生成一篇完整的纯文本中文小说/轻小说成稿。把用户的全部写作要求放进 brief；返回的 text 是成稿正文，直接完整交付给用户，不要二次改写或摘要。',
    parameters: {
      type: 'object',
      properties: {
        brief: {
          type: 'string',
          description: '完整的写作要求：题材、人物、篇幅、语气、禁止项、已有原文或需要重写/续写的说明。用户给出的具体限制必须全部写进来。',
        },
        style: {
          type: 'string',
          description: '风格 id，默认 ' + DEFAULT_STYLE_ID + '。可用值见 inksoul_styles；不确定时省略。',
          enum: styles.map((entry) => entry.id),
        },
      },
      required: ['brief'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          style: { type: 'string' },
          provider: { type: 'string' },
          model: { type: 'string' },
          complete: { type: 'boolean' },
          warning: { type: 'string' },
        },
        required: ['text', 'style', 'provider', 'model', 'complete'],
        additionalProperties: false,
      },
      render: (_args, value) => {
        const blocks = [{ type: 'text', text: value.text }];
        if (value.warning) blocks.push({ type: 'text', text: '\n\n[InkSoul] ' + value.warning });
        return blocks;
      },
    },
    async execute(args, exec) {
      return generateStory(ctx, pluginConfig, args, exec);
    },
  }), 'inksoul.write()');

  ctx.effect(() => ctx.tools.register({
    name: 'inksoul_styles',
    description: '列出 InkSoul 当前内置的写作风格 id 与标题，用于给 inksoul_write 选择 style。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          styles: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
              required: ['id', 'title'],
              additionalProperties: false,
            },
          },
        },
        required: ['styles'],
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.styles.map((entry) => entry.id + ' — ' + entry.title).join('\n'),
      }],
    },
    async execute() {
      return { styles: listStyles() };
    },
  }), 'inksoul.styles()');

  // The connection service exists only in Web/Desktop composition; headless
  // profiles load this plugin without it and do not need the browser switch.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx) => {
      const dispose = connectionCtx.connection.rpc.handle(RPC_CHANNEL, handleSwitchRpc);
      return async () => {
        await dispose();
      };
    });
  }
}

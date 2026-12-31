# InkSoul（dsh-inksoul）

InkSoul 是面向 DeepSeek Harness（DSH）的中文网文写作插件，目标是降低生成文本的 AI 味，让文字更接近人真正写得出来的样子。npm 包名为 `dsh-inksoul`。

一个包同时提供：

- **InkSoul PTC agent 预设**（推荐入口）：基于 DSH 的 PTC 运行时，按 story 技能流程完成设定、提纲、细纲与正文，正文由模型本人写出并以 Markdown 保存。
- **写作工具**：`inksoul_write({ brief, style? })` 与 `inksoul_styles()`，通过宿主的 `ctx.llm` 生成纯文本成稿。

插件本身不内置模型客户端、QuickJS 沙箱或 agent loop；工具调用、程序编排与模型路由全部复用 DSH。

## 安装

```sh
dsh plugin --profile web add dsh-inksoul@0.8.3
```

重启 DSH Web 后，在预设菜单选择 **InkSoul** 新建会话即可使用。`cordis.patch.yml` 会在同一个包里同时注册写作工具插件 `inksoul` 与预设 `preset-inksoul`。

- 预设行只在存在 `agentPresets` 服务的 profile（如 web）中生效；headless 等没有该服务的 profile 只加载工具插件。预设行带有 `disabled: !!js "!ctx.get('agentPresets')"`。
- 本地开发时可以用 link 安装：`dsh plugin --profile web add link:/path/to/inksoul/plugin/dsh-inksoul`（把路径换成实际仓库位置），然后重启 DSH。

## InkSoul 预设

- `preset-inksoul` 使用 `@deepseek-ai/dsh-agent-preset`，id 为 `inksoul`，显示名 **InkSoul**，`order: 28`。
- 预设提示词入口是本包的 `preset.js`，通过子路径导出 `dsh-inksoul/preset` 注册：
  - `deployment:persona-prefix`：`prompts/agent.md` + `assembleSystemPrompt()`；
  - `inksoul:policy`：`prompts/policy.md`，覆盖宿主默认的写作策略节；
  - `inksoul:preset-delivery`：最后追加交付提醒；
  - `harness:identity`：清空。
- 预设自带官方 PTC 工具清单（文件、检索、bash、网页、plan、compaction、delegation、goal、ask-user、todo、present、`tool-executor-ptc` 等）。
- 写作流程按 story 技能执行：长篇先完成设定、卷纲与细纲，再写正文；短篇先完成设定与小节大纲，再写正文。正文由模型本人写，不调用 `inksoul_write`、子代理、workflow、脚本或 `run_code` 内模型调用代写；最终回复报告保存位置。

## 写作工具

- `inksoul_write({ brief, style? })`：按 brief 生成一篇完整的纯文本中文小说/轻小说成稿。`brief` 必须写清全部写作要求（题材、人物、篇幅、语气、禁止项、已有原文、重写或续写要求等）。返回 `{ text, style, provider, model, complete, warning? }`。
- `inksoul_styles()`：列出内置风格 id 与标题。目前只有 `webnovel-light`。

在 PTC 程序中调用：

```js
const result = await tools.inksoul_write({
  brief: "写一篇约两千字的校园怪谈轻小说，第一人称，结尾留钩子。",
});
console.log(result.text);
```

也可以直接调用 `inksoul_write`。返回的 `text` 就是成稿正文，外层应原样交付，不要二次改写或摘要。

## 模型路由与配置

默认使用 `ctx.agentDefaultModel.currentSelection()` 给出的路由，也可以显式覆盖：

```yaml
- id: inksoul
  name: dsh-inksoul
  config:
    provider: deepseek-official
    model: deepseek-flash
    reasoningEffort: high
    defaultStyle: webnovel-light
    maxTokens: 8192
    timeoutMs: 180000
```

- `provider` / `model` / `reasoningEffort`：可选，覆盖默认路由。
- `defaultStyle`：调用未传 `style` 时使用的风格，默认 `webnovel-light`。
- `maxTokens`：单次生成上限，默认 `8192`；`timeoutMs`：单次调用总超时，默认 `180000` 毫秒。
- 插件不保存任何 API Key 或凭据，模型调用使用 DSH 已配置的 provider 凭据。

## 提示词结构

`lib/prompt.js` 按以下层序组装，当前唯一内置风格 `webnovel-light` 下共 17 层：

1. `prompts/base.md`：纯文本写作运行时（不要求代码块，直接交完整成稿）。
2. `prompts/story/GUARD.md`：说明 story 技能是工作流程依据；技能缺少 `references/`、`scripts/`、子代理时，用主会话能力完成等价步骤。
3. 13 个 `prompts/story/*/SKILL.md` 写作技能。
4. `prompts/story/craft-long.md`。
5. `prompts/styles/<style>.md`（当前为 `webnovel-light.md`）。

其中 story-deslop 为精简版，只含 SKILL.md，不含上游 references/ 与 scripts/。

`prompts/agent.md`、`prompts/policy.md` 只供预设使用，不参与上述 17 层拼接。

当前风格层 `webnovel-light`：

- 网络小说风格，以日式轻小说作者的口吻写作；
- 不强制加入修辞手法；
- 禁止出现指示精准时间的词语；
- 除人物对话外，不出现没有意义的数字；
- 至少一半句子使用长难句，且长难句要有从句、修饰成分或逻辑连接支撑，不能靠逗号串联大量短句冒充。

## 开发与测试

```sh
cd plugin/dsh-inksoul
npm test
```

17 个 `node:test` 用例（11 个工具与提示词测试 + 6 个预设入口与 bundle 测试），覆盖提示词组装（层序、纯文本）、工具注册、默认路由、参数校验、流式拼接与 finish 状态处理、错误/超时/取消、max-tokens 部分输出、配置覆盖、`inksoul_styles`，以及 InkSoul 预设的构建、4 个提示词节注册、主 bundle patch 与包导出。测试全部使用假的 `ctx.llm` 和假的 `systemPrompt`，不发起真实模型请求，也不改动用户真实状态。

## 许可

插件提示词与写作技能来源相关的第三方许可文件保留在 `prompts/` 下：`prompts/THIRD_PARTY_NOTICES.md`、`prompts/story/OH-STORY-*`。插件代码为 MIT。

# dsh-inksoul

把 InkSoul 的小说写作提示做成 DSH 插件：工具本身只负责组装提示词并通过宿主的 `ctx.llm` 生成成稿，工具调用、程序编排与执行全部复用 DSH 的 PTC（`run_code`）。

## 工具

- `inksoul_write({ brief, style? })`：按 brief 生成一篇完整的纯文本中文小说/轻小说成稿。`brief` 必须写清全部写作要求（题材、人物、篇幅、语气、禁止项、已有原文、重写/续写要求等）。返回 `{ text, style, provider, model, complete, warning? }`。
- `inksoul_styles()`：列出内置风格 id 与标题。目前只有 `webnovel-light`（日式轻小说口吻、长难句比例、禁精准时间词等）。

## 在 DSH 里使用

插件安装进 profile 并加载后，在 PTC 程序里调用：

```js
const result = await tools.inksoul_write({
  brief: "写一篇约两千字的校园怪谈轻小说，第一人称，结尾留钩子。",
});
console.log(result.text);
```

也可以直接调用 `inksoul_write`。插件返回的 `text` 就是成稿正文，外层应原样交付，不要二次改写或摘要。

## 安装

从 npm 安装已发布版本：

```sh
dsh plugin --profile web add dsh-inksoul@0.8.0
```

本地开发时使用 link：

```sh
dsh plugin --profile web add link:/sdcard/Project/InkSoul/plugin/dsh-inksoul
python3 /root/.dsh/plugin-manager.py enable-state dsh-inksoul
```

安装会修改 profile 的依赖与 bundle 列表（需要 profile 写锁，不要在 DSH 正在写配置时并发操作）。本环境当前 web profile 已指向此包并启用；profile 的 `patchReload` 为 `startup` 时改动在下次启动生效（实测本机由插件管理器激活后工具已出现在会话中）。

## 模型路由与配置

默认使用 `ctx.agentDefaultModel.currentSelection()` 给出的路由（本机为 `deepseek-official/deepseek-flash`），也可以显式覆盖：

```yaml
- id: inksoul
  name: dsh-inksoul
  config:
    provider: deepseek-official
    model: deepseek-flash
    reasoningEffort: high
    defaultStyle: webnovel-light
    unrestricted: false
    maxTokens: 8192
    timeoutMs: 180000
```

- `provider` / `model` / `reasoningEffort`：可选，覆盖默认路由。
- `defaultStyle`：调用未传 `style` 时使用的风格，默认 `webnovel-light`。
- `unrestricted`：本模块自带的破限层开关，是否加载 `prompts/unrestricted.md`，默认 `false`；只有显式设为 `true` 才会追加。宿主若同时启用 `dsh-unrestricted`，开启本开关会叠加两份破限提示。
- `maxTokens`：单次生成上限，默认 8192；`timeoutMs`：单次调用总超时，默认 180000 毫秒。
- 插件不保存任何 API Key 或凭据，模型调用使用 DSH 已配置的 provider 凭据。

## 提示词结构

`prompts/` 来自 InkSoul v2 的 pure-text 版本，由 `lib/prompt.js` 按以下层序组装：

1. `base.md`：纯文本写作运行时（不要求代码块，直接交完整成稿）。
2. `story/GUARD.md`：说明 story 技能是工作流程依据；技能缺少 `references/`、`scripts/`、子代理时，用主会话能力完成等价步骤。
3. 12 个 `story/*/SKILL.md` 写作技能。
4. `story/craft-long.md`。
5. `styles/<style>.md`。
6. `unrestricted.md`（可选；默认不加载，`unrestricted: true` 时追加，去掉 PTC 协议句子的纯文本版）。

不包含旧的 PTC 提示层。旧版 `src/` 中的 QuickJS agent、PTC 沙箱与模型客户端不再被插件使用。

## 开发与测试

```sh
cd /sdcard/Project/InkSoul/plugin/dsh-inksoul
npm test
```

13 个 `node:test` 用例，覆盖提示词组装（层序、纯文本、无旧 PTC 痕迹）、工具注册、默认路由、参数校验、流式拼接与 finish 状态处理、错误/超时/取消、max-tokens 部分输出、配置覆盖、`inksoul_styles` 等。测试全部使用假的 `ctx.llm`，不发起真实模型请求。

## 许可

插件提示词与写作技能来源于 InkSoul 项目中收录的第三方材料，原许可文件保留在 `prompts/` 下：`THIRD_PARTY_NOTICES.md`、`prompts/licenses/`、`prompts/story/OH-STORY-*`。本插件代码为 MIT。

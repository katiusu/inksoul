# InkSoul

InkSoul 是一个面向 **DeepSeek Harness（DSH）** 的中文网文写作插件，npm 包名为 `dsh-inksoul`。它的目标是降低生成文本的 AI 味，让成稿更接近人真正能写出来的样子。

安装后，一个包同时提供两部分能力：

- **InkSoul**：基于 PTC 的写作 agent 预设，推荐从这里开始。它按 story 技能流程先做设定、提纲与细纲，再由模型本人写出正文并保存为 Markdown。
- `inksoul_write` / `inksoul_styles`：供 PTC 程序或宿主调用的写作工具。

插件本身不内置模型客户端、沙箱或 agent loop，工具调用、程序编排与模型路由全部复用 DSH。

## 安装

```sh
dsh plugin --profile web add dsh-inksoul@0.8.3
```

重启 DSH Web 后，在预设菜单选择 **InkSoul** 新建会话即可。`dsh-inksoul` 只在存在 `agentPresets` 服务的 profile（如 web）中启用预设；headless 等 profile 只加载写作工具。

## 使用

### InkSoul 预设（推荐）

预设自带 DSH 的 PTC 工具清单（文件、检索、bash、网页、plan、compaction、delegation、goal、ask-user、todo、present、`tool-executor-ptc` 等），并接入 InkSoul 的 16 层写作提示词。

写作任务默认走 story 流程：

- 长篇先完成设定、卷纲与细纲，再写正文；
- 短篇先完成设定与小节大纲，再写正文；
- 正文默认以 Markdown 保存到当前工作区里以小说名命名的文件夹；
- 正文由模型本人写，不调用 `inksoul_write`、子代理或脚本代写。

### 写作工具

在 PTC 程序里调用：

```js
const result = await tools.inksoul_write({
  brief: "写一篇约两千字的校园怪谈轻小说，第一人称，结尾留钩子。",
});
console.log(result.text);
```

`brief` 需要写清全部写作要求（题材、人物、篇幅、语气、禁止项、已有原文等）。`inksoul_styles()` 会列出当前内置风格。

## 内置风格与提示词

当前内置风格 `webnovel-light`：

- 网络小说风格，以日式轻小说作者的口吻写作；
- 不强制加入修辞手法；
- 禁止出现指示精准时间的词语；
- 除人物对话外，不出现没有意义的数字；
- 至少一半句子使用长难句，且长难句要有从句、修饰成分或逻辑连接支撑，不能靠逗号串联大量短句冒充。

插件提示词共 16 层：`base.md` → `story/GUARD.md` → 12 个 story 技能 → `story/craft-long.md` → `styles/webnovel-light.md`。预设入口会在此基础上追加 `prompts/agent.md` 与 `prompts/policy.md`。

## 插件配置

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

- `provider` / `model` / `reasoningEffort`：可选；不填时使用宿主当前模型路由（`ctx.agentDefaultModel.currentSelection()`）。
- `defaultStyle`：默认风格，当前为 `webnovel-light`。
- `maxTokens`：单次生成上限，默认 `8192`。
- `timeoutMs`：单次调用总超时，默认 `180000` 毫秒。
- 插件不保存任何 API Key，模型调用使用 DSH 已配置的 provider 凭据。

## 仓库结构

```
plugin/dsh-inksoul/   当前产品：DSH 插件与 InkSoul 预设（npm: dsh-inksoul）
src/、prompts/、tests/  根目录的早期 CLI/实验代码（历史保留，不属于当前产品入口）
```

插件包的完整文档见 [plugin/dsh-inksoul/README.md](plugin/dsh-inksoul/README.md)。

## 开发与测试

```sh
cd plugin/dsh-inksoul
npm test
```

插件测试共 17 项，使用假的 `ctx.llm` 和 `systemPrompt`，不发起真实模型请求。

## 许可

- 插件代码：MIT（项目根目录 `LICENSE`）。
- 提示词与写作技能的第三方许可保留在 `plugin/dsh-inksoul/prompts/` 下：`THIRD_PARTY_NOTICES.md`、`prompts/story/OH-STORY-*`。

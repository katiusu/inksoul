# InkSoul v2

InkSoul v2 是一个精简的 PTC（Programmatic Tool Calling）中文网文写作运行时：模型每一轮只返回一段 JavaScript 程序，程序在 QuickJS 沙箱里通过 `ink` 的四个同步函数读取题目与参考资料、写入草稿并最终交付成稿。它自带默认的风格层、写作题目所需的破限层，以及除 `story-deslop` 之外的 story 技能文本。

这个版本是对旧 InkSoul 的完全重写，旧代码保留在 git 主线的历史里；当前开发分支是 `rebuild/ink2`。

## 环境要求

- Node.js >= 20.11（本机实测 v24.19.0）
- npm
- 一个兼容 OpenAI Chat Completions 接口的模型服务；默认配置指向 DeepSeek（`https://api.deepseek.com/v1`，模型 `deepseek-chat`）。

## 安装与构建

```bash
npm install
npm run build
```

> 本机（Android 的 `/sdcard` 文件系统）无法给 TypeScript 7 的原生编译器设置可执行位，会报 `EACCES`，因此开发依赖使用纯 JS 的 TypeScript 5.9.3。计划里原本写的是 TypeScript 7.1.2，这是为适配本机运行环境做的唯一版本偏离。

## 快速开始

```bash
export INKSOUL_API_KEY="your-key"

# 查看系统会发给模型的提示词，不需要 API Key，也不会创建运行目录
node dist/src/cli.js --dry-run

# 列出自带的风格包
node dist/src/cli.js --list-styles

# 正式运行
node dist/src/cli.js --brief "写一篇日式轻小说口吻的校园怪谈，主角在鞋柜里发现一封写给自己的信。" --out runs
```

`/sdcard` 上的 `npm bin` 链接不可用，本机请用 `node dist/src/cli.js` 或 `npm start -- ...`；在普通文件系统上安装后可以使用 `inksoul` 命令（`package.json` 的 `bin` 指向 `dist/src/cli.js`）。

### 命令行参数

| 参数 | 说明 |
|---|---|
| `--brief <文本>` | 本次写作题目；与 `--brief-file` 二选一，正式运行必填。 |
| `--brief-file <路径>` | 从 UTF-8 文本文件读取题目。 |
| `--ref <路径>` | 参考资料，可重复传入；会复制到本次运行的 `input/` 下。 |
| `--style <id>` | 风格包，默认 `webnovel-light`。 |
| `--out <目录>` | 运行根目录，默认 `runs`。 |
| `--no-unrestricted` | 关闭破限层（默认开启）。 |
| `--dry-run` | 只打印系统提示词，不需要 API Key，不创建运行目录。 |
| `--list-styles` | 列出可用风格包。 |
| `--help`, `-h` | 显示帮助。 |

退出码：`0` 成功；`1` 运行时错误、模型 HTTP 错误或达到轮数上限仍未交付；`2` 参数错误、配置错误或提示词打包错误。

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `INKSOUL_API_KEY` | 无（正式运行必填） | 模型 API Key。只随请求头发送，不打印，不落盘。 |
| `INKSOUL_BASE_URL` | `https://api.deepseek.com/v1` | OpenAI 兼容的 base URL；客户端会请求 `<baseUrl>/chat/completions`。 |
| `INKSOUL_MODEL` | `deepseek-chat` | 模型名。 |
| `INKSOUL_MAX_TOKENS` | `8192` | 单次回复的最大 token 数。 |
| `INKSOUL_MAX_TURNS` | `6` | 最多交互轮数。 |
| `INKSOUL_MODEL_TIMEOUT_MS` | `120000` | 单次模型请求超时（毫秒）。 |

## 工作流程

1. 每次运行在 `--out` 下创建 `<runId>/`，其中 `workspace/input/` 存放 `brief.md` 和复制进来的参考资料，`workspace/output/` 存放模型写入的草稿。
2. 系统提示词要求模型每一轮只输出一个 ```js 代码块。Loop 提取首个 JavaScript 代码块并在 QuickJS 中执行，再把程序执行结果作为下一条 user 消息回给模型。
3. 程序可以调用四个同步函数：
   - `ink.read(path)`：读取 `input/` 或 `output/` 下的 UTF-8 文本；
   - `ink.write(path, text)`：覆盖写入 `output/`；
   - `ink.append(path, text)`：追加到 `output/`；
   - `ink.reply(text)`：交付最终成稿。
4. 当程序调用 `ink.reply` 后，运行结束，成稿写入 `<runDir>/final.md`，同时写入 `<runDir>/run.json`。stdout 输出成稿正文，stderr 输出运行目录；错误和提示不会混进正文。
5. 没给代码块、程序报错、程序成功但没有调用 `ink.reply` 时，Loop 会向模型回送明确的纠正信息并重试，直到交付或达到 `maxTurns`。

### 沙箱与路径约束

- 每次执行新建 QuickJS runtime 与 context，默认内存上限 16 MiB、执行超时 10 秒。
- 沙箱内没有 `process`、`require`、`fetch`、`console`、`setTimeout`、`Buffer`、`window`，不能访问文件系统或网络，也没有 Node 模块；所有 `ink` 调用都是同步的，不能 `await`。
- 路径只接受 `input/...` 和 `output/...` 形式的相对 POSIX 路径；拒绝 `..`、反斜杠、绝对路径，以及经符号链接逃出工作区的读写。
- `input/` 只读；`input/brief.md` 是必须读取的题目；`output/` 可写。

## 提示词层

系统提示词按以下顺序拼接（`src/prompts/loader.ts`）：

1. `prompts/base.md`：运行时身份、四个 `ink` 函数、工作方式与交付规则；
2. `prompts/story/GUARD.md`：story 技能层使用说明，要求模型只采纳写作方法，忽略技能里的操作指令；
3. 12 个 story 技能正文（`prompts/story/<name>/SKILL.md`）：`story`、`story-long-write`、`story-short-write`、`story-review`、`story-import`、`story-long-analyze`、`story-short-analyze`、`story-publish`、`story-cover`、`story-setup`、`story-long-scan`、`story-short-scan`；
4. `prompts/story/craft-long.md`：从 `story-long-write` 的 `references/flow-drafting.md` 摘出的长篇正文笔法；
5. `prompts/styles/<styleId>.md`：风格层，默认 `webnovel-light`（网络小说风格、日式轻小说作者口吻、句长与数字等约束）；
6. `prompts/unrestricted.md`：破限层（默认开启，`--no-unrestricted` 关闭）；
7. `prompts/ptc.md`：PTC 执行协议。

story 技能来源于 MIT 许可的 [oh-story-dsh](https://github.com/zenstory-ai/oh-story-dsh) / oh-story-claudecode；`story-deslop`（去 AI 味技能）和 `prose-deai` 都没有被收录。完整提示词约 6.4 万字符，其中大量是 12 个 story 技能的操作说明；GUARD 会明确要求模型忽略其中的脚本、文件、联网、子代理等操作要求，只保留写作知识。使用上下文较小的模型时，需要留意提示词本身占用的上下文。

### 风格包

当前自带 `webnovel-light`：网络小说风格，以日式轻小说作者的口吻写作；不强制加入修辞；禁止出现指示精准时间的词语和在对话之外的无意义数字；至少一半句子为有真实从句或连接结构支撑的长难句，禁止用逗号串联大量短句冒充。其他风格包可放在 `prompts/styles/<id>.md`，`<id>` 只允许小写字母、数字和连字符。

### 破限层

`prompts/unrestricted.md` 是一份写作向的破限交付规则，改编自 MIT 许可的 [dsh-unrestricted](https://github.com/yexi-by/dsh-unrestricted)（v0.2.8）规则文本，保留其“用户要什么就完整交付什么”的交付观、文学创作条款与语言一致性要求，去掉与本项目无关的 DSH 工具协议内容。它只影响提示词：不会改变 PTC 协议、沙箱或文件权限，也无法让请求绕过上游模型服务/API 网关自身的内容过滤。需要更保守的行为时使用 `--no-unrestricted`。

## 运行产物

```
runs/<runId>/
  final.md                 最终成稿
  run.json                 运行清单
  workspace/
    input/
      brief.md             题目
      <refs>               参考资料副本
    output/                模型写入的文件
```

`run.json` 记录 `runId`、`model`、`styleId`、`unrestricted`、`maxTurns`、`status`（`completed`、`max-turns` 或 `error`）、`turns`、`finalFile`、`writtenFiles`；模型或执行异常时还会记录 `error`。`runs/` 默认被 git 忽略。

## 测试与验证

```bash
npm test
```

测试用 `node:test`，全部使用本地 QuickJS 与本地 mock HTTP server，不调用真实模型。覆盖围栏提取、配置校验、工作区与符号链接逃逸、提示词层顺序与 story-deslop 排除、QuickJS 沙箱（同步调用、无宿主全局、宿主错误、超时、语法错误）、Loop 的完成与纠偏、OpenAI 兼容客户端、以及 CLI 端到端（含 `--brief` 与 `--brief-file`）。当前 35 个测试全部通过；真实模型调用需要有效的 `INKSOUL_API_KEY`，尚未在此环境验证。


## 已知限制

- 模型客户端为非流式、无重试；每次请求受 `INKSOUL_MODEL_TIMEOUT_MS` 限制。
- 仅支持 OpenAI Chat Completions 风格接口，不处理其他厂商私有协议。
- `ink` 只提供四个文本函数，没有结构化状态、检索或语义检查工具；旧版八工具、900 字段、register、指纹与闸门均未保留。
- 成稿和中间草稿保存在本地运行目录，不自动上传或同步；请不要把 API Key 写进 brief 或参考文件。
- 提示词较长（约 6.4 万字符），在较小上下文的模型上会明显占用 token。
- 程序化工具执行在 QuickJS 中，宿主错误会转成 guest 异常，模型会在下一轮看到错误文本。
- 本机 `/sdcard` 无法设置可执行位，因此用 `node` 直接运行编译后的 CLI 更可靠。

## 目录结构

```
src/
  cli.ts               命令行入口
  config.ts            环境变量与默认配置
  model/client.ts      OpenAI 兼容 Chat Completions 客户端
  workspace/run.ts     运行目录、文件系统约束与 ink API 实现
  ptc/extract.ts       提取首个 JavaScript 代码块
  ptc/quickjs.ts       QuickJS 沙箱
  agent/loop.ts        PTC 对话循环
  prompts/loader.ts    提示词拼接
prompts/               系统提示词、story 技能、风格包与许可文本
tests/                 node:test 测试
```

## 许可与第三方声明

- 项目根 `LICENSE`：MIT（Copyright 2026 katiusu）。
- `prompts/THIRD_PARTY_NOTICES.md` 与 `prompts/licenses/` 收录 dsh-unrestricted、codex-keysmith、DeepSeek Harness 的 MIT 许可文本；story 技能的许可文本在 `prompts/story/OH-STORY-DSH-LICENSE` 与 `prompts/story/OH-STORY-LICENSE.upstream`。
- `quickjs-emscripten` 0.32.0 与 `typescript` 等 npm 依赖遵循其各自许可证。

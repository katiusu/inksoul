# dsh-inksoul-preset

DSH 的 **InkSoul** agent 预设：把 InkSoul 的小说写作提示做成一个可在预设菜单里选择的 PTC agent。正文由模型本人撰写，不通过 `inksoul_write` 生成；小说默认保存为当前工作区内以小说名命名的文件夹里的 Markdown，写作前按相关 story 技能完成设定、提纲和细纲。PTC 工具用于读写文件、查资料、保存和校对，不代写正文。

## 包含什么

- 一个 `@deepseek-ai/dsh-agent-preset` 预设声明：`id: inksoul`、显示名 **InkSoul**、`order: 28`。
- 复制官方 `ptc` 预设的工具插件清单：文件、检索、bash、网页、plan、compaction、delegation、goal、ask-user、todo、present 等；直接挂 `tool-executor-ptc` 启用 PTC，不使用已弃用的 `tool-presentation`。
- 提示词插件 `dsh-inksoul-preset`：复用 [dsh-inksoul](../dsh-inksoul) 的 `assembleSystemPrompt()`，把 InkSoul 的提示词栈放进 `deployment:persona-prefix`。
- 在 InkSoul 预设作用域内用同名的 `inksoul:policy` 节覆盖宿主 `dsh-inksoul` 的“用 inksoul_write 写小说”策略，改为“按 story 技能流程写并保存为 Markdown”。

## 写作与保存流程

1. 先判定长篇/短篇等任务类型，选择并执行相关 `story-*` 技能。
2. 长篇先按 `story-long-write` 完成设定、卷纲和要写的章节细纲；短篇先按 `story-short-write` 完成设定和小节大纲。
3. 正文由模型本人在主会话撰写，使用 PTC 文件工具保存并回读确认。
4. 默认保存到当前工作区的 `小说名/` 文件夹（不存在就新建）。长篇使用 `设定/`、`大纲/`、`正文/` 等目录，短篇使用 `设定.md`、`小节大纲.md`、`正文.md`，所有设定、大纲、细纲和正文均为 Markdown。
5. 最终回复报告保存位置与完成内容；用户要求贴出正文时再贴。

## 提示词层序

1. `prompts/agent.md`：预设身份、story 技能路由、长篇提纲与细纲要求、Markdown 保存和交付规则、PTC 工具只做辅助。
2. `dsh-inksoul` 的 `assembleSystemPrompt()`：`base` → `story/GUARD` → 12 个 story 技能 → `craft-long` → `styles/webnovel-light`；默认到此为止，共享破限开关开启时追加 `unrestricted`，该开关在每次组装提示词时读取。
3. `prompts/policy.md`：作为 `inksoul:policy` 节（order 9600）覆盖宿主同名节，固定 story 技能流程优先、默认 Markdown 保存、最终回复报告位置。
4. 一个靠后的 `inksoul:preset-delivery` 节，重申 Markdown 保存、技能流程和不代写正文。

提示词插件的配置：

```yaml
- id: inksoul-prompt
  name: 'dsh-inksoul-preset'
  config:
    styleId: webnovel-light
```

破限层不再由本预设的配置项控制。在插件管理页打开 `dsh-inksoul` 或 `dsh-inksoul-preset` 的详情，使用「InkSoul 破限层」卡片即可；它与 `dsh-inksoul` 工具共用同一个开关，默认关闭，下一次模型请求生效，无需重启。旧的 `unrestricted` 配置会被忽略。若宿主同时启用 `dsh-unrestricted`，两层会叠加。

## 安装（只装 web profile）

```sh
dsh plugin --profile web add link:/sdcard/Project/InkSoul/plugin/dsh-inksoul-preset
python3 /root/.dsh/plugin-manager.py enable-state dsh-inksoul-preset
```

安装后检查 web profile 的 `dsh.profile.bundles` 里包含 `dsh-inksoul-preset`，然后重启 DSH Web（web profile 是 `patchReload: startup`）。重启后在预设菜单选择 **InkSoul**，开一个新会话即可。

- 不会改变默认预设，也不会改动 `dsh-inksoul` 原有的工具。
- 不安装到 headless profile。
- 本包通过相对路径复用同级的 `dsh-inksoul` 包，因此以 link 方式安装；两者需保持在同一目录下。

## 测试

```sh
cd /sdcard/Project/InkSoul/plugin/dsh-inksoul-preset
npm test
```

测试使用假的 `systemPrompt` 上下文和临时状态目录，不发起模型请求；校验默认 16 层提示词（纯函数传入 `unrestricted: true` 时 17 层）、共享开关在每次组装时的动态生效、story 技能路由、Markdown 保存规则、4 个系统提示节的注册、打包声明和 PTC 配置。

## 已知边界

- agent 预设不是沙箱；宿主级的记忆、设备工具、全局 skill 等仍会注入提示词，但写作规则覆盖了宿主的 `inksoul:policy`。
- story 技能引用的 `references/`、`scripts/`、子代理等资源未随包收录，提示词按 `story/GUARD` 的要求用主会话完成等价步骤。
- 真实成稿质量需要在重启后选择 InkSoul 新会话验证；本仓库的单元测试不验证模型输出。
- 依赖 DSH `@deepseek-ai/dsh-agent-preset` 和 PTC runtime（官方 `ptc` 预设存在的环境即可）。

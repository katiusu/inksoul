import type { ChatClient, ChatMessage } from "../model/client.js";
import { extractJsProgram } from "../ptc/extract.js";
import { QuickJsRuntime } from "../ptc/quickjs.js";
import type { RunWorkspace } from "../workspace/run.js";

export interface AgentLoopOptions {
  client: ChatClient;
  system: string;
  workspace: RunWorkspace;
  maxTurns: number;
}

export interface LoopResult {
  status: "completed" | "max-turns";
  reply: string;
  turns: number;
  writtenFiles: string[];
  messages: ChatMessage[];
}

export class LoopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoopError";
  }
}

function initialUserMessage(workspace: RunWorkspace): string {
  const inputs = workspace.inputFiles.map((file) => `- ${file}`).join("\n");
  return [
    "你正在执行一次写作任务。",
    "",
    "工作区输入文件：",
    inputs,
    "",
    "请先读取 input/brief.md 和需要的参考文件，再按系统提示中的写作规则开始。",
    "每一轮只回复一个 ```js 代码块；需要交付时调用 ink.reply(text) 提交完整成稿，也可以先把草稿写入 output/。",
  ].join("\n");
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<LoopResult> {
  if (!Number.isSafeInteger(options.maxTurns) || options.maxTurns < 1) {
    throw new LoopError("maxTurns must be a positive integer");
  }
  const runtime = await QuickJsRuntime.create();
  const { client, system, workspace, maxTurns } = options;
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: initialUserMessage(workspace) },
  ];
  try {
    for (let turn = 1; turn <= maxTurns; turn += 1) {
      const assistantText = await client.complete(messages);
      messages.push({ role: "assistant", content: assistantText });
      const program = extractJsProgram(assistantText);
      if (program === null || program.trim().length === 0) {
        const feedback =
          "No JavaScript code block found. 每一轮回复必须包含一个 ```js 代码块，并在程序里通过 ink 读取、写入或交付。请重新回复一个代码块。";
        messages.push({ role: "user", content: feedback });
        continue;
      }
      workspace.session.beginTurn();
      const execution = await runtime.execute(program, workspace.session);
      if (!execution.ok) {
        messages.push({
          role: "user",
          content: [
            "程序执行失败：",
            execution.error,
            "",
            "请阅读错误信息，修正后重新回复一个 ```js 代码块。不要原样重发失败的程序。",
          ].join("\n"),
        });
        continue;
      }
      const reply = workspace.session.replyText;
      if (reply.trim().length > 0) {
        return {
          status: "completed",
          reply,
          turns: turn,
          writtenFiles: workspace.session.writtenFiles,
          messages,
        };
      }
      const files = workspace.session.writtenFiles;
      const fileHint = files.length > 0 ? files.join("、") : "（本轮没有写入新文件）";
      messages.push({
        role: "user",
        content: [
          "程序执行成功，但还没有调用 ink.reply(text) 交付成稿。",
          `当前已写入的文件：${fileHint}`,
          "请继续；需要交付时调用 ink.reply(text)，把完整成稿传给它。",
        ].join("\n"),
      });
    }
    return {
      status: "max-turns",
      reply: "",
      turns: maxTurns,
      writtenFiles: workspace.session.writtenFiles,
      messages,
    };
  } finally {
    // QuickJS runtime holds no open handles; this finally block documents the
    // lifetime and leaves room for future cleanup without changing the loop.
  }
}

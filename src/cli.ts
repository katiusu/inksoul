#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigError, loadConfig } from "./config.js";
import { LoopError, runAgentLoop } from "./agent/loop.js";
import { ModelError, createOpenAIChatClient } from "./model/client.js";
import {
  DEFAULT_STYLE_ID,
  PromptPackError,
  assembleSystemPrompt,
  listStyles,
} from "./prompts/loader.js";
import { WorkspaceError, createRunWorkspace } from "./workspace/run.js";

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env?: NodeJS.ProcessEnv;
}

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

interface ParsedArgs {
  brief?: string;
  briefFile?: string;
  refs: string[];
  style: string;
  out: string;
  unrestricted: boolean;
  dryRun: boolean;
  listStyles: boolean;
  help: boolean;
}

const USAGE = `InkSoul v2 — 最小 PTC 写作代理

用法:
  inksoul --brief <text> [--ref <file>]... [--style <id>] [--out <dir>] [--no-unrestricted]
  inksoul --brief-file <path> [--ref <file>]... [--style <id>] [--out <dir>] [--no-unrestricted]
  inksoul --dry-run [--style <id>] [--no-unrestricted]
  inksoul --list-styles
  inksoul --help

选项:
  --brief <text>        题目/任务文本；与 --brief-file 二选一（dry-run 可省略）
  --brief-file <path>   从文件读取题目/任务；与 --brief 二选一
  --ref <file>          参考文件，可重复
  --style <id>          风格包，默认 webnovel-light
  --out <dir>           运行输出根目录，默认 runs
  --no-unrestricted     关闭破限层
  --dry-run             只打印系统提示词，不调用模型、不建工作区
  --list-styles         列出可用风格
  --help, -h            显示帮助

环境:
  INKSOUL_API_KEY               API 密钥（非 dry-run 必填）
  INKSOUL_BASE_URL              默认 https://api.deepseek.com/v1
  INKSOUL_MODEL                 默认 deepseek-chat
  INKSOUL_MAX_TOKENS            默认 8192
  INKSOUL_MAX_TURNS             默认 6
  INKSOUL_MODEL_TIMEOUT_MS      默认 120000

退出码: 0 成功；1 运行失败/达到轮数上限；2 参数、配置或提示词包错误
`;

function readOptionValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined) throw new UsageError(`${flag} requires a value`);
  return value;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    refs: [],
    style: DEFAULT_STYLE_ID,
    out: "runs",
    unrestricted: true,
    dryRun: false,
    listStyles: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case "--help":
      case "-h":
        parsed.help = true;
        break;
      case "--list-styles":
        parsed.listStyles = true;
        break;
      case "--dry-run":
        parsed.dryRun = true;
        break;
      case "--no-unrestricted":
        parsed.unrestricted = false;
        break;
      case "--brief":
        parsed.brief = readOptionValue(argv, i, arg);
        i += 1;
        break;
      case "--brief-file":
        parsed.briefFile = readOptionValue(argv, i, arg);
        i += 1;
        break;
      case "--ref":
        parsed.refs.push(readOptionValue(argv, i, arg));
        i += 1;
        break;
      case "--style":
        parsed.style = readOptionValue(argv, i, arg);
        i += 1;
        break;
      case "--out":
        parsed.out = readOptionValue(argv, i, arg);
        i += 1;
        break;
      default:
        throw new UsageError(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeRunJson(runDir: string, data: Record<string, unknown>): void {
  writeFileSync(join(runDir, "run.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function readBriefFile(path: string): string {
  try {
    return readFileSync(resolve(path), "utf8");
  } catch (error) {
    throw new UsageError(`Cannot read --brief-file: ${toMessage(error)}`);
  }
}

export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const env = io.env ?? process.env;
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.stdout(USAGE.endsWith("\n") ? USAGE : `${USAGE}\n`);
      return 0;
    }
    if (args.listStyles) {
      for (const style of listStyles()) io.stdout(`${style}\n`);
      return 0;
    }
    if (args.brief !== undefined && args.briefFile !== undefined) {
      throw new UsageError("--brief and --brief-file cannot be used together");
    }
    const prompt = assembleSystemPrompt({ styleId: args.style, unrestricted: args.unrestricted });
    if (args.dryRun) {
      io.stdout(prompt.system.endsWith("\n") ? prompt.system : `${prompt.system}\n`);
      return 0;
    }
    if (args.brief === undefined && args.briefFile === undefined) {
      throw new UsageError("--brief or --brief-file is required unless --dry-run is used");
    }
    const brief = args.brief !== undefined ? args.brief : readBriefFile(args.briefFile as string);
    if (brief.trim().length === 0) throw new UsageError("brief must not be empty");
    const config = loadConfig(env);
    if (!config.apiKey) {
      throw new UsageError("INKSOUL_API_KEY is required unless --dry-run is used");
    }
    const client = createOpenAIChatClient(config);
    const workspace = createRunWorkspace({
      baseDir: resolve(args.out),
      brief,
      refs: args.refs,
    });
    const baseManifest = {
      runId: workspace.runId,
      model: config.model,
      styleId: prompt.styleId,
      unrestricted: args.unrestricted,
      maxTurns: config.maxTurns,
    };
    let result;
    try {
      result = await runAgentLoop({
        client,
        system: prompt.system,
        workspace,
        maxTurns: config.maxTurns,
      });
    } catch (error) {
      writeRunJson(workspace.runDir, {
        ...baseManifest,
        status: "error",
        error: toMessage(error),
      });
      throw error;
    }
    writeFileSync(join(workspace.runDir, "final.md"), result.reply, "utf8");
    writeRunJson(workspace.runDir, {
      ...baseManifest,
      status: result.status,
      turns: result.turns,
      finalFile: "final.md",
      writtenFiles: result.writtenFiles,
    });
    io.stderr(`run: ${workspace.runDir}\n`);
    if (result.status === "completed") {
      io.stdout(result.reply.endsWith("\n") ? result.reply : `${result.reply}\n`);
      return 0;
    }
    io.stderr("ink: reached the turn limit without a delivered draft\n");
    return 1;
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`ink: ${error.message}\n\nRun with --help for usage.\n`);
      return 2;
    }
    if (error instanceof ConfigError || error instanceof PromptPackError) {
      io.stderr(`ink: ${error.message}\n`);
      return 2;
    }
    if (error instanceof ModelError || error instanceof WorkspaceError || error instanceof LoopError) {
      io.stderr(`ink: ${error.message}\n`);
      return 1;
    }
    io.stderr(`ink: ${toMessage(error)}\n`);
    return 1;
  }
}

async function main(): Promise<void> {
  const code = await runCli(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
  process.exitCode = code;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main().catch((error) => {
    process.stderr.write(`ink: ${toMessage(error)}\n`);
    process.exitCode = 1;
  });
}

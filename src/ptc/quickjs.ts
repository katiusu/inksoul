import {
  getQuickJS,
  isSuccess,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSWASMModule,
} from "quickjs-emscripten";
import type { InkApi } from "../workspace/run.js";

export interface QuickJsRuntimeOptions {
  memoryLimitBytes?: number;
  timeoutMs?: number;
}

export type PtcExecutionResult = { ok: true } | { ok: false; error: string };

let modulePromise: Promise<QuickJSWASMModule> | null = null;

function loadQuickJS(): Promise<QuickJSWASMModule> {
  if (modulePromise === null) modulePromise = getQuickJS();
  return modulePromise;
}

function expectString(context: QuickJSContext, handle: QuickJSHandle | undefined, label: string): string {
  if (handle === undefined) throw new Error(`${label} requires a string argument`);
  if (context.typeof(handle) !== "string") throw new Error(`${label} requires a string argument`);
  return context.getString(handle);
}

function installInk(context: QuickJSContext, api: InkApi): void {
  const ink = context.newObject();
  const readFn = context.newFunction("read", (pathHandle) => {
    const path = expectString(context, pathHandle, "ink.read(path)");
    return context.newString(api.read(path));
  });
  context.setProp(ink, "read", readFn);
  readFn.dispose();
  const writeFn = context.newFunction("write", (pathHandle, textHandle) => {
    const path = expectString(context, pathHandle, "ink.write(path, text)");
    const text = expectString(context, textHandle, "ink.write(path, text)");
    api.write(path, text);
  });
  context.setProp(ink, "write", writeFn);
  writeFn.dispose();
  const appendFn = context.newFunction("append", (pathHandle, textHandle) => {
    const path = expectString(context, pathHandle, "ink.append(path, text)");
    const text = expectString(context, textHandle, "ink.append(path, text)");
    api.append(path, text);
  });
  context.setProp(ink, "append", appendFn);
  appendFn.dispose();
  const replyFn = context.newFunction("reply", (textHandle) => {
    const text = expectString(context, textHandle, "ink.reply(text)");
    api.reply(text);
  });
  context.setProp(ink, "reply", replyFn);
  replyFn.dispose();
  context.setProp(context.global, "ink", ink);
  ink.dispose();
}

function formatQuickJsError(context: QuickJSContext, handle: QuickJSHandle): string {
  let dumped: unknown;
  try {
    dumped = context.dump(handle);
  } catch {
    return "QuickJS execution failed";
  }
  if (typeof dumped === "string") return dumped;
  if (dumped && typeof dumped === "object") {
    const record = dumped as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name : "";
    const message = typeof record.message === "string" ? record.message : "";
    const stack = typeof record.stack === "string" ? record.stack : "";
    const base = [name, message].filter(Boolean).join(": ") || JSON.stringify(dumped);
    const combined = stack ? `${base}\n${stack}` : base;
    return combined.length > 2000 ? `${combined.slice(0, 2000)}...` : combined;
  }
  if (dumped === undefined) return "QuickJS execution failed";
  return String(dumped);
}

export class QuickJsRuntime {
  private constructor(
    private readonly module: QuickJSWASMModule,
    private readonly options: Required<QuickJsRuntimeOptions>,
  ) {}

  static async create(options: QuickJsRuntimeOptions = {}): Promise<QuickJsRuntime> {
    const memoryLimitBytes = options.memoryLimitBytes ?? 16 * 1024 * 1024;
    const timeoutMs = options.timeoutMs ?? 10000;
    if (!Number.isFinite(memoryLimitBytes) || memoryLimitBytes <= 0) {
      throw new Error("memoryLimitBytes must be a positive number");
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error("timeoutMs must be a positive number");
    }
    const module = await loadQuickJS();
    return new QuickJsRuntime(module, { memoryLimitBytes, timeoutMs });
  }

  async execute(program: string, api: InkApi): Promise<PtcExecutionResult> {
    const runtime = this.module.newRuntime();
    let context: QuickJSContext | undefined;
    let timedOut = false;
    const deadline = Date.now() + this.options.timeoutMs;
    try {
      runtime.setMemoryLimit(this.options.memoryLimitBytes);
      runtime.setInterruptHandler(() => {
        if (Date.now() >= deadline) {
          timedOut = true;
          return true;
        }
        return false;
      });
      context = runtime.newContext();
      installInk(context, api);
      const result = context.evalCode(program, "program.js");
      if (!isSuccess(result)) {
        const detail = formatQuickJsError(context, result.error);
        result.dispose();
        return {
          ok: false,
          error: timedOut ? `Execution timed out after ${this.options.timeoutMs}ms` : detail,
        };
      }
      result.dispose();
      return { ok: true };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        error: timedOut ? `Execution timed out after ${this.options.timeoutMs}ms` : detail,
      };
    } finally {
      try {
        context?.dispose();
      } finally {
        runtime.dispose();
      }
    }
  }
}

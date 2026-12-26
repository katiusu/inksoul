import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, win32 } from "node:path";

export interface InkApi {
  read(path: string): string;
  write(path: string, text: string): void;
  append(path: string, text: string): void;
  reply(text: string): void;
}

export class WorkspaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export interface CreateRunWorkspaceOptions {
  baseDir: string;
  brief: string;
  refs?: string[];
  runId?: string;
}

export interface RunWorkspace {
  runId: string;
  runDir: string;
  workspaceDir: string;
  inputDir: string;
  outputDir: string;
  inputFiles: string[];
  session: InkSession;
}

interface SandboxPath {
  root: "input" | "output";
  inner: string;
  display: string;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isInside(rootReal: string, targetReal: string): boolean {
  const rel = relative(rootReal, targetReal);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function nearestExisting(target: string): string {
  let current = target;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}

function splitPath(raw: string): SandboxPath {
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0")) {
    throw new WorkspaceError("Invalid workspace path");
  }
  if (raw.includes("\\") || isAbsolute(raw) || win32.isAbsolute(raw)) {
    throw new WorkspaceError("Workspace paths must be relative POSIX paths");
  }
  const segments = raw.split("/").filter((segment) => segment.length > 0 && segment !== ".");
  if (segments.some((segment) => segment === "..")) {
    throw new WorkspaceError("Workspace paths must not contain '..'");
  }
  if (segments.length < 2) {
    throw new WorkspaceError("Workspace paths must start with input/ or output/");
  }
  const root = segments[0];
  if (root !== "input" && root !== "output") {
    throw new WorkspaceError("Workspace paths must start with input/ or output/");
  }
  const rest = segments.slice(1);
  if (rest.length === 0) throw new WorkspaceError("Workspace path must name a file");
  const inner = rest.join("/");
  return { root, inner, display: `${root}/${inner}` };
}

function uniqueInputName(base: string, used: Set<string>): string {
  if (!base || base === "." || base === ".." || base.includes("/") || base.includes("\\")) {
    throw new WorkspaceError("Reference file has an invalid name");
  }
  const ext = extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${stem}-${counter}${ext}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export class InkSession implements InkApi {
  private readonly inputDir: string;
  private readonly outputDir: string;
  private readonly inputReal: string;
  private readonly outputReal: string;
  private readonly replies: string[] = [];
  private readonly files = new Set<string>();

  constructor(inputDir: string, outputDir: string) {
    this.inputDir = resolve(inputDir);
    this.outputDir = resolve(outputDir);
    this.inputReal = realpathSync(this.inputDir);
    this.outputReal = realpathSync(this.outputDir);
  }

  read(path: string): string {
    const target = this.resolveReadTarget(path);
    try {
      return readFileSync(target, "utf8");
    } catch (error) {
      throw new WorkspaceError(`Cannot read ${path}: ${errorMessage(error)}`);
    }
  }

  write(path: string, text: string): void {
    this.assertText(text);
    const target = this.resolveWriteTarget(path);
    try {
      writeFileSync(target.real, text, "utf8");
    } catch (error) {
      throw new WorkspaceError(`Cannot write ${path}: ${errorMessage(error)}`);
    }
    this.files.add(target.display);
  }

  append(path: string, text: string): void {
    this.assertText(text);
    const target = this.resolveWriteTarget(path);
    try {
      appendFileSync(target.real, text, "utf8");
    } catch (error) {
      throw new WorkspaceError(`Cannot append ${path}: ${errorMessage(error)}`);
    }
    this.files.add(target.display);
  }

  reply(text: string): void {
    if (typeof text !== "string") throw new WorkspaceError("ink.reply expects a string");
    if (text.trim().length === 0) throw new WorkspaceError("ink.reply expects non-empty text");
    this.replies.push(text);
  }

  get replyText(): string {
    return this.replies.join("\n\n");
  }

  get writtenFiles(): string[] {
    return Array.from(this.files);
  }

  beginTurn(): void {
    this.replies.length = 0;
  }

  private assertText(text: string): void {
    if (typeof text !== "string") throw new WorkspaceError("text must be a string");
  }

  private resolveReadTarget(raw: string): string {
    const { root, inner, display } = splitPath(raw);
    const rootDir = root === "input" ? this.inputDir : this.outputDir;
    const rootReal = root === "input" ? this.inputReal : this.outputReal;
    const candidate = resolve(rootDir, inner);
    if (!isInside(rootDir, candidate)) throw new WorkspaceError(`Path escapes the workspace: ${raw}`);
    let real: string;
    try {
      real = realpathSync(candidate);
    } catch {
      throw new WorkspaceError(`File does not exist: ${display}`);
    }
    if (!isInside(rootReal, real)) throw new WorkspaceError(`Refusing to read outside ${root}/: ${display}`);
    return real;
  }

  private resolveWriteTarget(raw: string): { real: string; display: string } {
    const { root, inner, display } = splitPath(raw);
    if (root !== "output") throw new WorkspaceError("ink.write/ink.append may only target output/...");
    const candidate = resolve(this.outputDir, inner);
    if (!isInside(this.outputDir, candidate)) throw new WorkspaceError(`Path escapes the workspace: ${raw}`);
    const parent = dirname(candidate);
    const ancestor = nearestExisting(parent);
    let ancestorReal: string;
    try {
      ancestorReal = realpathSync(ancestor);
    } catch {
      throw new WorkspaceError(`Cannot resolve output directory for ${display}`);
    }
    if (!isInside(this.outputReal, ancestorReal)) {
      throw new WorkspaceError(`Refusing to write outside output/: ${display}`);
    }
    try {
      mkdirSync(parent, { recursive: true });
    } catch (error) {
      throw new WorkspaceError(`Cannot create output directory for ${display}: ${errorMessage(error)}`);
    }
    let parentReal: string;
    try {
      parentReal = realpathSync(parent);
    } catch {
      throw new WorkspaceError(`Cannot resolve output directory for ${display}`);
    }
    if (!isInside(this.outputReal, parentReal)) {
      throw new WorkspaceError(`Refusing to write outside output/: ${display}`);
    }
    let info: Stats | undefined;
    try {
      info = lstatSync(candidate);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") {
        throw new WorkspaceError(`Cannot access ${display}: ${errorMessage(error)}`);
      }
    }
    if (info) {
      if (info.isDirectory()) throw new WorkspaceError(`Cannot write to a directory: ${display}`);
      let real: string;
      try {
        real = realpathSync(candidate);
      } catch {
        throw new WorkspaceError(`Refusing to write through an unresolvable link: ${display}`);
      }
      if (!isInside(this.outputReal, real)) {
        throw new WorkspaceError(`Refusing to write outside output/: ${display}`);
      }
      return { real, display };
    }
    return { real: candidate, display };
  }
}

export function createRunWorkspace(options: CreateRunWorkspaceOptions): RunWorkspace {
  if (typeof options.brief !== "string" || options.brief.trim().length === 0) {
    throw new WorkspaceError("Brief must be a non-empty string");
  }
  const refs = options.refs ?? [];
  const usedNames = new Set<string>(["brief.md"]);
  const refPlans: Array<{ source: string; name: string }> = [];
  for (const ref of refs) {
    const source = resolve(ref);
    let info: Stats;
    try {
      info = statSync(source);
    } catch {
      throw new WorkspaceError(`Reference file not found: ${ref}`);
    }
    if (!info.isFile()) throw new WorkspaceError(`Reference is not a file: ${ref}`);
    const name = uniqueInputName(basename(source), usedNames);
    refPlans.push({ source, name });
  }
  const baseDir = resolve(options.baseDir);
  mkdirSync(baseDir, { recursive: true });
  let runId: string;
  if (options.runId !== undefined) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(options.runId)) {
      throw new WorkspaceError("runId may contain only letters, digits, '.', '_' and '-'");
    }
    runId = options.runId;
    if (existsSync(join(baseDir, runId))) {
      throw new WorkspaceError(`Run directory already exists: ${runId}`);
    }
  } else {
    do {
      runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    } while (existsSync(join(baseDir, runId)));
  }
  const runDir = join(baseDir, runId);
  const workspaceDir = join(runDir, "workspace");
  const inputDir = join(workspaceDir, "input");
  const outputDir = join(workspaceDir, "output");
  mkdirSync(inputDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(inputDir, "brief.md"), options.brief, "utf8");
  for (const ref of refPlans) {
    try {
      copyFileSync(ref.source, join(inputDir, ref.name));
    } catch (error) {
      throw new WorkspaceError(`Cannot copy reference ${ref.source}: ${errorMessage(error)}`);
    }
  }
  const inputFiles = ["input/brief.md", ...refPlans.map((ref) => `input/${ref.name}`)];
  const session = new InkSession(inputDir, outputDir);
  return { runId, runDir, workspaceDir, inputDir, outputDir, inputFiles, session };
}

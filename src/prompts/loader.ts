import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export class PromptPackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptPackError";
  }
}

export interface PromptLayer {
  name: string;
  content: string;
}

export interface AssemblePromptOptions {
  styleId?: string;
  unrestricted?: boolean;
}

export interface AssembledPrompt {
  system: string;
  styleId: string;
  layers: PromptLayer[];
}

export const DEFAULT_STYLE_ID = "webnovel-light";
const STYLE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORY_SKILL_ORDER = [
  "story",
  "story-long-write",
  "story-short-write",
  "story-review",
  "story-import",
  "story-long-analyze",
  "story-short-analyze",
  "story-publish",
  "story-cover",
  "story-setup",
  "story-long-scan",
  "story-short-scan",
];
const EXCLUDED_STORY_SKILLS = new Set(["story-deslop"]);

let cachedPromptsDir: string | null = null;

function findPromptsDir(): string {
  if (cachedPromptsDir !== null) return cachedPromptsDir;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, "../../../prompts"), resolve(here, "../../prompts")];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "base.md"))) {
      cachedPromptsDir = candidate;
      return candidate;
    }
  }
  throw new PromptPackError("Cannot locate the prompts/ directory next to the InkSoul package");
}

function readPromptFile(path: string): string {
  let info;
  try {
    info = statSync(path);
  } catch {
    throw new PromptPackError(`Missing prompt file: ${path}`);
  }
  if (!info.isFile()) throw new PromptPackError(`Prompt path is not a file: ${path}`);
  return readFileSync(path, "utf8").trim();
}

function stripFrontmatter(text: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return (match ? text.slice(match[0].length) : text).trim();
}

function storySkillNames(storyDir: string): string[] {
  const present = readdirSync(storyDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && (entry.name === "story" || entry.name.startsWith("story-")))
    .map((entry) => entry.name);
  const names: string[] = [];
  for (const name of STORY_SKILL_ORDER) {
    if (EXCLUDED_STORY_SKILLS.has(name)) continue;
    if (!present.includes(name)) throw new PromptPackError(`Missing bundled story skill: ${name}`);
    names.push(name);
  }
  for (const name of present.sort()) {
    if (!STORY_SKILL_ORDER.includes(name) && !EXCLUDED_STORY_SKILLS.has(name)) names.push(name);
  }
  return names;
}

export function listStyles(): string[] {
  const stylesDir = join(findPromptsDir(), "styles");
  let entries: string[];
  try {
    entries = readdirSync(stylesDir);
  } catch {
    throw new PromptPackError(`Missing styles directory: ${stylesDir}`);
  }
  const styles = entries.filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).sort();
  if (styles.length === 0) throw new PromptPackError("No style packs found");
  return styles;
}

export function assembleSystemPrompt(options: AssemblePromptOptions = {}): AssembledPrompt {
  const styleId = options.styleId ?? DEFAULT_STYLE_ID;
  if (!STYLE_ID_PATTERN.test(styleId)) {
    throw new PromptPackError(`Invalid style id: ${styleId}`);
  }
  const promptsDir = findPromptsDir();
  const stylePath = join(promptsDir, "styles", `${styleId}.md`);
  if (!existsSync(stylePath)) {
    throw new PromptPackError(`Unknown style "${styleId}". Available styles: ${listStyles().join(", ")}`);
  }
  const layers: PromptLayer[] = [];
  layers.push({ name: "base", content: readPromptFile(join(promptsDir, "base.md")) });
  const storyDir = join(promptsDir, "story");
  layers.push({ name: "story/guard", content: readPromptFile(join(storyDir, "GUARD.md")) });
  for (const skill of storySkillNames(storyDir)) {
    const path = join(storyDir, skill, "SKILL.md");
    layers.push({
      name: `story/${skill}`,
      content: `### story skill: ${skill}\n\n${stripFrontmatter(readPromptFile(path))}`,
    });
  }
  layers.push({ name: "story/craft-long", content: readPromptFile(join(storyDir, "craft-long.md")) });
  layers.push({ name: `style/${styleId}`, content: readPromptFile(stylePath) });
  if (options.unrestricted !== false) {
    layers.push({ name: "unrestricted", content: readPromptFile(join(promptsDir, "unrestricted.md")) });
  }
  layers.push({ name: "ptc", content: readPromptFile(join(promptsDir, "ptc.md")) });
  const system = layers.map((layer) => layer.content).join("\n\n");
  return { system, styleId, layers };
}

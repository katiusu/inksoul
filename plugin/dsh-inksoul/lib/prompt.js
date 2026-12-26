import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export class PromptPackError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PromptPackError';
  }
}

export const DEFAULT_STYLE_ID = 'webnovel-light';

const PROMPTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../prompts');
const STYLE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORY_SKILL_ORDER = [
  'story',
  'story-long-write',
  'story-short-write',
  'story-review',
  'story-import',
  'story-long-analyze',
  'story-short-analyze',
  'story-publish',
  'story-cover',
  'story-setup',
  'story-long-scan',
  'story-short-scan',
];
const EXCLUDED_STORY_SKILLS = new Set(['story-deslop']);

function readPromptFile(path) {
  let info;
  try {
    info = statSync(path);
  } catch {
    throw new PromptPackError('Missing prompt file: ' + path);
  }
  if (!info.isFile()) throw new PromptPackError('Prompt path is not a file: ' + path);
  return readFileSync(path, 'utf8').trim();
}

function stripFrontmatter(text) {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return (match ? text.slice(match[0].length) : text).trim();
}

function assertPromptsDir() {
  if (!existsSync(join(PROMPTS_DIR, 'base.md'))) {
    throw new PromptPackError('Cannot locate the bundled prompts/ directory: ' + PROMPTS_DIR);
  }
}

function storySkillNames(storyDir) {
  const present = readdirSync(storyDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && (entry.name === 'story' || entry.name.startsWith('story-')))
    .map((entry) => entry.name);
  const names = [];
  for (const name of STORY_SKILL_ORDER) {
    if (EXCLUDED_STORY_SKILLS.has(name)) continue;
    if (!present.includes(name)) throw new PromptPackError('Missing bundled story skill: ' + name);
    names.push(name);
  }
  for (const name of present.sort()) {
    if (!STORY_SKILL_ORDER.includes(name) && !EXCLUDED_STORY_SKILLS.has(name)) names.push(name);
  }
  return names;
}

function styleTitle(path, fallback) {
  try {
    const heading = /^#\s+(.+)$/m.exec(readFileSync(path, 'utf8'));
    if (!heading) return fallback;
    return heading[1].replace(/^风格层[:：]\s*/, '').trim() || fallback;
  } catch {
    return fallback;
  }
}

export function listStyles() {
  assertPromptsDir();
  const stylesDir = join(PROMPTS_DIR, 'styles');
  let entries;
  try {
    entries = readdirSync(stylesDir);
  } catch {
    throw new PromptPackError('Missing styles directory: ' + stylesDir);
  }
  const styles = entries
    .filter((name) => name.endsWith('.md'))
    .map((name) => name.slice(0, -3))
    .sort()
    .map((id) => ({
      id,
      title: styleTitle(join(stylesDir, id + '.md'), id),
    }));
  if (styles.length === 0) throw new PromptPackError('No style packs found');
  return styles;
}

export function assembleSystemPrompt(options = {}) {
  assertPromptsDir();
  const styleId = options.styleId ?? DEFAULT_STYLE_ID;
  if (!STYLE_ID_PATTERN.test(styleId)) {
    throw new PromptPackError('Invalid style id: ' + styleId);
  }
  const stylePath = join(PROMPTS_DIR, 'styles', styleId + '.md');
  if (!existsSync(stylePath)) {
    throw new PromptPackError(
      'Unknown style "' + styleId + '". Available styles: ' +
      listStyles().map((style) => style.id).join(', '),
    );
  }

  const layers = [];
  layers.push({ name: 'base', content: readPromptFile(join(PROMPTS_DIR, 'base.md')) });
  const storyDir = join(PROMPTS_DIR, 'story');
  layers.push({ name: 'story/guard', content: readPromptFile(join(storyDir, 'GUARD.md')) });
  for (const skill of storySkillNames(storyDir)) {
    const path = join(storyDir, skill, 'SKILL.md');
    layers.push({
      name: 'story/' + skill,
      content: '### story skill: ' + skill + '\n\n' + stripFrontmatter(readPromptFile(path)),
    });
  }
  layers.push({ name: 'story/craft-long', content: readPromptFile(join(storyDir, 'craft-long.md')) });
  layers.push({ name: 'style/' + styleId, content: readPromptFile(stylePath) });
  if (options.unrestricted !== false) {
    layers.push({ name: 'unrestricted', content: readPromptFile(join(PROMPTS_DIR, 'unrestricted.md')) });
  }
  return { system: layers.map((layer) => layer.content).join('\n\n'), styleId, layers };
}

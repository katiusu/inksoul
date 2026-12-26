import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

const STATE_DIR_NAME = '.dsh-inksoul';
const STATE_FILE_NAME = 'state.json';

/**
 * Directory that holds the shared InkSoul visual switch state. The running
 * DSH process provides DSH_HOME; tests and unusual layouts can override it
 * outright with DSH_INKSOUL_STATE_DIR.
 */
export function stateDir() {
  const override = process.env.DSH_INKSOUL_STATE_DIR;
  if (typeof override === 'string' && override.trim().length > 0) return override;
  const dshHome = process.env.DSH_HOME;
  const home = typeof dshHome === 'string' && dshHome.trim().length > 0 ? dshHome : join(homedir(), '.dsh');
  return join(home, STATE_DIR_NAME);
}

export function stateFilePath() {
  return join(stateDir(), STATE_FILE_NAME);
}

/**
 * Read the current switch value from disk on every call so the tool, the
 * preset and the browser card always observe the same state. A missing or
 * unreadable file means off.
 */
export function isUnrestrictedEnabled() {
  try {
    const parsed = JSON.parse(readFileSync(stateFilePath(), 'utf8'));
    return parsed?.unrestricted === true;
  } catch {
    return false;
  }
}

/**
 * Persist the switch value atomically and return the value that was written.
 * Throws when the directory or file cannot be written; callers convert that
 * into a failed RPC response.
 */
export function setUnrestrictedState(enabled) {
  if (typeof enabled !== 'boolean') {
    throw new TypeError('unrestricted 必须是布尔值');
  }
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  const file = stateFilePath();
  const temporary = join(dir, STATE_FILE_NAME + '.' + randomUUID() + '.tmp');
  writeFileSync(temporary, JSON.stringify({ unrestricted: enabled }, null, 2) + '\n', 'utf8');
  renameSync(temporary, file);
  return enabled;
}

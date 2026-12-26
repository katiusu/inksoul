import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { isUnrestrictedEnabled, setUnrestrictedState, stateFilePath } from '../lib/unrestricted-state.js';

process.env.DSH_INKSOUL_STATE_DIR = mkdtempSync(join(tmpdir(), 'dsh-inksoul-switch-test-'));

test('switch defaults off without a state file and persists boolean values', () => {
  assert.equal(isUnrestrictedEnabled(), false);
  assert.equal(setUnrestrictedState(true), true);
  assert.equal(isUnrestrictedEnabled(), true);
  assert.deepEqual(JSON.parse(readFileSync(stateFilePath(), 'utf8')), { unrestricted: true });
  assert.equal(setUnrestrictedState(false), false);
  assert.equal(isUnrestrictedEnabled(), false);
  assert.throws(() => setUnrestrictedState('yes'), /布尔值/);
});

test('a corrupt state file reads as off', () => {
  try {
    setUnrestrictedState(false);
    writeFileSync(stateFilePath(), '{not json', 'utf8');
    assert.equal(isUnrestrictedEnabled(), false);
  } finally {
    setUnrestrictedState(false);
  }
});

test('state lives under DSH_HOME when no explicit override is set', () => {
  const previousOverride = process.env.DSH_INKSOUL_STATE_DIR;
  const previousHome = process.env.DSH_HOME;
  try {
    delete process.env.DSH_INKSOUL_STATE_DIR;
    process.env.DSH_HOME = '/tmp/fake-dsh-home';
    assert.equal(stateFilePath(), join('/tmp/fake-dsh-home', '.dsh-inksoul', 'state.json'));
  } finally {
    if (previousOverride === undefined) delete process.env.DSH_INKSOUL_STATE_DIR;
    else process.env.DSH_INKSOUL_STATE_DIR = previousOverride;
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  }
});

function makeRpcCtx() {
  let handler = null;
  const ctx = {
    effect(fn) {
      fn();
      return () => {};
    },
    systemPrompt: {
      section() {
        return () => {};
      },
    },
    tools: {
      register() {
        return () => {};
      },
    },
    agentDefaultModel: {
      currentSelection: () => ({ provider: 'deepseek-official', model: 'deepseek-flash' }),
    },
    llm: {
      stream() {
        throw new Error('unused');
      },
    },
    inject(services, callback) {
      assert.deepEqual(services, ['connection']);
      return callback({
        connection: {
          rpc: {
            handle(channel, next) {
              assert.equal(channel, '/dsh-inksoul');
              handler = next;
              return async () => {};
            },
          },
        },
      });
    },
  };
  return { ctx, handler: () => handler };
}

test('host RPC reports and toggles the shared state', async () => {
  try {
    setUnrestrictedState(false);
    const { ctx, handler } = makeRpcCtx();
    apply(ctx, {});
    const rpc = handler();
    assert.equal(typeof rpc, 'function');
    assert.deepEqual(await rpc('status'), { ok: true, value: { unrestricted: false } });
    assert.deepEqual(await rpc('set', { unrestricted: true }), { ok: true, value: { unrestricted: true } });
    assert.equal(isUnrestrictedEnabled(), true);
    assert.deepEqual(await rpc('status'), { ok: true, value: { unrestricted: true } });
    assert.deepEqual(await rpc('set', { args: { unrestricted: false } }), { ok: true, value: { unrestricted: false } });
    assert.equal(isUnrestrictedEnabled(), false);

    const invalid = await rpc('set', { unrestricted: 'yes' });
    assert.equal(invalid.ok, false);
    assert.match(invalid.error.message, /布尔值/);
    const unknown = await rpc('nope');
    assert.equal(unknown.ok, false);
    assert.match(unknown.error.message, /unknown endpoint/);
  } finally {
    setUnrestrictedState(false);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadClient() {
  let definition;
  const context = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          definition = entry;
        },
      },
    },
    console,
  };
  vm.runInNewContext(readFileSync(join(ROOT, 'lib/client.js'), 'utf8'), context, { filename: 'lib/client.js' });
  assert.ok(definition, 'client bundle did not register a module factory');
  const fakeReact = { createElement() { throw new Error('not rendered in this test'); } };
  const exports = definition.factory((id) => {
    if (id === 'react') return fakeReact;
    throw new Error('unexpected module request: ' + id);
  });
  return { definition, exports };
}

test('client registers one switch card for both InkSoul bundles', () => {
  const { definition, exports } = loadClient();
  assert.equal(definition.id, 'dsh-inksoul');
  assert.deepEqual(Array.from(exports.inject), ['slots', 'connection']);
  assert.equal(typeof exports.apply, 'function');

  const registered = [];
  const ctx = {
    get(name) {
      assert.equal(name, 'connection');
      return { rpc: { call: async () => ({ ok: true, value: { unrestricted: false } }) } };
    },
    slots: {
      inject(name, factory) {
        assert.equal(name, 'plugins.bundle.config');
        factory();
      },
      register(options, component) {
        registered.push({ options, component });
        return () => {};
      },
    },
  };
  exports.apply(ctx);
  assert.deepEqual(registered.map((entry) => entry.options.key).sort(), ['dsh-inksoul', 'dsh-inksoul-preset']);
  for (const entry of registered) {
    assert.equal(entry.options.name, 'plugins.bundle.config');
    assert.equal(typeof entry.component, 'function');
  }
});

test('package manifest declares the web client bundle', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.equal(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'), true);
  assert.equal(pkg.files.includes('lib'), true);
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.equal(patch.includes('unrestricted'), false);
});

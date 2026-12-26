import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('defaults to local-only; requires authentication before a broader bind', async () => {
  delete process.env.VEYRA_HOST;
  delete process.env.VEYRA_API_KEYS;
  delete process.env.OPENAI_API_KEY;
  const { startServer } = await import('../src/server.js');
  assert.throws(() => startServer(0, '0.0.0.0'), /Configure VEYRA_API_KEYS/);
  const server = startServer(0);
  try {
    await once(server, 'listening');
    assert.equal(server.address().address, '127.0.0.1');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// Exercise actual server startup instead of relying on exported parsing helpers.
const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));
test('invalid safety limits refuse startup without exposing configuration values', () => {
  const invalid = [
    ['VEYRA_RATE_WINDOW_MS', '0'],
    ['VEYRA_RATE_WINDOW_MS', '2147483648'],
    ['VEYRA_RATE_WINDOW_MS', '0.5'],
    ['VEYRA_RATE_MAX', '0'],
    ['VEYRA_RATE_MAX', '-1'],
    ['VEYRA_RATE_MAX', 'NaN'],
    ['VEYRA_RATE_MAX', '1\n'],
    ['VEYRA_RATE_MAX', '0x10'],
    ['VEYRA_RATE_MAX', '9007199254740992'],
    ['VEYRA_BODY_LIMIT', '0'],
    ['VEYRA_BODY_LIMIT', '1.5'],
    ['VEYRA_BODY_LIMIT', 'Infinity'],
    ['VEYRA_BODY_LIMIT', 'invalid-private-placeholder'],
    ['VEYRA_BODY_LIMIT', ''],
  ];
  for (const [name, value] of invalid) {
    const result = spawnSync(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: '0',
        VEYRA_HOST: '127.0.0.1',
        OPENAI_API_KEY: '',
        VEYRA_API_KEYS: '',
        VEYRA_RATE_WINDOW_MS: '60000',
        VEYRA_RATE_MAX: '30',
        VEYRA_BODY_LIMIT: '524288',
        [name]: value,
      },
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.status, 1, name + ' should cause a startup error');
    assert.match(result.stderr, new RegExp(name));
    assert.doesNotMatch(result.stdout, /Veyra API listening/);
    assert.doesNotMatch(result.stderr, /invalid-private-placeholder/);
  }
});

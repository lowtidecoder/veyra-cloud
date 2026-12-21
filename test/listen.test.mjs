import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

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

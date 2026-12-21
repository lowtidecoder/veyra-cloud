import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));
const child = spawn(process.execPath, [serverPath], {
  env: {
    ...process.env,
    PORT: '9951',
    OPENAI_API_KEY: 'sk-proj-test',
    OPENAI_BASE_URL: 'http://127.0.0.1:9952/v1',
    VEYRA_API_KEYS: 'k',
    VEYRA_BODY_LIMIT: '2048',
  },
  stdio: 'ignore',
});

test('a request body over the cap is refused with 413', async () => {
  await new Promise((r) => setTimeout(r, 500));
  const res = await fetch('http://localhost:9951/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer k' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(4000) }] }),
  });
  assert.equal(res.status, 413);
  assert.match((await res.json()).error.message, /too large/i);
  child.kill();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));
const child = spawn(process.execPath, [serverPath], {
  env: {
    ...process.env,
    PORT: '9931',
    OPENAI_API_KEY: 'sk-proj-test',
    OPENAI_BASE_URL: 'http://127.0.0.1:9932/v1',
    VEYRA_API_KEYS: 'test-key',
  },
  stdio: 'ignore',
});

// The upstream answers 429 with an exhausted-balance body, the way OpenAI does.
const upstream = createServer((req, res) => {
  res.writeHead(429, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      error: {
        message: 'You have no credits remaining. Add credits to continue using the API.',
        type: 'insufficient_quota',
        code: 'credit_balance_exhausted',
      },
    }),
  );
});

test('an exhausted OpenAI balance is reported as such, not as capacity', async () => {
  await new Promise((r) => upstream.listen(9932, r));
  await new Promise((r) => setTimeout(r, 500));
  const res = await fetch('http://localhost:9931/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-key' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.match(body.error.message, /no credits left/i);
  upstream.close();
  child.kill();
});

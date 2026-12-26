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

// Only fabricated provider responses are used; no real credentials or paid calls.
let upstreamStatus = 429;
let upstreamError = {
  message: "You have no credits remaining. Add credits to continue using the API.",
  type: "insufficient_quota",
  code: "credit_balance_exhausted",
};
const upstream = createServer((req, res) => {
  res.writeHead(upstreamStatus, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      error: upstreamError,
    }),
  );
});

test('provider failures retain safe classifications without exposing upstream details', async (t) => {
  t.after(() => { upstream.close(); child.kill(); });
  await new Promise((r) => upstream.listen(9932, r));
  await new Promise((r) => setTimeout(r, 500));
  async function request() {
    const res = await fetch('http://localhost:9931/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-key' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    return { status: res.status, body: await res.json() };
  }

  assert.deepEqual(await request(), {
    status: 429,
    body: { error: { message: 'The OpenAI key on this server has no credits left.' } },
  });

  upstreamError = { message: 'Too many requests. Provider account: fabricated-account' };
  assert.deepEqual(await request(), {
    status: 429,
    body: { error: { message: 'The model is at capacity. Try again later.' } },
  });

  upstreamStatus = 401;
  upstreamError = { message: 'Incorrect API key provided: sk-proj-test' };
  assert.deepEqual(await request(), {
    status: 502,
    body: { error: { message: 'The model could not respond.' } },
  });
});

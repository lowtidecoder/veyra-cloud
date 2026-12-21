import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));
const child = spawn(process.execPath, [serverPath], {
  env: {
    ...process.env,
    PORT: '9961',
    OPENAI_API_KEY: 'sk',
    OPENAI_BASE_URL: 'http://127.0.0.1:9962/v1',
    VEYRA_API_KEYS: 'k',
  },
  stdio: 'ignore',
});

// The upstream sends one piece, then an error event, then closes.
const upstream = createServer(async (req, res) => {
  for await (const _ of req) {}
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'hel' } }] }) + '\n\n');
  res.write('data: ' + JSON.stringify({ error: { message: 'upstream died' } }) + '\n\n');
  res.end();
});

test('a mid-stream error closes with finish_reason error, not stop', async () => {
  await new Promise((r) => upstream.listen(9962, r));
  await new Promise((r) => setTimeout(r, 500));
  const res = await fetch('http://localhost:9961/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer k' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], stream: true }),
  });
  const text = await res.text();
  assert.match(text, /"content":"hel"/);
  assert.match(text, /"finish_reason":"error"/);
  assert.doesNotMatch(text, /"finish_reason":"stop"/);
  upstream.close();
  child.kill();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Resolve the server next to this test so the suite runs from any working directory.
const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));

const PORT = 9876;
const child = spawn(process.execPath, [serverPath], {
  env: {
    ...process.env,
    PORT: String(PORT),
    OPENAI_API_KEY: 'sk-proj-test',
    OPENAI_BASE_URL: 'http://127.0.0.1:9877/v1',
    VEYRA_API_KEYS: 'test-key',
    VEYRA_RATE_MAX: '5',
    VEYRA_RATE_WINDOW_MS: '60000',
  },
  stdio: 'ignore',
});

const upstream = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const parsed = JSON.parse(body);
  globalThis.lastUpstream = parsed;
  if (parsed.stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] }) + '\n\n');
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Fake ' } }] }) + '\n\n');
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'reply' } }] }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      id: 'chatcmpl-fake',
      object: 'chat.completion',
      created: 1700000000,
      model: parsed.model,
      choices: [{ index: 0, message: { role: 'assistant', content: 'Fake reply' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
});

const post = (body, headers = { Authorization: 'Bearer test-key' }) =>
  fetch(`http://localhost:${PORT}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test('chat, code modes, auth, streaming and rate limiting', async () => {
  await new Promise((r) => upstream.listen(9877, r));
  await new Promise((r) => setTimeout(r, 400));

  const health = await fetch(`http://localhost:${PORT}/health`);
  assert.equal(health.status, 200);
  const h = await health.json();
  assert.equal(h.openai, true);
  assert.equal(h.rate.max, 5);

  assert.equal((await post({ messages: [{ role: 'user', content: 'hi' }] }, {})).status, 401);

  // request 1
  const ok = await post({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).choices[0].message.content, 'Fake reply');
  assert.equal(globalThis.lastUpstream.model, 'gpt-5.4-mini');
  assert.equal(globalThis.lastUpstream.messages[0].role, 'system');
  assert.equal(ok.headers.get('x-ratelimit-limit'), '5');

  // request 2 — code mode reaches the system prompt
  const doc = await post({
    messages: [{ role: 'user', content: 'Document this' }],
    focus: { task: 'Document', language: 'TypeScript' },
  });
  assert.equal(doc.status, 200);
  assert.match(globalThis.lastUpstream.messages[0].content, /documentation/);
  assert.match(globalThis.lastUpstream.messages[0].content, /TypeScript/);

  // request 3 — streaming
  const stream = await post({ messages: [{ role: 'user', content: 'hi' }], stream: true });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const text = await stream.text();
  assert.match(text, /"content":"Fake "/);
  assert.match(text, /"content":"reply"/);
  assert.match(text, /data: \[DONE\]/);

  // request 4 — bad focus task (still within the budget)
  const bad = await post({
    messages: [{ role: 'user', content: 'hi' }],
    focus: { task: 'Nope', language: 'Auto' },
  });
  assert.equal(bad.status, 400);

  // request 5 — another key is not accepted
  const otherKey = await post(
    { messages: [{ role: 'user', content: 'hi' }] },
    { Authorization: 'Bearer other-key' },
  );
  assert.equal(otherKey.status, 401);

  // requests 5 and 6 use up the remaining budget; request 7 is refused.
  for (let i = 0; i < 2; i++) {
    const r = await post({ messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.status, 200);
  }

  const limited = await post({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));

  upstream.close();
  child.kill();
});

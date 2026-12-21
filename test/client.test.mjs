import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createClient, VeyraError } from '../src/index.js';

// A tiny stand-in for the Veyra server: enough to exercise the client's two
// paths (plain reply and streamed reply) without a real OpenAI key.
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const parsed = JSON.parse(body || '{}');
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, model: 'gpt-5.4-mini', openai: true }));
    return;
  }
  if (req.headers.authorization !== 'Bearer test-key') {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Invalid API key.' } }));
    return;
  }
  if (parsed.stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const piece of ['Hel', 'lo ', 'there']) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n');
    }
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hello there' } }],
    }),
  );
});

test('client: chat, stream, health and errors', async () => {
  await new Promise((r) => server.listen(0, r));
  const baseUrl = `http://localhost:${server.address().port}`;
  const client = createClient({ baseUrl, apiKey: 'test-key' });

  assert.equal((await client.health()).ok, true);

  const text = await client.chat({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(text, 'Hello there');

  const pieces = [];
  const streamed = await client.stream(
    { messages: [{ role: 'user', content: 'hi' }], focus: { task: 'Document', language: 'Auto' } },
    (soFar) => pieces.push(soFar),
  );
  assert.equal(streamed, 'Hello there');
  assert.deepEqual(pieces, ['Hel', 'Hello ', 'Hello there']);

  const bad = createClient({ baseUrl, apiKey: 'wrong-key' });
  await assert.rejects(
    () => bad.chat({ messages: [{ role: 'user', content: 'hi' }] }),
    (e) => e instanceof VeyraError && e.status === 401,
  );

  server.close();
});

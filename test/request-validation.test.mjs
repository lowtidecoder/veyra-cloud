import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';

// A local stand-in verifies that malformed input never reaches the provider.
test('invalid chat bodies return 400 and open-mode quota cannot be reset with bearer headers', async () => {
  const forwarded = [];
  const upstream = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    forwarded.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'mock reply' } }] }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');

  process.env.OPENAI_API_KEY = 'fake-test-key';
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${upstream.address().port}/v1`;
  process.env.VEYRA_API_KEYS = '';
  process.env.VEYRA_RATE_MAX = '2';
  process.env.VEYRA_RATE_WINDOW_MS = '3600000';
  process.env.VEYRA_BODY_LIMIT = '524288';
  const { startServer } = await import('../src/server.js');
  const server = startServer(0, '127.0.0.1');
  await once(server, 'listening');

  const post = (body, token) =>
    fetch(`http://127.0.0.1:${server.address().port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2500),
    });
  const valid = { messages: [{ role: 'user', content: 'hello' }] };

  try {
    for (const payload of [
      null, [], 1, '',
      { messages: [null] }, { messages: ['not a message'] },
      { messages: [{ role: 'bad-role', content: 'hello' }] },
      { messages: [{ role: 'user', content: {} }] },
      { ...valid, focus: { task: 'constructor', language: 'Auto' } },
      { ...valid, focus: { task: 'Review', language: 'bad-language' } },
      { ...valid, focus: [] },
      { ...valid, style: 'toString' },
      { ...valid, style: 0 },
      { ...valid, stream: 'false' },
      { ...valid, max_tokens: -1 },
      { ...valid, max_tokens: 1.5 },
      { ...valid, model: {} },
    ]) {
      const response = await post(payload, 'arbitrary');
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.equal(typeof (await response.json()).error.message, 'string');
    }
    assert.equal(forwarded.length, 0);

    const first = await post(valid, 'arbitrary-one');
    assert.equal(first.status, 200);
    await first.text();
    assert.equal(first.headers.get('x-ratelimit-remaining'), '1');
    const second = await post({ ...valid, focus: { task: 'Review', language: 'Auto' }, style: 'Detailed', max_tokens: 20, stream: false }, 'arbitrary-two');
    assert.equal(second.status, 200);
    await second.text();
    assert.equal(second.headers.get('x-ratelimit-remaining'), '0');
    const denied = await post(valid, 'arbitrary-three');
    assert.equal(denied.status, 429);
    await denied.text();
    assert.ok(denied.headers.get('retry-after'));
    assert.equal(forwarded.length, 2);
    assert.match(forwarded[1].messages[0].content, /Review the code/);
    assert.equal(forwarded[1].max_tokens, 20);
  } finally {
    server.closeAllConnections();
    upstream.closeAllConnections();
    await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => upstream.close(r))]);
  }
});

test('authenticated keys still have independent quotas', async () => {
  const upstream = createServer(async (req, res) => {
    for await (const _ of req) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'mock reply' } }] }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');

  process.env.OPENAI_API_KEY = 'fake-test-key';
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${upstream.address().port}/v1`;
  process.env.VEYRA_API_KEYS = 'first-key,second-key';
  process.env.VEYRA_RATE_MAX = '1';
  process.env.VEYRA_RATE_WINDOW_MS = '3600000';
  // A fresh module instance reads the authenticated-mode environment.
  const { startServer } = await import('../src/server.js?authenticated');
  const server = startServer(0, '127.0.0.1');
  await once(server, 'listening');
  const post = async (token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }),
      signal: AbortSignal.timeout(2500),
    });
    await response.text();
    return response.status;
  };
  try {
    assert.equal(await post('wrong-key'), 401);
    assert.equal(await post('first-key'), 200);
    assert.equal(await post('first-key'), 429);
    assert.equal(await post('second-key'), 200);
    assert.equal(await post('second-key'), 429);
  } finally {
    server.closeAllConnections();
    upstream.closeAllConnections();
    await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => upstream.close(r))]);
  }
});

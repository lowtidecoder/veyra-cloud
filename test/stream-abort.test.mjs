import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createClient } from '../src/index.js';

// A stream that ends abruptly (no [DONE], socket closed) should still resolve with
// whatever text arrived rather than throw.
const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'partial ' } }] }) + '\n\n');
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'answer' } }] }) + '\n\n');
  res.end();
});

test('stream resolves on a cut-off stream', async () => {
  await new Promise((r) => server.listen(0, r));
  const client = createClient({ baseUrl: `http://localhost:${server.address().port}` });
  const seen = [];
  const text = await client.stream({ messages: [{ role: 'user', content: 'hi' }] }, (s) => seen.push(s));
  assert.equal(text, 'partial answer');
  assert.deepEqual(seen, ['partial ', 'partial answer']);
  server.close();
});

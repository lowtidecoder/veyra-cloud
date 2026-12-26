# veyra-cloud

An OpenAI-compatible chat API with Veyra's code modes, plus a client you can drop into
a bot. The server holds the OpenAI key, so the bots and apps that talk to it don't
need one of their own.

The public FAQ service (`/v1/lookup`, the Cloudflare Worker and the
`@lowtidecoder/veyra-support` package) is a separate project in
[`lowtidecoder/veyra-api`](https://github.com/lowtidecoder/veyra-api).

## Run the server

```bash
npm install
OPENAI_API_KEY=sk-... npm start
```

| Env | Default | What it does |
| --- | --- | --- |
| `OPENAI_API_KEY` | — | Required. The server's OpenAI key. |
| `OPENAI_MODEL` | `gpt-5.4-mini` | Model used when a request doesn't name one. |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Point at any OpenAI-compatible endpoint. |
| `VEYRA_API_KEYS` | unset | Comma-separated bearer keys. Unset allows unauthenticated requests only on loopback. |
| `VEYRA_RATE_MAX` | `30` | Requests allowed per key per window. |
| `VEYRA_RATE_WINDOW_MS` | `60000` | Window length for the rate limit. |
| `VEYRA_BODY_LIMIT` | `524288` | Largest request body accepted, in bytes (413 above it). |
| `VEYRA_HOST` | `127.0.0.1` | Listening address. A non-loopback bind requires bearer keys. |
| `PORT` | `3000` | Listen port. |

Set these three limit variables to positive decimal integers (omit them to use the defaults). The rate-window maximum is 2,147,483,647 milliseconds, the Node.js timer limit. Invalid, empty, fractional or overflowing settings refuse startup rather than silently disabling protection.

Use a separate provider key and set spending limits before deployment. Keep the server
on loopback behind an authenticated HTTPS reverse proxy unless your host requires a
non-loopback bind. Never expose a plain HTTP port directly to the internet or send
private Discord conversations by default.

## Use it from a bot

```bash
npm i veyra-api discord.js
```

```js
import { createClient } from 'veyra-api';

const veyra = createClient({ baseUrl: 'http://localhost:3000', apiKey: 'my-key' });

const reply = await veyra.chat({
  messages: [{ role: 'user', content: 'Explain this function.' }],
  focus: { task: 'Explain', language: 'TypeScript' }, // optional code mode
});
```

A complete Discord bot (slash commands `/ask`, `/code`, `/reset`, `/model`, per-channel
history, streamed answers) is in [`examples/discord-bot.mjs`](examples/discord-bot.mjs):

```bash
DISCORD_TOKEN=... DISCORD_CLIENT_ID=... VEYRA_API_KEY=... node examples/discord-bot.mjs
```

### Client

`createClient({ baseUrl, apiKey, model, timeoutMs })` returns:

- `chat(input)` → reply text. `input` is `{ messages, focus?, style?, model?, maxTokens? }`.
- `stream(input, onText)` → same input, calls `onText(soFar)` as the reply arrives, resolves with the full text.
- `health()` → `{ ok, model, openai, rate }`.

Errors throw `VeyraError` with `.status` and `.body`. `TASKS` and `STYLES` are exported
so a bot can build its own mode picker. TypeScript declarations ship with the package
(`src/index.d.ts`).

## HTTP endpoints

### `GET /health`

`{ "ok": true, "model": "gpt-5.4-mini", "openai": true, "rate": { "windowMs": 60000, "max": 30 } }`

### `POST /v1/chat/completions`

OpenAI-compatible. Send `messages` plus optional `focus` and `style`:

```json
{
  "messages": [{ "role": "user", "content": "Document this function." }],
  "focus": { "task": "Document", "language": "TypeScript" },
  "style": "Balanced"
}
```

- `focus.task` — `Build`, `Debug`, `Explain`, `Refactor`, `Test`, `Review`, `Optimize`, `Document`
- `focus.language` — `Auto`, `Python`, `JavaScript`, `TypeScript`, `HTML/CSS`, `SQL`, `Java`, `C#`, `C++`, `Go`, `Rust`, `Lua`, `PHP`, `Ruby`, `Swift`, `Kotlin`, `Shell`
- `style` — `Balanced`, `Concise`, `Detailed`, `Creative`

`focus` adds a task prompt to the system message (the same prompts as `app/shared.ts` in
Veyra AI); without it the request is a plain chat. `"stream": true` returns OpenAI-style
server-sent events (`chat.completion.chunk`, then `data: [DONE]`).

Rate limiting is per authenticated API key (per client address when the API is open), fixed-window.
An arbitrary bearer header does not create a separate budget in open mode.
Chat bodies must be JSON objects with non-empty `messages` containing text and a
`system`, `user`, or `assistant` role. The optional `stream` flag must be boolean,
`model` must be a non-empty string, and `max_tokens` must be a positive integer.
Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`; over
the limit gives 429 with `Retry-After`. Malformed requests are rejected before they are charged.
Provider errors return a safe message rather than raw upstream diagnostics, which may contain private data.

## Test

```bash
npm test
```

Runs the server as a child process against a fake upstream (auth, default model, `focus`
reaching the system prompt, streaming, unknown task, rate limit) and the client against a
stand-in server (chat, stream, health, error status).

## Publish

Either from a machine logged in to npm:

```bash
npm login
npm publish
```

or by tagging a commit, which runs `.github/workflows/publish.yml` (tests, pack check,
then `npm publish`):

```bash
git tag v1.1.3 && git push origin v1.1.3
```

The workflow needs an `NPM_TOKEN` repository secret (an npm automation token). It refuses
to publish when the tag does not match `package.json`'s version.

`publishConfig.access` is `public`; the package publishes only `src`, `examples`, this
README and the licence.

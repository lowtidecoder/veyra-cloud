// A small client for the Veyra API, meant to drop into a bot or a script.
// It speaks the same shape the server returns: OpenAI-compatible chat
// completions, plus Veyra's code modes.

export class VeyraError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'VeyraError';
    this.status = status;
    this.body = body;
  }
}

/**
 * @param {object} options
 * @param {string} [options.baseUrl]  e.g. "https://api.veyra.example" or "http://localhost:3000"
 * @param {string} [options.apiKey]   one of the server's VEYRA_API_KEYS
 * @param {string} [options.model]    model to ask for (defaults to the server's)
 * @param {number} [options.timeoutMs]
 */
export function createClient(options = {}) {
  const baseUrl = (options.baseUrl || 'http://localhost:3000').replace(/\/$/, '');
  const apiKey = options.apiKey || '';
  const model = options.model || '';
  const timeoutMs = options.timeoutMs || 60000;

  function headers() {
    const h = { 'Content-Type': 'application/json' };
    if (apiKey) h.Authorization = 'Bearer ' + apiKey;
    return h;
  }

  async function request(path, init) {
    let res;
    try {
      res = await fetch(baseUrl + path, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new VeyraError('Could not reach the Veyra API.', 0, null);
    }
    if (!res.ok) {
      let body = null;
      try {
        body = await res.json();
      } catch {}
      throw new VeyraError(body?.error?.message || `Veyra API returned ${res.status}.`, res.status, body);
    }
    return res;
  }

  /**
   * One chat turn. Returns the reply text.
   * @param {object} input
   * @param {{role: string, content: string}[]} input.messages
   * @param {{task?: string, language?: string}} [input.focus]
   * @param {string} [input.style]
   * @param {string} [input.model]
   * @param {number} [input.maxTokens]
   */
  async function chat(input) {
    const body = {
      messages: input.messages,
      ...(input.focus ? { focus: input.focus } : {}),
      ...(input.style ? { style: input.style } : {}),
      ...(input.model || model ? { model: input.model || model } : {}),
      ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
    };
    const res = await request('/v1/chat/completions', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  /**
   * Same as chat(), but calls onText with the reply so far as it arrives.
   * Resolves with the full text.
   */
  async function stream(input, onText) {
    const body = {
      messages: input.messages,
      stream: true,
      ...(input.focus ? { focus: input.focus } : {}),
      ...(input.style ? { style: input.style } : {}),
      ...(input.model || model ? { model: input.model || model } : {}),
      ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
    };
    const res = await request('/v1/chat/completions', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let reply = '';
    while (true) {
      const chunk = await reader.read();
      buffer += chunk.value || '';
      const lines = buffer.split('\n');
      buffer = chunk.done ? '' : lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const value = line.slice(5).trim();
        if (!value || value === '[DONE]') continue;
        let event;
        try {
          event = JSON.parse(value);
        } catch {
          continue;
        }
        const piece = event.choices?.[0]?.delta?.content;
        if (piece) {
          reply += piece;
          if (onText) onText(reply);
        }
      }
      if (chunk.done) break;
    }
    return reply;
  }

  /** Server status: model, whether an OpenAI key is configured, rate limit. */
  async function health() {
    const res = await request('/health', { method: 'GET' });
    return res.json();
  }

  return { chat, stream, health };
}

export const TASKS = ['Build', 'Debug', 'Explain', 'Refactor', 'Test', 'Review', 'Optimize', 'Document'];
export const STYLES = ['Balanced', 'Concise', 'Detailed', 'Creative'];

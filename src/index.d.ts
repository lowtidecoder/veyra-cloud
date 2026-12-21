// Type declarations for veyra-api.
// Chat completions against a Veyra API server, with Veyra's code modes.

export type Role = 'system' | 'user' | 'assistant';

export interface Message {
  role: Role;
  content: string;
}

export interface Focus {
  task: string;
  language: string;
}

export interface ChatInput {
  messages: Message[];
  focus?: Focus;
  style?: string;
  model?: string;
  maxTokens?: number;
}

export interface ClientOptions {
  /** Base URL of the Veyra API, e.g. "https://api.veyra.example". Defaults to http://localhost:3000. */
  baseUrl?: string;
  /** One of the server's VEYRA_API_KEYS, if it has any. */
  apiKey?: string;
  /** Model to ask for; the server's default when omitted. */
  model?: string;
  /** Request timeout in milliseconds. Defaults to 60000. */
  timeoutMs?: number;
}

export interface Health {
  ok: boolean;
  model: string;
  openai: boolean;
  rate: { windowMs: number; max: number };
}

export declare class VeyraError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown);
}

export interface VeyraClient {
  chat(input: ChatInput): Promise<string>;
  stream(input: ChatInput, onText?: (soFar: string) => void): Promise<string>;
  health(): Promise<Health>;
}

export declare function createClient(options?: ClientOptions): VeyraClient;

export declare const TASKS: string[];
export declare const STYLES: string[];

/** Start a Veyra API server. Returns the node:http server. */
export declare function startServer(port?: number, host?: string): import('node:http').Server;

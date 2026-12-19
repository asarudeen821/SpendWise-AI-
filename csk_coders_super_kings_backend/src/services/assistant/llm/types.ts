/** A tool call the model asked for. */
export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
  /** Provider-specific part to echo back unchanged (e.g. Gemini's thought signature). */
  raw?: unknown;
}

export type ChatTurn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string }
  | { role: 'assistant'; toolCalls: ToolCall[] }
  | { role: 'tool'; results: { id: string; name: string; content: unknown }[] };

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface StreamRequest {
  system: string;
  turns: ChatTurn[];
  /** Empty: the model must answer in text. */
  tools: ToolDeclaration[];
  signal: AbortSignal;
  /** Called for each piece of answer text as it arrives. */
  onText: (delta: string) => void;
  /** Called whenever bytes arrive, so the idle timer can be reset. */
  onActivity: () => void;
}

export interface LlmProvider {
  readonly name: 'gemini' | 'groq';
  configured(): boolean;
  /** One model round. Resolves with any tool calls once the stream ends. */
  stream(req: StreamRequest): Promise<{ toolCalls: ToolCall[] }>;
}

/** A provider failed (bad status, bad stream, timeout). */
export class LlmError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly status?: number,
    /** On a 429: how long the provider asked us to wait, when it said. */
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

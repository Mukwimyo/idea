export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  stop?: string[];
}

export interface ChatRequest extends ChatOptions {
  messages: ChatMessage[];
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type FinishReason = 'stop' | 'length' | 'other';

export interface ChatResponse {
  content: string;
  model: string;
  finishReason: FinishReason;
  options: ChatOptions & { model: string };
  usage?: { promptTokens: number; completionTokens: number };
  latencyMs: number;
}

export interface LLMProvider {
  readonly name: string;
  chat(request: ChatRequest): Promise<ChatResponse>;
  listModels(): Promise<string[]>;
}

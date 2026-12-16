export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** 추론(생각) 모델의 생각 분량. 요청 본문에는 reasoning_effort로 보낸다. 'none'은 생각을 끈다 */
export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export const reasoningEfforts: readonly ReasoningEffort[] = ['none', 'low', 'medium', 'high'];

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  stop?: string[];
  topP?: number; // 0 초과 1 이하. 없으면 보내지 않는다(서버 기본값)
  frequencyPenalty?: number; // -2~2. 나온 횟수만큼 같은 토큰을 덜 쓰게 한다
  presencePenalty?: number; // -2~2. 한 번이라도 나온 토큰을 덜 쓰게 한다
  reasoningEffort?: ReasoningEffort; // 없으면 설정값, 설정에도 없으면 보내지 않는다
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

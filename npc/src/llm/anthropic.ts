import { LLMError } from './errors.js';
import { requestJson } from './transport.js';
import type { ChatRequest, ChatResponse, LLMProvider, ReasoningEffort } from './types.js';

export interface AnthropicConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
  effort?: ReasoningEffort;
  baseUrl?: string;
}

const API_VERSION = '2026-10-21';

/** thinking: disabled를 받는 모델. Sonnet 5.5 이상과 Opus 5.5 이상은 400 오류를 낸다. */
const canDisableThinking = (model: string) => model.startsWith('claude-haiku-');

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Claude Messages API 공급자 (D-026 4). SDK 없이 fetch로 부른다.
 * Claude 5.5 모델은 temperature·top_p·top_k를 보내면 400 오류이므로 샘플링 값은 보내지 않고,
 * 생각 분량은 output_config.effort로 조절한다. 'none'은 'low'로 보내고, 끌 수 있는 모델이면 생각도 끈다.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic';
  readonly #config: AnthropicConfig;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;

  constructor(config: AnthropicConfig, deps?: { fetch?: typeof fetch; now?: () => number }) {
    this.#config = config;
    this.#fetch = deps?.fetch ?? fetch;
    this.#now = deps?.now ?? (() => performance.now());
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const system = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const messages = request.messages
      .filter((message) => message.role !== 'system')
      .map(({ role, content }) => ({ role, content }));
    if (messages.length === 0 || messages[0]!.role !== 'user') {
      throw new LLMError('invalid_request', '사용자 메시지로 시작하는 대화가 필요합니다.');
    }
    const model = request.model ?? this.#config.model;
    const maxTokens = request.maxTokens ?? this.#config.maxTokens;
    const requested = request.reasoningEffort ?? this.#config.effort;
    const effort = requested === 'none' ? 'low' : requested;
    const thinkingOff = requested === 'none' && canDisableThinking(model);
    const stop = request.stop?.slice();
    const startedAt = this.#now();

    const result = await requestJson(
      {
        baseUrl: this.#config.baseUrl ?? 'https://api.anthropic.com/v1',
        timeoutMs: this.#config.timeoutMs,
      },
      this.#fetch,
      '/messages',
      {
        method: 'POST',
        headers: { 'x-api-key': this.#config.apiKey, 'anthropic-version': API_VERSION },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          ...(system ? { system } : {}),
          messages,
          ...(effort ? { output_config: { effort } } : {}),
          ...(thinkingOff ? { thinking: { type: 'disabled' } } : {}),
          ...(stop ? { stop_sequences: stop } : {}),
        }),
      },
      request.timeoutMs ?? this.#config.timeoutMs,
      request.signal,
    );

    if (!isObject(result) || !Array.isArray(result.content)) {
      throw new LLMError('invalid_response', 'Claude 응답에 내용이 없습니다.');
    }
    // 생각 블록(thinking)은 버리고 글 블록만 잇는다.
    const content = result.content
      .filter((block): block is { type: 'text'; text: string } => {
        return isObject(block) && block.type === 'text' && typeof block.text === 'string';
      })
      .map((block) => block.text)
      .join('');
    const stopReason = result.stop_reason;
    const usage = result.usage;
    return {
      content,
      model: typeof result.model === 'string' ? result.model : model,
      finishReason:
        stopReason === 'end_turn' || stopReason === 'stop_sequence'
          ? 'stop'
          : stopReason === 'max_tokens'
            ? 'length'
            : 'other',
      options: {
        model,
        maxTokens,
        ...(effort ? { reasoningEffort: thinkingOff ? 'none' : effort } : {}),
        ...(stop ? { stop } : {}),
      },
      ...(isObject(usage) &&
      typeof usage.input_tokens === 'number' &&
      typeof usage.output_tokens === 'number'
        ? { usage: { promptTokens: usage.input_tokens, completionTokens: usage.output_tokens } }
        : {}),
      latencyMs: this.#now() - startedAt,
    };
  }

  async listModels(): Promise<string[]> {
    return [this.#config.model];
  }
}

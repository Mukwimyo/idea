import type { LLMConfig } from './config.js';
import { LLMError } from './errors.js';
import type { ChatRequest, ChatResponse, LLMProvider } from './types.js';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class OpenAICompatibleProvider implements LLMProvider {
  readonly name = 'openai-compatible';
  readonly #config: LLMConfig;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;

  constructor(config: LLMConfig, deps?: { fetch?: typeof fetch; now?: () => number }) {
    this.#config = config;
    this.#fetch = deps?.fetch ?? fetch;
    this.#now = deps?.now ?? (() => performance.now());
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (request.messages.length === 0) {
      throw new LLMError('invalid_request', '대화 메시지를 하나 이상 입력해야 합니다.');
    }

    const { temperature, maxTokens } = request;
    const reasoningEffort = request.reasoningEffort ?? this.#config.reasoningEffort;
    const stop = request.stop?.slice();
    const model = request.model ?? this.#config.model;
    const startedAt = this.#now();
    const result = await this.#requestJson(
      '/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model,
          messages: request.messages.map(({ role, content }) => ({ role, content })),
          stream: false,
          ...(temperature !== undefined ? { temperature } : {}),
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          ...(stop !== undefined ? { stop } : {}),
          ...(reasoningEffort !== undefined ? { reasoning_effort: reasoningEffort } : {}),
        }),
      },
      request.timeoutMs ?? this.#config.timeoutMs,
      request.signal,
    );

    const choice: unknown = isObject(result) && Array.isArray(result.choices) && result.choices[0];
    const message = isObject(choice) ? choice.message : undefined;
    if (!isObject(choice) || !isObject(message) || typeof message.content !== 'string') {
      throw new LLMError('invalid_response', 'LLM 응답에 문자열 메시지가 없습니다.');
    }

    const responseModel = isObject(result) ? result.model : undefined;
    if (responseModel !== undefined && typeof responseModel !== 'string') {
      throw new LLMError('invalid_response', 'LLM 응답의 모델 이름이 문자열이 아닙니다.');
    }

    const finishReason = choice.finish_reason;
    const usage = isObject(result) ? result.usage : undefined;
    return {
      content: message.content,
      model: responseModel ?? model,
      finishReason: finishReason === 'stop' || finishReason === 'length' ? finishReason : 'other',
      options: {
        model,
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        ...(stop !== undefined ? { stop } : {}),
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
      },
      ...(isObject(usage) &&
      typeof usage.prompt_tokens === 'number' &&
      typeof usage.completion_tokens === 'number'
        ? {
            usage: { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens },
          }
        : {}),
      latencyMs: this.#now() - startedAt,
    };
  }

  async listModels(): Promise<string[]> {
    const result = await this.#requestJson('/models', { method: 'GET' }, this.#config.timeoutMs);
    if (!isObject(result) || !Array.isArray(result.data)) {
      throw new LLMError('invalid_response', 'LLM 응답에 모델 목록이 없습니다.');
    }

    return result.data.map((entry: unknown) => {
      if (!isObject(entry) || typeof entry.id !== 'string') {
        throw new LLMError('invalid_response', 'LLM 모델 목록에 문자열 ID가 없는 항목이 있습니다.');
      }
      return entry.id;
    });
  }

  async #requestJson(
    path: string,
    init: RequestInit,
    timeoutMs: number,
    externalSignal?: AbortSignal,
  ): Promise<unknown> {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutSignal])
      : timeoutSignal;
    const { baseUrl, apiKey } = this.#config;
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);

    let response: Response;
    let body: string;
    try {
      signal.throwIfAborted();
      response = await this.#fetch(`${baseUrl}${path}`, { ...init, headers, signal });
      body = await response.text();
      signal.throwIfAborted();
    } catch (cause) {
      if (signal.aborted) {
        if (timeoutSignal.aborted && signal.reason === timeoutSignal.reason) {
          throw new LLMError('timeout', 'LLM 요청 제한 시간을 초과했습니다.', { cause });
        }
        throw new LLMError('aborted', 'LLM 요청이 취소되었습니다.', { cause });
      }
      throw new LLMError('network', 'LLM 서버와 통신하지 못했습니다.', { cause });
    }

    if (!response.ok) {
      const excerpt = (apiKey ? body.replaceAll(apiKey, '[가림]') : body).slice(0, 500);
      throw new LLMError(
        'http',
        `LLM 서버가 HTTP ${response.status} 오류를 반환했습니다. ${excerpt}`,
        {
          status: response.status,
        },
      );
    }

    try {
      return JSON.parse(body);
    } catch (cause) {
      throw new LLMError('invalid_response', 'LLM 응답이 유효한 JSON이 아닙니다.', { cause });
    }
  }
}

import type { LLMConnectionConfig } from './config.js';
import { LLMError } from './errors.js';

export async function requestJson(
  config: LLMConnectionConfig,
  fetchImpl: typeof fetch,

  path: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;
  const { baseUrl, apiKey } = config;
  // 공급자별 머리글(예: Claude API의 x-api-key)을 유지한다.
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);

  let response: Response;
  let body: string;
  try {
    signal.throwIfAborted();
    response = await fetchImpl(`${baseUrl}${path}`, { ...init, headers, signal });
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

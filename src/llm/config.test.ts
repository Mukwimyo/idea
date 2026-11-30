import { describe, expect, it } from 'vitest';
import { loadLLMConfig } from './index.js';

describe('loadLLMConfig', () => {
  it('모델 이름과 함께 기본값을 반환한다', () => {
    expect(loadLLMConfig({ LLM_MODEL: 'local-model' })).toStrictEqual({
      baseUrl: 'http://localhost:11434/v1',
      model: 'local-model',
      timeoutMs: 120000,
    });
  });

  it('설정값을 읽고 URL 끝의 슬래시를 제거한다', () => {
    expect(
      loadLLMConfig({
        LLM_BASE_URL: 'https://example.com/v1///',
        LLM_API_KEY: 'test-key',
        LLM_MODEL: 'cloud-model',
        LLM_TIMEOUT_MS: '5000',
      }),
    ).toStrictEqual({
      baseUrl: 'https://example.com/v1',
      apiKey: 'test-key',
      model: 'cloud-model',
      timeoutMs: 5000,
    });
  });

  it('생각 분량 설정을 읽고, 비어 있으면 생략한다', () => {
    expect(loadLLMConfig({ LLM_MODEL: 'm', LLM_REASONING_EFFORT: 'none' }).reasoningEffort).toBe(
      'none',
    );
    expect(loadLLMConfig({ LLM_MODEL: 'm', LLM_REASONING_EFFORT: '' })).not.toHaveProperty(
      'reasoningEffort',
    );
  });

  it('잘못된 생각 분량이면 오류를 던진다', () => {
    expect(() => loadLLMConfig({ LLM_MODEL: 'm', LLM_REASONING_EFFORT: 'off' })).toThrow(
      'LLM_REASONING_EFFORT',
    );
  });

  it('빈 API 키를 생략한다', () => {
    expect(loadLLMConfig({ LLM_MODEL: 'local-model', LLM_API_KEY: '' })).not.toHaveProperty(
      'apiKey',
    );
  });

  it.each([undefined, ''])('모델 이름이 없으면 오류를 던진다 (%s)', (model) => {
    expect(() => loadLLMConfig({ LLM_MODEL: model })).toThrow(/LLM_MODEL/);
  });

  it.each(['', 'not-a-url', 'ftp://example.com/v1'])('잘못된 URL을 거부한다 (%s)', (baseUrl) => {
    expect(() => loadLLMConfig({ LLM_MODEL: 'local-model', LLM_BASE_URL: baseUrl })).toThrow(
      /LLM_BASE_URL/,
    );
  });

  it.each(['', '0', '-1', '1.5', 'Infinity', 'invalid'])(
    '잘못된 제한 시간을 거부한다 (%s)',
    (value) => {
      expect(() => loadLLMConfig({ LLM_MODEL: 'local-model', LLM_TIMEOUT_MS: value })).toThrow(
        /LLM_TIMEOUT_MS/,
      );
    },
  );
});

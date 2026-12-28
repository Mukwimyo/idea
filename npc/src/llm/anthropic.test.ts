import { describe, expect, it, vi } from 'vitest';
import { AnthropicProvider } from './anthropic.js';

const config = { apiKey: 'sk-test', model: 'claude-haiku-5-5', timeoutMs: 1000, maxTokens: 4000 };

function reply(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe('AnthropicProvider', () => {
  it('system을 위로 올리고 효과 키·머리글을 붙이며 샘플링 값은 보내지 않는다', async () => {
    const fetch = reply({
      model: 'claude-haiku-5-5',
      content: [
        { type: 'thinking', thinking: '...' },
        { type: 'text', text: '{"lines":' },
        { type: 'text', text: '["왔어요?"]}' },
      ],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    const provider = new AnthropicProvider({ ...config, effort: 'low' }, { fetch, now: () => 0 });
    const response = await provider.chat({
      messages: [
        { role: 'system', content: '규칙' },
        { role: 'user', content: '차례' },
      ],
      temperature: 0.7,
      topP: 0.9,
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = new Headers(init.headers);
    expect(headers.get('x-api-key')).toBe('sk-test');
    expect(headers.get('anthropic-version')).toBe('2026-10-21');
    expect(headers.get('authorization')).toBeNull();
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 4000,
      system: '규칙',
      messages: [{ role: 'user', content: '차례' }],
      output_config: { effort: 'low' },
    });
    expect(response).toMatchObject({
      content: '{"lines":["왔어요?"]}',
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 5 },
      options: { model: 'claude-haiku-5-5', maxTokens: 4000, reasoningEffort: 'low' },
    });
  });

  it("'none'이면 Haiku는 생각을 끈다", async () => {
    const fetch = reply({ content: [{ type: 'text', text: 'x' }], stop_reason: 'end_turn' });
    const provider = new AnthropicProvider({ ...config, effort: 'none' }, { fetch });
    const response = await provider.chat({ messages: [{ role: 'user', content: 'a' }] });
    const body = JSON.parse(
      String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body).toMatchObject({
      thinking: { type: 'disabled' },
      output_config: { effort: 'low' },
    });
    expect(response.options.reasoningEffort).toBe('none');
  });

  it("생각을 못 끄는 모델은 'none'을 low로 보내고 max_tokens 종료를 length로 읽는다", async () => {
    const fetch = reply({ content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens' });
    const provider = new AnthropicProvider(config, { fetch });
    const response = await provider.chat({
      messages: [{ role: 'user', content: 'a' }],
      reasoningEffort: 'none',
      model: 'claude-sonnet-5-5',
    });
    const body = JSON.parse(
      String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body.thinking).toBeUndefined();
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(response.finishReason).toBe('length');
  });

  it('HTTP 오류와 잘못된 요청을 LLMError로 알린다', async () => {
    const provider = new AnthropicProvider(config, {
      fetch: reply({ error: { message: 'overloaded' } }, 529),
    });
    await expect(
      provider.chat({ messages: [{ role: 'user', content: 'a' }] }),
    ).rejects.toMatchObject({ kind: 'http', status: 529, retryable: true });
    await expect(
      provider.chat({ messages: [{ role: 'assistant', content: 'a' }] }),
    ).rejects.toMatchObject({ kind: 'invalid_request' });
  });
});

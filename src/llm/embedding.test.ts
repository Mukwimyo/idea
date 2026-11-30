import { describe, expect, it, vi } from 'vitest';
import { loadLLMConfig } from './config.js';
import { OpenAICompatibleProvider } from './openai-compatible.js';

function setup() {
  const fetchImpl = vi.fn<typeof fetch>();
  const chat = new OpenAICompatibleProvider(
    loadLLMConfig({
      LLM_MODEL: 'chat',
      LLM_BASE_URL: 'https://example.invalid/v1/',
      LLM_API_KEY: 'fake-test-key',
    }),
    { fetch: fetchImpl },
  );
  return { fetchImpl, provider: chat.createEmbeddingProvider('embedding-model') };
}

describe('OpenAI 호환 임베딩', () => {
  it('대화와 연결 설정을 공유하고 입력 순서대로 반환한다', async () => {
    const { fetchImpl, provider } = setup();
    fetchImpl.mockResolvedValue(
      Response.json({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      }),
    );
    expect(await provider.embed(['지도', '약속'])).toEqual([
      [1, 0],
      [0, 1],
    ]);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('https://example.invalid/v1/embeddings');
    expect(init).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ model: 'embedding-model', input: ['지도', '약속'] }),
    });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fake-test-key');
  });

  it('빈 입력은 요청하지 않고 잘못된 응답에는 D-012 오류를 낸다', async () => {
    const { fetchImpl, provider } = setup();
    expect(await provider.embed([])).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    fetchImpl.mockResolvedValueOnce(Response.json({ data: [{ index: 0, embedding: ['x'] }] }));
    await expect(provider.embed(['지도'])).rejects.toMatchObject({ kind: 'invalid_response' });
    fetchImpl.mockResolvedValueOnce(new Response('fake-test-key', { status: 429 }));
    await expect(provider.embed(['지도'])).rejects.toMatchObject({
      kind: 'http',
      status: 429,
      retryable: true,
      message: expect.stringContaining('[가림]'),
    });
  });
});

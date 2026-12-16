import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LLMError, OpenAICompatibleProvider } from './index.js';
import type { ChatRequest, LLMConfig } from './index.js';

const config: LLMConfig = {
  baseUrl: 'http://localhost:11434/v1',
  model: 'default-model',
  timeoutMs: 120000,
};
const request: ChatRequest = { messages: [{ role: 'user', content: '안녕하세요' }] };
const fetchMock = vi.fn<typeof fetch>();

function waitForAbort(_input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

beforeEach(() => {
  fetchMock.mockReset();
});

describe('OpenAICompatibleProvider.chat', () => {
  it('요청 옵션과 인증 헤더를 보내고 응답을 해석한다', async () => {
    const message = { role: 'user' as const, content: '안녕하세요', name: 'NPC' };
    const now = vi.fn<() => number>().mockReturnValueOnce(50).mockReturnValueOnce(72);
    const provider = new OpenAICompatibleProvider(
      { ...config, apiKey: 'test-key' },
      { fetch: fetchMock, now },
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({
        model: 'served-model',
        choices: [
          { message: { content: '반갑습니다' }, finish_reason: 'length' },
          { message: { content: '두 번째 선택지' }, finish_reason: 'stop' },
        ],
        usage: { prompt_tokens: 12, completion_tokens: 0, total_tokens: 12 },
      }),
    );

    const result = await provider.chat({
      messages: [message],
      model: 'requested-model',
      temperature: 0,
      maxTokens: 30,
      stop: ['끝'],
      topP: 0.9,
      frequencyPenalty: 0.4,
      presencePenalty: -0.5,
    });

    expect(provider.name).toBe('openai-compatible');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'http://localhost:11434/v1/chat/completions',
      expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) }),
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-key');
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      model: 'requested-model',
      messages: request.messages,
      stream: false,
      temperature: 0,
      max_tokens: 30,
      top_p: 0.9,
      frequency_penalty: 0.4,
      presence_penalty: -0.5,
      stop: ['끝'],
    });
    expect(result).toStrictEqual({
      content: '반갑습니다',
      model: 'served-model',
      finishReason: 'length',
      options: {
        model: 'requested-model',
        temperature: 0,
        maxTokens: 30,
        topP: 0.9,
        frequencyPenalty: 0.4,
        presencePenalty: -0.5,
        stop: ['끝'],
      },
      usage: { promptTokens: 12, completionTokens: 0 },
      latencyMs: 22,
    });
  });

  it('지정하지 않은 옵션과 헤더를 생략하고 요청 모델을 사용한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock, now: () => 0 });
    fetchMock.mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] }),
    );

    const result = await provider.chat(request);

    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      model: config.model,
      messages: request.messages,
      stream: false,
    });
    expect(result).toStrictEqual({
      content: '',
      model: config.model,
      finishReason: 'stop',
      options: { model: config.model },
      latencyMs: 0,
    });
  });

  it('설정의 생각 분량을 보내고, 요청 값이 있으면 그것을 쓴다', async () => {
    const provider = new OpenAICompatibleProvider(
      { ...config, reasoningEffort: 'none' },
      { fetch: fetchMock, now: () => 0 },
    );
    const reply = () =>
      Response.json({ choices: [{ message: { content: '네' }, finish_reason: 'stop' }] });
    fetchMock.mockResolvedValueOnce(reply()).mockResolvedValueOnce(reply());

    const first = await provider.chat(request);
    const second = await provider.chat({ ...request, reasoningEffort: 'high' });

    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies[0].reasoning_effort).toBe('none');
    expect(bodies[1].reasoning_effort).toBe('high');
    expect(first.options.reasoningEffort).toBe('none');
    expect(second.options.reasoningEffort).toBe('high');
  });

  it.each([undefined, 'tool_calls'])('기타 종료 사유로 매핑한다 (%s)', async (finishReason) => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: '완료' }, finish_reason: finishReason }],
        usage: { prompt_tokens: 2, completion_tokens: '3' },
      }),
    );

    const result = await provider.chat({ ...request, model: 'override-model' });
    expect(result.model).toBe('override-model');
    expect(result.finishReason).toBe('other');
    expect(result).not.toHaveProperty('usage');
  });

  it('메시지가 비어 있으면 호출 전에 오류를 던진다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    await expect(provider.chat({ messages: [] })).rejects.toMatchObject({
      kind: 'invalid_request',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('네트워크 오류의 원인을 보존한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    const cause = new TypeError('fetch failed');
    fetchMock.mockRejectedValueOnce(cause);

    const result = provider.chat(request);
    await expect(result).rejects.toBeInstanceOf(LLMError);
    await expect(result).rejects.toMatchObject({ kind: 'network', retryable: true, cause });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, false],
    [408, true],
    [429, true],
    [500, true],
  ])('HTTP %i의 상태와 재시도 가능 여부를 담는다', async (status, retryable) => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    const excerpt = '응'.repeat(500);
    fetchMock.mockResolvedValueOnce(new Response(`${excerpt}초과`, { status }));

    const result = provider.chat(request);
    await expect(result).rejects.toMatchObject({ kind: 'http', status, retryable });
    await expect(result).rejects.toThrow(new RegExp(`${excerpt}$`));
  });

  it('HTTP 응답에 반사된 API 키를 가린다', async () => {
    const provider = new OpenAICompatibleProvider(
      { ...config, apiKey: 'test-key' },
      { fetch: fetchMock },
    );
    fetchMock.mockResolvedValueOnce(new Response('Bearer test-key', { status: 400 }));

    const result = provider.chat(request);
    await expect(result).rejects.toThrow('Bearer [가림]');
    await expect(result).rejects.not.toHaveProperty('cause');
  });

  it.each(['invalid json', '{"choices":[]}', '{"choices":[{"message":{"content":null}}]}'])(
    '잘못된 응답을 거부한다 (%s)',
    async (body) => {
      const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
      fetchMock.mockResolvedValueOnce(new Response(body));

      await expect(provider.chat(request)).rejects.toMatchObject({
        kind: 'invalid_response',
        retryable: false,
      });
    },
  );

  it('요청별 제한 시간이 먼저 만료되면 타임아웃으로 분류한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    const caller = new AbortController();
    fetchMock.mockImplementationOnce(waitForAbort);

    await expect(
      provider.chat({ ...request, timeoutMs: 5, signal: caller.signal }),
    ).rejects.toMatchObject({
      kind: 'timeout',
      retryable: true,
    });
  });

  it('호출자의 취소 사유 이름이 TimeoutError여도 외부 취소로 분류한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    const caller = new AbortController();
    const cause = new DOMException('호출자가 취소했습니다.', 'TimeoutError');
    fetchMock.mockImplementationOnce(waitForAbort);

    const result = provider.chat({ ...request, signal: caller.signal });
    caller.abort(cause);

    await expect(result).rejects.toMatchObject({ kind: 'aborted', retryable: false, cause });
  });

  it('이미 취소된 요청은 서버로 보내지 않는다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    await expect(provider.chat({ ...request, signal: AbortSignal.abort() })).rejects.toMatchObject({
      kind: 'aborted',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('OpenAICompatibleProvider.listModels', () => {
  it('GET으로 모델 ID 목록을 요청한다', async () => {
    const provider = new OpenAICompatibleProvider(
      { ...config, apiKey: 'test-key' },
      { fetch: fetchMock },
    );
    fetchMock.mockResolvedValueOnce(Response.json({ data: [{ id: 'first' }, { id: 'second' }] }));

    await expect(provider.listModels()).resolves.toEqual(['first', 'second']);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'http://localhost:11434/v1/models',
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }),
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).not.toHaveProperty('body');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-key');
  });

  it('잘못된 모델 ID를 거부한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(Response.json({ data: [{ id: 123 }] }));

    await expect(provider.listModels()).rejects.toMatchObject({
      kind: 'invalid_response',
      retryable: false,
    });
  });

  it('HTTP 오류를 대화 요청과 동일하게 처리한다', async () => {
    const provider = new OpenAICompatibleProvider(config, { fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(new Response('서비스 중단', { status: 503 }));

    await expect(provider.listModels()).rejects.toMatchObject({
      kind: 'http',
      status: 503,
      retryable: true,
    });
  });

  it('설정의 제한 시간을 적용한다', async () => {
    const provider = new OpenAICompatibleProvider(
      { ...config, timeoutMs: 5 },
      { fetch: fetchMock },
    );
    fetchMock.mockImplementationOnce(waitForAbort);

    await expect(provider.listModels()).rejects.toMatchObject({ kind: 'timeout', retryable: true });
  });
});

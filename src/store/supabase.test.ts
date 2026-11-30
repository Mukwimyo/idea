import { describe, expect, it, vi } from 'vitest';
import { SupabaseStore } from './supabase.js';
import type { SupabaseStoreClient } from './supabase.js';
import type { GeneratedTurn } from './types.js';

const id = '9007199254740993';
const input: GeneratedTurn = {
  message: { room_id: 'room', participant_id: 'speaker', content: '어서 오세요.' },
  snapshot: { content: '인물 설정', sha256: 'a'.repeat(64) },
  generation: {
    persona_version_id: 'version',
    history_message_ids: [2n, BigInt(id)],
    prompt_format: 'v1',
    provider: 'test',
    model: 'test-model',
    options: { model: 'test-model' },
    finish_reason: 'stop',
    usage: null,
    latency_ms: 10,
    raw_content: null,
  },
  expectedLastMessageId: BigInt(id),
  rating: { verdict: 'good' },
};

function fakeStore() {
  const rpc = vi.fn();
  const from = vi.fn();
  const key = 'test-secret';
  const store = new SupabaseStore('https://example.invalid', key, {
    rpc,
    from,
  } as SupabaseStoreClient);
  return { store, rpc, from, key };
}

describe('Supabase 저장소', () => {
  it('원자적 저장 요청과 응답에서 큰 발화 번호와 선택적 평가를 변환한다', async () => {
    const { store, rpc } = fakeStore();
    rpc.mockResolvedValue({
      error: null,
      data: {
        message: { ...input.message, id },
        snapshot: input.snapshot,
        generation: { ...input.generation, message_id: id, history_message_ids: [2, id] },
        rating: { verdict: 'good', message_id: id },
      },
    });
    const result = await store.saveGeneratedTurn(input);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_generated_turn', {
      p_message: input.message,
      p_snapshot: input.snapshot,
      p_generation: { ...input.generation, history_message_ids: ['2', id] },
      p_expected_last_message_id: id,
      p_rating: input.rating,
    });
    expect(result.message.id).toBe(BigInt(id));
    expect(result.generation.message_id).toBe(BigInt(id));
    expect(result.generation.history_message_ids).toEqual([2n, BigInt(id)]);
    expect(result.rating?.message_id).toBe(BigInt(id));
  });

  it('생성 로그를 조회할 때 bigint 배열 리터럴을 변환한다', async () => {
    const { store, from } = fakeStore();
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { message_id: id, history_message_ids: `{2,${id}}` },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });
    expect(await store.getGeneration(BigInt(id))).toMatchObject({
      message_id: BigInt(id),
      history_message_ids: [2n, BigInt(id)],
    });
    expect(from).toHaveBeenCalledWith('generations');
    expect(select).toHaveBeenCalledWith(expect.stringContaining('history_message_ids::text'));
    expect(eq).toHaveBeenCalledWith('message_id', id);
  });

  it('페이지당 반환 한도가 작아도 방 발화를 순서대로 읽는다', async () => {
    const { store, from } = fakeStore();
    const range = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ id: 2 }], count: 2, error: null })
      .mockResolvedValueOnce({ data: [{ id }], count: 2, error: null });
    const order = vi.fn().mockReturnValue({ range });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });
    expect((await store.listMessages('room')).map((message) => message.id)).toEqual([
      2n,
      BigInt(id),
    ]);
    expect(select).toHaveBeenCalledWith(expect.stringContaining('id::text'), { count: 'exact' });
    expect(order).toHaveBeenCalledWith('id');
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1, 1000],
    ]);
  });

  it('이미 반올림된 위험한 JSON 숫자를 거부한다', async () => {
    const { store, rpc } = fakeStore();
    rpc.mockResolvedValue({ data: { id: Number(id) }, error: null });
    await expect(store.addMessage(input.message)).rejects.toThrow('정밀도 손실 없이');
  });

  it('동시 발화 오류를 번역하고 서버의 오류 원문을 버린다', async () => {
    const { store, rpc, key } = fakeStore();
    rpc.mockResolvedValue({ data: null, error: { code: 'PNC05', message: key, details: key } });
    await expect(store.saveGeneratedTurn(input)).rejects.toThrow(
      '생성 중 새 발화가 추가되었습니다. 현재 대화를 기준으로 다시 진행해 주세요.',
    );
  });

  it('알 수 없는 서버 오류와 네트워크 예외를 한국어로 보고하며 원인을 노출하지 않는다', async () => {
    const { store, rpc, key } = fakeStore();
    rpc.mockResolvedValueOnce({ data: null, error: { code: key, message: key } });
    rpc.mockRejectedValueOnce(new Error(key));
    for (let index = 0; index < 2; index++) {
      await expect(store.addMessage(input.message)).rejects.toThrow(
        /^Supabase에서 발화 저장에 실패했습니다\.$/,
      );
    }
  });
});

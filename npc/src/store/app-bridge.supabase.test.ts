import { describe, expect, it, vi } from 'vitest';
import { SupabaseStore } from './supabase.js';
import type { SupabaseStoreClient } from './supabase.js';

const big = '9007199254740993';

function fakeStore() {
  const rpc = vi.fn();
  const from = vi.fn();
  const store = new SupabaseStore('https://example.invalid', 'test-secret', {
    rpc,
    from,
  } as SupabaseStoreClient);
  return { store, rpc, from };
}

/** 체인 끝에서 `result`를 돌려주는 PostgREST 질의 흉내. 호출 기록을 남긴다. */
function chain(result: unknown) {
  const calls: [string, unknown[]][] = [];
  const proxy: Record<string, unknown> = {};
  for (const name of ['select', 'insert', 'update', 'upsert', 'eq', 'is', 'order', 'range']) {
    proxy[name] = (...args: unknown[]) => {
      calls.push([name, args]);
      return name === 'range' ? Promise.resolve(result) : proxy;
    };
  }
  for (const name of ['single', 'maybeSingle']) {
    proxy[name] = () => {
      calls.push([name, []]);
      return Promise.resolve(result);
    };
  }
  return { proxy, calls };
}

describe('Supabase 저장소 D-026', () => {
  it('앱 순번을 문자열로 보내고 받은 앱 순번을 bigint로 읽는다', async () => {
    const { store, rpc } = fakeStore();
    rpc.mockResolvedValue({
      error: null,
      data: { id: '5', room_id: 'r', participant_id: 'p', content: 'x', app_sequence_no: big },
    });
    const message = await store.addMessage({
      room_id: 'r',
      participant_id: 'p',
      content: 'x',
      app_message_id: 'app-1',
      app_sequence_no: BigInt(big),
    });
    expect(rpc).toHaveBeenCalledWith('add_message', {
      p_message: {
        room_id: 'r',
        participant_id: 'p',
        content: 'x',
        app_message_id: 'app-1',
        app_sequence_no: big,
      },
    });
    expect(message).toMatchObject({
      id: 5n,
      app_sequence_no: BigInt(big),
      app_message_id: null,
      generation_id: null,
      line_index: null,
    });
  });

  it('방의 동기화 위치를 bigint로 읽고 기대값 조건으로 갱신한다', async () => {
    const { store, from } = fakeStore();
    const room = { id: 'r', title: 't', setting: '', last_synced_sequence: big };
    const { proxy, calls } = chain({ data: room, error: null });
    from.mockReturnValue(proxy);
    const updated = await store.advanceSyncedSequence('r', 10n, BigInt(big));
    expect(updated.last_synced_sequence).toBe(BigInt(big));
    expect(calls).toContainEqual(['update', [{ last_synced_sequence: big }]]);
    expect(calls).toContainEqual(['eq', ['last_synced_sequence', '10']]);
    expect(calls).toContainEqual([
      'select',
      [expect.stringContaining('last_synced_sequence::text')],
    ]);
  });

  it('동기화 위치를 먼저 바꾼 작업이 있으면 알린다', async () => {
    const { store, from } = fakeStore();
    const missed = chain({ data: null, error: null });
    const found = chain({ data: { id: 'r', last_synced_sequence: '12' }, error: null });
    from.mockReturnValueOnce(missed.proxy).mockReturnValueOnce(found.proxy);
    await expect(store.advanceSyncedSequence('r', 10n, 11n)).rejects.toThrow('먼저 동기화');
    await expect(store.advanceSyncedSequence('r', 3n, 3n)).rejects.toThrow('앞으로만');
  });

  it('해결되지 않은 지시만 기본으로 읽는다', async () => {
    const { store, from } = fakeStore();
    const open = chain({ data: [{ id: 'd1' }], count: 1, error: null });
    from.mockReturnValue(open.proxy);
    expect(await store.listDirectives('r')).toEqual([{ id: 'd1' }]);
    expect(open.calls).toContainEqual(['is', ['resolved_at', null]]);

    const all = chain({ data: [], count: 0, error: null });
    from.mockReturnValue(all.proxy);
    await store.listDirectives('r', { includeResolved: true });
    expect(all.calls.some(([name]) => name === 'is')).toBe(false);
  });

  it('평가에 평가자와 원인 칸을 함께 읽는다', async () => {
    const { store, from } = fakeStore();
    const { proxy, calls } = chain({
      data: { id: 'x', message_id: '7', verdict: 'bad', reason: '', rater: '엘르', cause: 'flow' },
      error: null,
    });
    from.mockReturnValue(proxy);
    expect(
      await store.addRating({ message_id: 7n, verdict: 'bad', rater: '엘르', cause: 'flow' }),
    ).toMatchObject({ message_id: 7n, rater: '엘르', cause: 'flow' });
    expect(calls).toContainEqual(['select', [expect.stringContaining('rater,cause')]]);
  });

  it('잘못된 상태값은 DB에 보내기 전에 거부한다', async () => {
    const { store, from } = fakeStore();
    await expect(store.updateSceneState('r', 'p', { fatigue: 0 })).rejects.toThrow('fatigue');
    expect(from).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { loadAppBridgeConfig } from './config.js';
import { SupabaseAppBridge } from './supabase.js';
import type { AppBridgeClient } from './supabase.js';

function chain(result: unknown) {
  const calls: [string, unknown[]][] = [];
  const proxy: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  for (const name of [
    'select',
    'insert',
    'update',
    'delete',
    'eq',
    'neq',
    'gt',
    'order',
    'limit',
  ]) {
    proxy[name] = (...args: unknown[]) => {
      calls.push([name, args]);
      return proxy;
    };
  }
  for (const name of ['single', 'maybeSingle']) {
    proxy[name] = () => Promise.resolve(result);
  }
  return { proxy, calls };
}

function bridge() {
  const rpc = vi.fn();
  const from = vi.fn();
  return { rpc, from, app: new SupabaseAppBridge({ rpc, from } as AppBridgeClient, 'bot') };
}

describe('SupabaseAppBridge', () => {
  it('만료되지 않은 다른 멤버의 입력 중 상태만 입력 중으로 본다', async () => {
    const { from, app } = bridge();
    const now = new Date('2026-12-16T12:00:00Z');
    const rows = (expires: string | null, typing = true) => ({
      data: [{ user_id: 'u', is_typing: typing, typing_expires_at: expires }],
      error: null,
    });
    const live = chain(rows('2026-12-16T12:00:03Z'));
    from.mockReturnValueOnce(live.proxy);
    expect(await app.othersTyping('room', now)).toBe(true);
    expect(live.calls).toContainEqual(['neq', ['user_id', 'bot']]);
    from.mockReturnValueOnce(chain(rows('2026-12-16T11:59:59Z')).proxy);
    expect(await app.othersTyping('room', now)).toBe(false);
    from.mockReturnValueOnce(chain(rows(null)).proxy);
    expect(await app.othersTyping('room', now)).toBe(false);
    from.mockReturnValueOnce(chain(rows('2026-12-16T12:00:03Z', false)).proxy);
    expect(await app.othersTyping('room', now)).toBe(false);
  });

  it('입력 중 표시는 봇 자기 멤버 행만 고친다', async () => {
    const { from, app } = bridge();
    const on = chain({ data: null, error: null });
    from.mockReturnValueOnce(on.proxy);
    await app.setTyping(
      'room',
      { characterId: 'c', characterName: '미나' },
      new Date('2026-12-16T12:00:05Z'),
    );
    expect(on.calls).toEqual([
      [
        'update',
        [
          {
            is_typing: true,
            typing_char_name: '미나',
            typing_character_id: 'c',
            typing_expires_at: '2026-12-16T12:00:05.000Z',
          },
        ],
      ],
      ['eq', ['room_id', 'room']],
      ['eq', ['user_id', 'bot']],
    ]);
  });

  it('대사는 send_room_message(효과 키 null)로 올리고 순번을 bigint로 읽는다', async () => {
    const { rpc, app } = bridge();
    rpc.mockResolvedValue({
      data: {
        id: 'm',
        room_id: 'room',
        user_id: 'bot',
        character_id: 'c',
        type: 'chat',
        content: '왔어요?',
        sequence_no: 42,
        created_at: 'now',
      },
      error: null,
    });
    const message = await app.sendLine('room', 'c', '왔어요?', 'client-1');
    expect(rpc).toHaveBeenCalledWith('send_room_message', {
      p_room_id: 'room',
      p_client_message_id: 'client-1',
      p_character_id: 'c',
      p_type: 'chat',
      p_content: '왔어요?',
      p_effect_key: null,
    });
    expect(message.sequence_no).toBe(42n);
  });

  it('지운 메시지는 위치만 넘기고 내용을 비우며, 앱 오류는 한국어로 알린다', async () => {
    const { from, rpc, app } = bridge();
    from.mockReturnValueOnce(
      chain({
        data: [
          {
            id: 'm',
            room_id: 'r',
            user_id: 'u',
            character_id: 'c',
            type: 'chat',
            content: '지움',
            sequence_no: '7',
            created_at: 'now',
            is_deleted: true,
            characters: { name: '엘르' },
          },
        ],
        error: null,
      }).proxy,
    );
    expect(await app.listMessagesAfter('r', 0n)).toEqual([
      expect.objectContaining({ content: '', sequence_no: 7n, character_name: '엘르' }),
    ]);
    rpc.mockResolvedValue({ data: null, error: { message: 'invalid invite code' } });
    await expect(app.joinWithInvite('bad', 'c')).rejects.toThrow(
      '역극 앱에서 초대 코드로 입장에 실패했습니다. (invalid invite code)',
    );
  });
});

describe('loadAppBridgeConfig', () => {
  const full = {
    APP_SUPABASE_URL: 'https://example.supabase.co',
    APP_SUPABASE_ANON_KEY: 'anon',
    NPC_BOT_EMAIL: 'bot@example.com',
    NPC_BOT_PASSWORD: 'pw',
  };
  it('값이 없으면 연결 기능을 끄고, 일부만 있으면 거부한다', () => {
    expect(loadAppBridgeConfig({})).toBeUndefined();
    expect(() => loadAppBridgeConfig({ APP_SUPABASE_URL: full.APP_SUPABASE_URL })).toThrow(
      '모두 채워야',
    );
  });
  it('시간 값을 덮어쓰고 잘못된 값은 거부한다', () => {
    const config = loadAppBridgeConfig({ ...full, NPC_TYPING_MAX_MS: '6000' })!;
    expect(config.pacing.typingMaxMs).toBe(6000);
    expect(() => loadAppBridgeConfig({ ...full, NPC_LINE_GAP_MIN_MS: '-1' })).toThrow(
      'NPC_LINE_GAP_MIN_MS',
    );
    expect(() => loadAppBridgeConfig({ ...full, NPC_TYPING_MIN_MS: '9000' })).toThrow('최솟값');
    expect(() => loadAppBridgeConfig({ ...full, APP_SUPABASE_URL: 'http://x' })).toThrow('https');
  });
});

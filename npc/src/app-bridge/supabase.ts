import { createClient } from '@supabase/supabase-js';
import type { AppBridgeConfig } from './config.js';
import type { AppBridge, AppCharacterRow, AppMessage, AppRoom, TypingTarget } from './types.js';

function connect(url: string, key: string) {
  return createClient(url, key, {
    db: { schema: 'public' },
    auth: { persistSession: false, autoRefreshToken: true },
  });
}

export type AppBridgeClient = Pick<ReturnType<typeof connect>, 'from' | 'rpc'>;

interface DbResponse {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

const messageColumns =
  'id,room_id,user_id,character_id,type,content,sequence_no,created_at,is_deleted,characters(name)';
const roomColumns = 'id,name,show_typing_indicator';

interface DbMessage {
  id: string;
  room_id: string;
  user_id: string;
  character_id: string | null;
  type: string | null;
  content: string | null;
  sequence_no: number | string;
  created_at: string;
  is_deleted: boolean | null;
  characters: { name: string } | null;
}

async function run(query: PromiseLike<DbResponse>, operation: string): Promise<unknown> {
  let result: DbResponse;
  try {
    result = await query;
  } catch {
    throw new Error(`역극 앱에서 ${operation}에 실패했습니다.`);
  }
  if (result.error) {
    const detail = result.error.message ? ` (${result.error.message})` : '';
    throw new Error(`역극 앱에서 ${operation}에 실패했습니다.${detail}`);
  }
  return result.data;
}

function decodeMessage(row: DbMessage): AppMessage {
  return {
    id: row.id,
    room_id: row.room_id,
    user_id: row.user_id,
    character_id: row.character_id,
    character_name: row.characters?.name ?? null,
    type: row.type ?? 'chat',
    content: row.content ?? '',
    sequence_no: BigInt(String(row.sequence_no)),
    created_at: row.created_at,
  };
}

function decodeRoom(row: { id: string; name: string; show_typing_indicator: boolean | null }) {
  return { id: row.id, name: row.name, show_typing_indicator: row.show_typing_indicator ?? true };
}

/** 봇 계정으로 로그인한 역극 앱 연결 (D-026 2). */
export class SupabaseAppBridge implements AppBridge {
  readonly #client: AppBridgeClient;
  readonly botUserId: string;

  constructor(client: AppBridgeClient, botUserId: string) {
    this.#client = client;
    this.botUserId = botUserId;
  }

  static async connect(config: AppBridgeConfig): Promise<SupabaseAppBridge> {
    const client = connect(config.url, config.anonKey);
    const { data, error } = await client.auth.signInWithPassword({
      email: config.botEmail,
      password: config.botPassword,
    });
    if (error || !data.user) {
      throw new Error(
        '봇 계정으로 역극 앱에 로그인하지 못했습니다. 이메일·비밀번호를 확인해 주세요.',
      );
    }
    // 앱은 방에 처음 들어가거나 만들 때 화면에서 프로필 행을 만든다(RoomList.jsx).
    // 봇은 화면을 거치지 않으므로 같은 upsert를 직접 한다. characters.user_id가 profiles를 참조한다.
    await run(
      client.from('profiles').upsert({ id: data.user.id, email: data.user.email ?? null }),
      '봇 프로필 준비',
    );
    return new SupabaseAppBridge(client, data.user.id);
  }

  async listRooms(): Promise<AppRoom[]> {
    const rows = (await run(
      this.#client
        .from('room_members')
        .select(`room_id,rooms(${roomColumns})`)
        .eq('user_id', this.botUserId),
      '방 목록 조회',
    )) as { rooms: Parameters<typeof decodeRoom>[0] | null }[];
    return rows.flatMap((row) => (row.rooms ? [decodeRoom(row.rooms)] : []));
  }

  async getRoom(appRoomId: string): Promise<AppRoom | undefined> {
    const row = (await run(
      this.#client.from('rooms').select(roomColumns).eq('id', appRoomId).maybeSingle(),
      '방 조회',
    )) as Parameters<typeof decodeRoom>[0] | null;
    return row ? decodeRoom(row) : undefined;
  }

  async listMessagesAfter(appRoomId: string, after: bigint, limit = 500): Promise<AppMessage[]> {
    const rows = (await run(
      this.#client
        .from('messages')
        .select(messageColumns)
        .eq('room_id', appRoomId)
        .gt('sequence_no', after.toString())
        .order('sequence_no')
        .limit(limit),
      '메시지 조회',
    )) as DbMessage[];
    // 지운 메시지도 위치(sequence_no)는 넘겨야 하므로 내용만 비운다.
    return rows.map((row) => ({
      ...decodeMessage(row),
      ...(row.is_deleted ? { content: '' } : {}),
    }));
  }

  async listRecentMessages(appRoomId: string, limit: number): Promise<AppMessage[]> {
    const rows = (await run(
      this.#client
        .from('messages')
        .select(messageColumns)
        .eq('room_id', appRoomId)
        .order('sequence_no', { ascending: false })
        .limit(limit),
      '최근 메시지 조회',
    )) as DbMessage[];
    return rows
      .filter((row) => !row.is_deleted)
      .map(decodeMessage)
      .reverse();
  }

  async othersTyping(appRoomId: string, now: Date): Promise<boolean> {
    const rows = (await run(
      this.#client
        .from('room_members')
        .select('user_id,is_typing,typing_expires_at')
        .eq('room_id', appRoomId)
        .neq('user_id', this.botUserId),
      '입력 상태 조회',
    )) as { is_typing: boolean | null; typing_expires_at: string | null }[];
    // 앱 클라이언트와 같은 기준: 만료 시각이 없으면 입력 중으로 보지 않는다.
    return rows.some(
      (row) =>
        row.is_typing === true &&
        row.typing_expires_at !== null &&
        Date.parse(row.typing_expires_at) > now.getTime(),
    );
  }

  async setTyping(
    appRoomId: string,
    target: TypingTarget | null,
    expiresAt: Date | null,
  ): Promise<void> {
    await run(
      this.#client
        .from('room_members')
        .update(
          target
            ? {
                is_typing: true,
                typing_char_name: target.characterName,
                typing_character_id: target.characterId,
                typing_expires_at: expiresAt?.toISOString() ?? null,
              }
            : {
                is_typing: false,
                typing_char_name: null,
                typing_character_id: null,
                typing_expires_at: null,
              },
        )
        .eq('room_id', appRoomId)
        .eq('user_id', this.botUserId),
      '입력 중 표시',
    );
  }

  async sendLine(
    appRoomId: string,
    characterId: string,
    content: string,
    clientMessageId: string,
  ): Promise<AppMessage> {
    const row = (await run(
      this.#client.rpc('send_room_message', {
        p_room_id: appRoomId,
        p_client_message_id: clientMessageId,
        p_character_id: characterId,
        p_type: 'chat',
        p_content: content,
        p_effect_key: null,
      }),
      '대사 올리기',
    )) as Omit<DbMessage, 'characters' | 'is_deleted'>;
    return decodeMessage({ ...row, is_deleted: false, characters: null });
  }

  async listOwnCharacters(): Promise<AppCharacterRow[]> {
    return (await run(
      this.#client
        .from('characters')
        .select('id,name')
        .eq('user_id', this.botUserId)
        .eq('is_archived', false)
        .order('created_at'),
      '봇 캐릭터 조회',
    )) as AppCharacterRow[];
  }

  async createCharacter(name: string): Promise<AppCharacterRow> {
    if (!name.trim()) throw new Error('캐릭터 이름을 입력해야 합니다.');
    return (await run(
      this.#client
        .from('characters')
        .insert({ user_id: this.botUserId, name, avatar_letter: [...name][0] })
        .select('id,name')
        .single(),
      '봇 캐릭터 만들기',
    )) as AppCharacterRow;
  }

  async joinWithInvite(inviteCode: string, characterId: string): Promise<AppRoom> {
    const rows = (await run(
      this.#client.rpc('join_room_with_invite', {
        p_invite_code: inviteCode,
        p_character_id: characterId,
        p_client_message_id: null,
      }),
      '초대 코드로 입장',
    )) as Parameters<typeof decodeRoom>[0][];
    const room = rows[0];
    if (!room) throw new Error('초대 코드로 방을 찾지 못했습니다.');
    return decodeRoom(room);
  }

  async setRoomCharacters(appRoomId: string, characterIds: string[]): Promise<void> {
    await run(
      this.#client.rpc('replace_room_character_pool', {
        p_room_id: appRoomId,
        p_character_ids: characterIds,
      }),
      '방 캐릭터 목록 바꾸기',
    );
  }

  async leaveRoom(appRoomId: string): Promise<void> {
    await this.setTyping(appRoomId, null, null);
    await run(
      this.#client
        .from('room_members')
        .delete()
        .eq('room_id', appRoomId)
        .eq('user_id', this.botUserId),
      '방 나가기',
    );
  }
}

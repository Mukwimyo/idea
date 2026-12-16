import { createClient } from '@supabase/supabase-js';
import { MemoryProgressError } from '../memory/types.js';
import type { Memory, MemoryProgress, SaveMemories } from '../memory/types.js';
import type { PersonaProfile, SceneState } from '../persona/types.js';
import { validatePersonaProfile, validateSceneState } from '../persona/validate.js';
import type {
  AppCharacter,
  Directive,
  DialogueParticipant,
  GeneratedTurn,
  Generation,
  KnowledgeItem,
  Message,
  MessageId,
  NewKnowledgeItem,
  NewDirective,
  NewMessage,
  NewRating,
  NewWorld,
  NpcStore,
  ParticipantAppLink,
  ParticipantIdentity,
  Persona,
  PersonaVersion,
  PromptSnapshot,
  Rating,
  Room,
  RoomParticipant,
  SavedTurn,
  World,
  WorldPatch,
} from './types.js';

function connect(url: string, key: string) {
  return createClient(url, key, { db: { schema: 'npc' }, auth: { persistSession: false } });
}

export type SupabaseStoreClient = Pick<ReturnType<typeof connect>, 'from' | 'rpc'>;

type DbId = string | number;
type DbMessage = Omit<Message, 'id' | 'app_sequence_no'> & {
  id: DbId;
  app_sequence_no: DbId | null;
};
type DbRoom = Omit<Room, 'last_synced_sequence'> & { last_synced_sequence: DbId };
type DbGeneration = Omit<Generation, 'message_id' | 'history_message_ids' | 'memory_ids'> & {
  message_id: DbId;
  history_message_ids: string | DbId[];
  memory_ids?: string[];
};
type DbMemory = Omit<Memory, 'first_message_id' | 'last_message_id'> & {
  first_message_id: DbId | null;
  last_message_id: DbId | null;
};
type DbMemoryProgress = Omit<MemoryProgress, 'last_message_id'> & { last_message_id: DbId };
type DbRating = Omit<Rating, 'message_id'> & { message_id: DbId };
type DbTurn = Omit<SavedTurn, 'message' | 'generation' | 'rating'> & {
  message: DbMessage;
  generation: DbGeneration;
  rating: DbRating | null;
};
type DbParticipant = RoomParticipant & {
  persona: { slug: string; version: PersonaVersion | null } | null;
};

const messageColumns =
  'id::text,room_id,participant_id,content,app_message_id,app_sequence_no::text,generation_id,' +
  'line_index,created_at';
const roomColumns =
  'id,title,setting,world_id,app_room_id,last_synced_sequence::text,created_at,closed_at';
const ratingColumns = 'id,message_id::text,verdict,reason,rater,cause,created_at';
const generationColumns =
  'id,message_id::text,persona_version_id,prompt_snapshot_id,history_message_ids::text,' +
  'memory_ids,prompt_format,provider,model,options,finish_reason,usage,latency_ms,raw_content,' +
  'prompt_version,scene_note,planned_lines,created_at';
const memoryColumns =
  'id,persona_id,room_id,kind,content,importance,about,first_message_id::text,last_message_id::text,' +
  'embedding,embedding_model,model,prompt_format,created_at,archived_at';

const storeErrors = new Map([
  ['PNC01', '대화방을 찾을 수 없습니다.'],
  ['PNC02', '이미 닫힌 대화방입니다.'],
  ['PNC03', '이 대화방의 참여자를 찾을 수 없습니다.'],
  ['PNC04', '이미 대화방을 나간 참여자입니다.'],
  ['PNC05', '생성 중 새 발화가 추가되었습니다. 현재 대화를 기준으로 다시 진행해 주세요.'],
  ['PNC06', '발화자와 생성 로그의 인물 설정 버전이 일치해야 합니다.'],
  ['PNC07', '같은 프롬프트 해시에 다른 내용이 있습니다.'],
]);

interface DbResponse {
  data: unknown;
  error: { code: string } | null;
  count?: number | null;
}

async function request(query: PromiseLike<DbResponse>, operation: string): Promise<DbResponse> {
  const failure = `Supabase에서 ${operation}에 실패했습니다.`;
  let result: DbResponse;
  try {
    result = await query;
  } catch {
    throw new Error(failure);
  }
  if (result.error) {
    const { code } = result.error;
    if (code === 'PNC08' || code === 'PNC09') throw new MemoryProgressError(code);
    throw new Error(storeErrors.get(code) ?? failure);
  }
  return result;
}

async function read<T>(query: PromiseLike<DbResponse>, operation: string): Promise<T> {
  return (await request(query, operation)).data as T;
}

async function list<T>(
  page: (start: number, end: number) => PromiseLike<DbResponse>,
  operation: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, count } = await request(page(rows.length, rows.length + 999), operation);
    const batch = data as T[];
    rows.push(...batch);
    if (!batch.length || rows.length >= (count ?? Infinity)) return rows;
  }
}

function messageId(value: DbId): MessageId {
  if (typeof value === 'number' ? Number.isSafeInteger(value) : /^-?\d+$/.test(value)) {
    return BigInt(value);
  }
  throw new Error('Supabase 발화 번호를 정밀도 손실 없이 읽을 수 없습니다.');
}

function decodeMessage(row: DbMessage): Message {
  return {
    ...row,
    id: messageId(row.id),
    app_message_id: row.app_message_id ?? null,
    app_sequence_no: row.app_sequence_no == null ? null : messageId(row.app_sequence_no),
    generation_id: row.generation_id ?? null,
    line_index: row.line_index ?? null,
  };
}

function decodeRoom(row: DbRoom): Room {
  return { ...row, last_synced_sequence: messageId(row.last_synced_sequence) };
}

function encodeMessage(input: NewMessage): Record<string, unknown> {
  // bigint는 JSON으로 보낼 수 없으므로 문자열로 바꾼다.
  const { app_sequence_no, ...rest } = input;
  return app_sequence_no == null ? rest : { ...rest, app_sequence_no: app_sequence_no.toString() };
}

function decodeGeneration(row: DbGeneration): Generation {
  const history = row.history_message_ids;
  // PostgREST에서 bigint 배열을 text로 조회하면 PostgreSQL 배열 리터럴로 반환된다.
  const ids =
    typeof history === 'string'
      ? history === '{}'
        ? []
        : history.slice(1, -1).split(',')
      : history;
  return {
    ...row,
    message_id: messageId(row.message_id),
    history_message_ids: ids.map(messageId),
    memory_ids: row.memory_ids ?? [],
    prompt_version: row.prompt_version ?? '',
    scene_note: row.scene_note ?? null,
    planned_lines: row.planned_lines ?? null,
  };
}

function decodeMemory(row: DbMemory): Memory {
  return {
    ...row,
    first_message_id: row.first_message_id === null ? null : messageId(row.first_message_id),
    last_message_id: row.last_message_id === null ? null : messageId(row.last_message_id),
  };
}

function decodeRating(row: DbRating): Rating {
  return {
    ...row,
    message_id: messageId(row.message_id),
    rater: row.rater ?? '',
    cause: row.cause ?? null,
  };
}

export class SupabaseStore implements NpcStore {
  readonly #client: SupabaseStoreClient;

  constructor(url: string, serviceRoleKey: string, client?: SupabaseStoreClient) {
    try {
      this.#client = client ?? connect(url, serviceRoleKey);
    } catch {
      throw new Error('Supabase 클라이언트를 만들 수 없습니다. 저장소 설정을 확인해 주세요.');
    }
  }

  async savePersonaVersion(slug: string, profile: PersonaProfile): Promise<PersonaVersion> {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
      throw new Error(
        '인물 slug는 소문자 영문 또는 숫자로 시작하고 소문자 영문, 숫자, _, -만 써야 합니다.',
      );
    }
    return read(
      this.#client.rpc('save_persona_version', {
        p_slug: slug,
        p_profile: validatePersonaProfile(profile),
      }),
      '인물 설정 저장',
    );
  }

  listPersonas(): Promise<Persona[]> {
    return list(
      (start, end) =>
        this.#client
          .from('personas')
          .select('*', { count: 'exact' })
          .order('created_at')
          .order('id')
          .range(start, end),
      '인물 목록 조회',
    );
  }

  async getPersonaVersion(id: string): Promise<PersonaVersion | undefined> {
    return (
      (await read<PersonaVersion | null>(
        this.#client.from('persona_versions').select().eq('id', id).maybeSingle(),
        '인물 설정 조회',
      )) ?? undefined
    );
  }

  addKnowledgeItem(input: NewKnowledgeItem): Promise<KnowledgeItem> {
    return read(this.#client.from('knowledge_items').insert(input).select().single(), '지식 저장');
  }

  listKnowledgeItems(): Promise<KnowledgeItem[]> {
    return list(
      (start, end) =>
        this.#client
          .from('knowledge_items')
          .select('*', { count: 'exact' })
          .order('created_at')
          .order('id')
          .range(start, end),
      '지식 목록 조회',
    );
  }

  async createRoom(title: string, setting = ''): Promise<Room> {
    return decodeRoom(
      await read<DbRoom>(
        this.#client.from('rooms').insert({ title, setting }).select(roomColumns).single(),
        '대화방 만들기',
      ),
    );
  }

  async getRoom(id: string): Promise<Room | undefined> {
    const row = await read<DbRoom | null>(
      this.#client.from('rooms').select(roomColumns).eq('id', id).maybeSingle(),
      '대화방 조회',
    );
    return row ? decodeRoom(row) : undefined;
  }

  async listRooms(): Promise<Room[]> {
    const rows = await list<DbRoom>(
      (start, end) =>
        this.#client
          .from('rooms')
          .select(roomColumns, { count: 'exact' })
          .order('created_at')
          .order('id')
          .range(start, end),
      '대화방 목록 조회',
    );
    return rows.map(decodeRoom);
  }

  async addParticipant(
    roomId: string,
    identity: ParticipantIdentity,
    app: ParticipantAppLink = {},
  ): Promise<RoomParticipant> {
    const room = await this.getRoom(roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    if (room.closed_at !== null) throw new Error('이미 닫힌 대화방입니다.');
    return read(
      this.#client
        .from('room_participants')
        .insert({
          ...identity,
          room_id: roomId,
          app_user_id: app.app_user_id ?? null,
          app_character_id: app.app_character_id ?? null,
        })
        .select()
        .single(),
      '참여자 추가',
    );
  }

  async leaveParticipant(roomId: string, participantId: string): Promise<RoomParticipant> {
    const updated = await read<RoomParticipant | null>(
      this.#client
        .from('room_participants')
        .update({ left_at: new Date().toISOString() })
        .eq('room_id', roomId)
        .eq('id', participantId)
        .is('left_at', null)
        .select()
        .maybeSingle(),
      '참여자 퇴장',
    );
    if (updated) return updated;
    const existing = await read<RoomParticipant | null>(
      this.#client
        .from('room_participants')
        .select()
        .eq('room_id', roomId)
        .eq('id', participantId)
        .maybeSingle(),
      '참여자 조회',
    );
    if (!existing) throw new Error('이 대화방의 참여자를 찾을 수 없습니다.');
    return existing;
  }

  async listParticipants(roomId: string): Promise<DialogueParticipant[]> {
    const rows = await list<DbParticipant>(
      (start, end) =>
        this.#client
          .from('room_participants')
          .select(
            '*,persona:personas!room_participants_persona_id_fkey(slug,version:persona_versions!personas_current_version_fk(*))',
            { count: 'exact' },
          )
          .eq('room_id', roomId)
          .order('joined_at')
          .order('id')
          .range(start, end),
      '참여자 목록 조회',
    );
    return rows.map(({ persona, ...row }) => {
      if (row.persona_id === null) return { ...row, persona: null };
      if (!persona?.version) throw new Error('참여자의 현재 인물 설정을 찾을 수 없습니다.');
      return { ...row, persona: { slug: persona.slug, version: persona.version } };
    });
  }

  async addMessage(input: NewMessage): Promise<Message> {
    return decodeMessage(
      await read<DbMessage>(
        this.#client.rpc('add_message', { p_message: encodeMessage(input) }),
        '발화 저장',
      ),
    );
  }

  async listMessages(
    roomId: string,
    { afterId }: { afterId?: MessageId } = {},
  ): Promise<Message[]> {
    // PostgreSQL bigint 범위를 벗어난 커서는 비교 결과가 이미 정해져 있다.
    if (afterId !== undefined && afterId > 9223372036854775807n) return [];
    const cursor =
      afterId !== undefined && afterId >= -9223372036854775808n ? afterId.toString() : undefined;
    const rows = await list<DbMessage>((start, end) => {
      const query = this.#client
        .from('messages')
        .select(messageColumns, { count: 'exact' })
        .eq('room_id', roomId);
      return (cursor === undefined ? query : query.gt('id', cursor)).order('id').range(start, end);
    }, '발화 목록 조회');
    return rows.map(decodeMessage);
  }

  async saveGeneratedTurn(input: GeneratedTurn): Promise<SavedTurn> {
    const row = await read<DbTurn>(
      this.#client.rpc('save_generated_turn', {
        p_message: encodeMessage(input.message),
        p_snapshot: input.snapshot,
        p_generation: {
          ...input.generation,
          history_message_ids: input.generation.history_message_ids.map(String),
        },
        p_expected_last_message_id: input.expectedLastMessageId?.toString() ?? null,
        ...(input.rating ? { p_rating: input.rating } : {}),
      }),
      'NPC 발화 및 생성 로그 저장',
    );
    return {
      ...row,
      message: decodeMessage(row.message),
      generation: decodeGeneration(row.generation),
      rating: row.rating && decodeRating(row.rating),
    };
  }

  async getGeneration(id: MessageId): Promise<Generation | undefined> {
    const row = await read<DbGeneration | null>(
      this.#client
        .from('generations')
        .select(generationColumns)
        .eq('message_id', String(id))
        .maybeSingle(),
      '생성 로그 조회',
    );
    return row ? decodeGeneration(row) : undefined;
  }

  async getPromptSnapshot(id: string): Promise<PromptSnapshot | undefined> {
    return (
      (await read<PromptSnapshot | null>(
        this.#client.from('prompt_snapshots').select().eq('id', id).maybeSingle(),
        '프롬프트 조회',
      )) ?? undefined
    );
  }

  async addRating(input: NewRating): Promise<Rating> {
    return decodeRating(
      await read<DbRating>(
        this.#client
          .from('ratings')
          .insert({ ...input, message_id: String(input.message_id) })
          .select(ratingColumns)
          .single(),
        '평가 저장',
      ),
    );
  }

  async listRatings(id: MessageId): Promise<Rating[]> {
    const rows = await list<DbRating>(
      (start, end) =>
        this.#client
          .from('ratings')
          .select(ratingColumns, { count: 'exact' })
          .eq('message_id', String(id))
          .order('created_at')
          .order('id')
          .range(start, end),
      '평가 목록 조회',
    );
    return rows.map(decodeRating);
  }

  async listMemories(personaId: string): Promise<Memory[]> {
    const rows = await list<DbMemory>(
      (start, end) =>
        this.#client
          .from('memories')
          .select(memoryColumns, { count: 'exact' })
          .eq('persona_id', personaId)
          .order('created_at')
          .order('id')
          .range(start, end),
      '기억 목록 조회',
    );
    return rows.map(decodeMemory);
  }

  async getMemoryProgress(roomId: string, personaId: string): Promise<MemoryProgress | undefined> {
    const row = await read<DbMemoryProgress | null>(
      this.#client
        .from('memory_progress')
        .select('room_id,persona_id,last_message_id::text,updated_at')
        .eq('room_id', roomId)
        .eq('persona_id', personaId)
        .maybeSingle(),
      '기억 요약 진행 조회',
    );
    return row ? { ...row, last_message_id: messageId(row.last_message_id) } : undefined;
  }

  async saveMemories(input: SaveMemories): Promise<Memory[]> {
    const rows = await read<DbMemory[]>(
      this.#client.rpc('save_memories', {
        p_room_id: input.roomId,
        p_persona_id: input.personaId,
        p_expected_last_message_id: input.expectedLastMessageId?.toString() ?? null,
        p_new_last_message_id: input.newLastMessageId?.toString() ?? null,
        p_memories: input.memories.map((memory) => ({
          ...memory,
          first_message_id: memory.first_message_id?.toString() ?? null,
          last_message_id: memory.last_message_id?.toString() ?? null,
        })),
      }),
      '기억 및 요약 진행 저장',
    );
    return rows.map(decodeMemory);
  }

  async archiveMemory(id: string): Promise<void> {
    await request(
      this.#client
        .from('memories')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id)
        .is('archived_at', null),
      '기억 보관',
    );
  }

  async createWorld(input: NewWorld): Promise<World> {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(input.slug)) {
      throw new Error(
        '세계관 slug는 소문자 영문 또는 숫자로 시작하고 소문자 영문, 숫자, _, -만 써야 합니다.',
      );
    }
    return read(this.#client.from('worlds').insert(input).select().single(), '세계관 만들기');
  }

  listWorlds(): Promise<World[]> {
    return list(
      (start, end) =>
        this.#client
          .from('worlds')
          .select('*', { count: 'exact' })
          .order('created_at')
          .order('id')
          .range(start, end),
      '세계관 목록 조회',
    );
  }

  async updateWorld(id: string, patch: WorldPatch): Promise<World> {
    return this.#updateOne<World>('worlds', id, patch, '세계관 수정', '세계관을 찾을 수 없습니다.');
  }

  setPersonaWorld(personaId: string, worldId: string | null): Promise<Persona> {
    return this.#updateOne<Persona>(
      'personas',
      personaId,
      { world_id: worldId },
      '인물 세계관 지정',
      '인물을 찾을 수 없습니다.',
    );
  }

  setKnowledgeWorld(itemId: string, worldId: string | null): Promise<KnowledgeItem> {
    return this.#updateOne<KnowledgeItem>(
      'knowledge_items',
      itemId,
      { world_id: worldId },
      '지식 세계관 지정',
      '지식을 찾을 수 없습니다.',
    );
  }

  async setRoomWorld(roomId: string, worldId: string | null): Promise<Room> {
    return this.#updateRoom(roomId, { world_id: worldId }, '대화방 세계관 지정');
  }

  async updateRoomSetting(roomId: string, setting: string): Promise<Room> {
    return this.#updateRoom(roomId, { setting }, '방 설정 저장');
  }

  async linkAppRoom(roomId: string, appRoomId: string | null): Promise<Room> {
    return this.#updateRoom(roomId, { app_room_id: appRoomId }, '앱 방 연결');
  }

  async getRoomByAppRoomId(appRoomId: string): Promise<Room | undefined> {
    const row = await read<DbRoom | null>(
      this.#client.from('rooms').select(roomColumns).eq('app_room_id', appRoomId).maybeSingle(),
      '앱 방으로 대화방 조회',
    );
    return row ? decodeRoom(row) : undefined;
  }

  async advanceSyncedSequence(roomId: string, expected: bigint, next: bigint): Promise<Room> {
    if (next <= expected) throw new Error('동기화 위치는 앞으로만 옮길 수 있습니다.');
    const row = await read<DbRoom | null>(
      this.#client
        .from('rooms')
        .update({ last_synced_sequence: next.toString() })
        .eq('id', roomId)
        .eq('last_synced_sequence', expected.toString())
        .select(roomColumns)
        .maybeSingle(),
      '동기화 위치 갱신',
    );
    if (row) return decodeRoom(row);
    if (!(await this.getRoom(roomId))) throw new Error('대화방을 찾을 수 없습니다.');
    throw new Error('다른 작업이 먼저 동기화했습니다. 다시 읽고 진행해 주세요.');
  }

  async updateSceneState(
    roomId: string,
    participantId: string,
    state: SceneState,
  ): Promise<RoomParticipant> {
    const sceneState = validateSceneState(state);
    const row = await read<RoomParticipant | null>(
      this.#client
        .from('room_participants')
        .update({ scene_state: sceneState })
        .eq('room_id', roomId)
        .eq('id', participantId)
        .select()
        .maybeSingle(),
      '상태값 저장',
    );
    if (!row) throw new Error('이 대화방의 참여자를 찾을 수 없습니다.');
    return row;
  }

  async renameUserParticipant(
    roomId: string,
    participantId: string,
    name: string,
  ): Promise<RoomParticipant> {
    if (!name.trim()) throw new Error('이름을 입력해야 합니다.');
    const row = await read<RoomParticipant | null>(
      this.#client
        .from('room_participants')
        .update({ user_name: name.trim() })
        .eq('room_id', roomId)
        .eq('id', participantId)
        .is('persona_id', null)
        .select()
        .maybeSingle(),
      '참여자 이름 저장',
    );
    if (!row) throw new Error('이 대화방의 사람 참여자를 찾을 수 없습니다.');
    return row;
  }

  async getMessageByAppMessageId(appMessageId: string): Promise<Message | undefined> {
    const row = await read<DbMessage | null>(
      this.#client
        .from('messages')
        .select(messageColumns)
        .eq('app_message_id', appMessageId)
        .maybeSingle(),
      '앱 메시지로 발화 조회',
    );
    return row ? decodeMessage(row) : undefined;
  }

  async listGenerationLines(generationId: string): Promise<Message[]> {
    const rows = await list<DbMessage>(
      (start, end) =>
        this.#client
          .from('messages')
          .select(messageColumns, { count: 'exact' })
          .eq('generation_id', generationId)
          .order('line_index')
          .range(start, end),
      '차례 줄 조회',
    );
    return rows.map(decodeMessage);
  }

  linkAppCharacter(personaId: string, appCharacterId: string): Promise<AppCharacter> {
    return read(
      this.#client
        .from('app_characters')
        .upsert(
          { persona_id: personaId, app_character_id: appCharacterId },
          { onConflict: 'persona_id' },
        )
        .select()
        .single(),
      '앱 캐릭터 연결',
    );
  }

  listAppCharacters(): Promise<AppCharacter[]> {
    return list(
      (start, end) =>
        this.#client
          .from('app_characters')
          .select('*', { count: 'exact' })
          .order('created_at')
          .order('persona_id')
          .range(start, end),
      '앱 캐릭터 목록 조회',
    );
  }

  async addDirective(input: NewDirective): Promise<Directive> {
    if (!input.author || !input.content) throw new Error('지시한 사람과 내용을 입력해야 합니다.');
    return read(
      this.#client
        .from('directives')
        .insert({ ...input, persona_id: input.persona_id ?? null })
        .select()
        .single(),
      '지시 저장',
    );
  }

  listDirectives(
    roomId: string,
    { includeResolved = false }: { includeResolved?: boolean } = {},
  ): Promise<Directive[]> {
    return list((start, end) => {
      const query = this.#client
        .from('directives')
        .select('*', { count: 'exact' })
        .eq('room_id', roomId);
      return (includeResolved ? query : query.is('resolved_at', null))
        .order('created_at')
        .order('id')
        .range(start, end);
    }, '지시 목록 조회');
  }

  async resolveDirective(id: string): Promise<Directive> {
    const updated = await read<Directive | null>(
      this.#client
        .from('directives')
        .update({ resolved_at: new Date().toISOString() })
        .eq('id', id)
        .is('resolved_at', null)
        .select()
        .maybeSingle(),
      '지시 해결',
    );
    if (updated) return updated;
    const existing = await read<Directive | null>(
      this.#client.from('directives').select().eq('id', id).maybeSingle(),
      '지시 조회',
    );
    if (!existing) throw new Error('지시를 찾을 수 없습니다.');
    return existing;
  }

  async #updateOne<T>(
    table: string,
    id: string,
    patch: Record<string, unknown>,
    operation: string,
    missing: string,
  ): Promise<T> {
    const row = await read<T | null>(
      this.#client.from(table).update(patch).eq('id', id).select().maybeSingle(),
      operation,
    );
    if (!row) throw new Error(missing);
    return row;
  }

  async #updateRoom(roomId: string, patch: Record<string, unknown>, operation: string) {
    const row = await read<DbRoom | null>(
      this.#client.from('rooms').update(patch).eq('id', roomId).select(roomColumns).maybeSingle(),
      operation,
    );
    if (!row) throw new Error('대화방을 찾을 수 없습니다.');
    return decodeRoom(row);
  }
}

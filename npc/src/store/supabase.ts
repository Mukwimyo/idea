import { createClient } from '@supabase/supabase-js';
import { MemoryProgressError } from '../memory/types.js';
import type { Memory, MemoryProgress, SaveMemories } from '../memory/types.js';
import type { PersonaProfile } from '../persona/types.js';
import { validatePersonaProfile } from '../persona/validate.js';
import type {
  DialogueParticipant,
  GeneratedTurn,
  Generation,
  KnowledgeItem,
  Message,
  MessageId,
  NewKnowledgeItem,
  NewMessage,
  NewRating,
  NpcStore,
  ParticipantIdentity,
  Persona,
  PersonaVersion,
  PromptSnapshot,
  Rating,
  Room,
  RoomParticipant,
  SavedTurn,
} from './types.js';

function connect(url: string, key: string) {
  return createClient(url, key, { db: { schema: 'npc' }, auth: { persistSession: false } });
}

export type SupabaseStoreClient = Pick<ReturnType<typeof connect>, 'from' | 'rpc'>;

type DbId = string | number;
type DbMessage = Omit<Message, 'id'> & { id: DbId };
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

const messageColumns = 'id::text,room_id,participant_id,content,created_at';
const ratingColumns = 'id,message_id::text,verdict,reason,created_at';
const generationColumns =
  'id,message_id::text,persona_version_id,prompt_snapshot_id,history_message_ids::text,' +
  'memory_ids,prompt_format,provider,model,options,finish_reason,usage,latency_ms,raw_content,created_at';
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
  return { ...row, id: messageId(row.id) };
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
  return { ...row, message_id: messageId(row.message_id) };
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

  createRoom(title: string, setting = ''): Promise<Room> {
    return read(
      this.#client.from('rooms').insert({ title, setting }).select().single(),
      '대화방 만들기',
    );
  }

  async getRoom(id: string): Promise<Room | undefined> {
    return (
      (await read<Room | null>(
        this.#client.from('rooms').select().eq('id', id).maybeSingle(),
        '대화방 조회',
      )) ?? undefined
    );
  }

  listRooms(): Promise<Room[]> {
    return list(
      (start, end) =>
        this.#client
          .from('rooms')
          .select('*', { count: 'exact' })
          .order('created_at')
          .order('id')
          .range(start, end),
      '대화방 목록 조회',
    );
  }

  async addParticipant(roomId: string, identity: ParticipantIdentity): Promise<RoomParticipant> {
    const room = await this.getRoom(roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    if (room.closed_at !== null) throw new Error('이미 닫힌 대화방입니다.');
    return read(
      this.#client
        .from('room_participants')
        .insert({ ...identity, room_id: roomId })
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
      await read<DbMessage>(this.#client.rpc('add_message', { p_message: input }), '발화 저장'),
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
        p_message: input.message,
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
}

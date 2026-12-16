import { randomUUID } from 'node:crypto';
import { MemoryProgressError } from '../memory/types.js';
import type { Memory, MemoryProgress, SaveMemories } from '../memory/types.js';
import type { PersonaProfile, SceneState } from '../persona/types.js';
import { validatePersonaProfile, validateSceneState } from '../persona/validate.js';
import { ratingCauses } from './types.js';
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

const slugPattern = /^[a-z0-9][a-z0-9_-]*$/;

export class MemoryStore implements NpcStore {
  readonly #personas = new Map<string, Persona>();
  readonly #personasBySlug = new Map<string, Persona>();
  readonly #versions = new Map<string, PersonaVersion>();
  readonly #knowledge: KnowledgeItem[] = [];
  readonly #rooms = new Map<string, Room>();
  readonly #participants = new Map<string, RoomParticipant>();
  readonly #messages = new Map<MessageId, Message>();
  readonly #roomMessages = new Map<string, Message[]>();
  readonly #snapshots = new Map<string, PromptSnapshot>();
  readonly #snapshotsByHash = new Map<string, PromptSnapshot>();
  readonly #generations = new Map<MessageId, Generation>();
  readonly #ratings = new Map<MessageId, Rating[]>();
  readonly #memories = new Map<string, Memory>();
  readonly #memoryProgress = new Map<string, MemoryProgress>();
  readonly #worlds = new Map<string, World>();
  readonly #appCharacters = new Map<string, AppCharacter>();
  readonly #directives = new Map<string, Directive>();
  #nextMessageId = 1n;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async savePersonaVersion(slug: string, profile: PersonaProfile): Promise<PersonaVersion> {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
      throw new Error(
        '인물 slug는 소문자 영문 또는 숫자로 시작하고 소문자 영문, 숫자, _, -만 써야 합니다.',
      );
    }
    const validated = validatePersonaProfile(profile);
    const createdAt = this.now().toISOString();
    const persona = this.#personasBySlug.get(slug) ?? {
      id: randomUUID(),
      slug,
      current_version_id: null,
      world_id: null,
      created_at: createdAt,
      archived_at: null,
    };
    const previous = persona.current_version_id
      ? this.#versions.get(persona.current_version_id)
      : undefined;
    const version: PersonaVersion = {
      id: randomUUID(),
      persona_id: persona.id,
      version: (previous?.version ?? 0) + 1,
      profile: validated,
      created_at: createdAt,
    };
    persona.current_version_id = version.id;
    this.#personas.set(persona.id, persona);
    this.#personasBySlug.set(slug, persona);
    this.#versions.set(version.id, version);
    return structuredClone(version);
  }

  async listPersonas(): Promise<Persona[]> {
    return structuredClone([...this.#personas.values()]);
  }

  async getPersonaVersion(id: string): Promise<PersonaVersion | undefined> {
    return structuredClone(this.#versions.get(id));
  }

  async addKnowledgeItem(input: NewKnowledgeItem): Promise<KnowledgeItem> {
    const { scope = [], starts_at = null, ends_at = null, world_id = null } = input;
    if (world_id !== null) this.#requireWorld(world_id);
    if (
      !input.title ||
      !['fact', 'event'].includes(input.kind) ||
      !['public', 'region', 'affiliation', 'private'].includes(input.visibility)
    ) {
      throw new Error('지식의 제목, 종류 또는 공개 범위를 확인해 주세요.');
    }
    if ((input.visibility === 'public') !== (scope.length === 0)) {
      throw new Error(
        '전체 공개 지식은 범위를 비우고, 그 밖의 지식은 범위를 하나 이상 지정해야 합니다.',
      );
    }
    const start = starts_at === null ? -Infinity : Date.parse(starts_at);
    const end = ends_at === null ? Infinity : Date.parse(ends_at);
    if (!(start < end)) {
      throw new Error('지식의 시작·종료 시각이 유효해야 하고 시작은 종료보다 빨라야 합니다.');
    }
    const item: KnowledgeItem = {
      ...input,
      scope: [...scope],
      starts_at,
      ends_at,
      world_id,
      id: randomUUID(),
      created_at: this.now().toISOString(),
    };
    this.#knowledge.push(item);
    return structuredClone(item);
  }

  async listKnowledgeItems(): Promise<KnowledgeItem[]> {
    return structuredClone(this.#knowledge);
  }

  async createRoom(title: string, setting = ''): Promise<Room> {
    if (!title) throw new Error('대화방 제목을 입력해야 합니다.');
    const room: Room = {
      id: randomUUID(),
      title,
      setting,
      world_id: null,
      app_room_id: null,
      last_synced_sequence: 0n,
      created_at: this.now().toISOString(),
      closed_at: null,
    };
    this.#rooms.set(room.id, room);
    this.#roomMessages.set(room.id, []);
    return structuredClone(room);
  }

  async getRoom(id: string): Promise<Room | undefined> {
    return structuredClone(this.#rooms.get(id));
  }

  async listRooms(): Promise<Room[]> {
    return structuredClone([...this.#rooms.values()]);
  }

  async addParticipant(
    roomId: string,
    identity: ParticipantIdentity,
    app: ParticipantAppLink = {},
  ): Promise<RoomParticipant> {
    this.#requireOpenRoom(roomId);
    if (identity.persona_id === null ? !identity.user_name : identity.user_name !== null) {
      throw new Error('참여자에는 인물 ID 또는 사용자 이름 중 하나를 지정해야 합니다.');
    }
    if (identity.persona_id !== null && !this.#personas.has(identity.persona_id)) {
      throw new Error('참여할 인물을 찾을 수 없습니다.');
    }
    const participant: RoomParticipant = {
      ...identity,
      id: randomUUID(),
      room_id: roomId,
      app_user_id: app.app_user_id ?? null,
      app_character_id: app.app_character_id ?? null,
      scene_state: {},
      joined_at: this.now().toISOString(),
      left_at: null,
    };
    this.#participants.set(participant.id, participant);
    return structuredClone(participant);
  }

  async leaveParticipant(roomId: string, participantId: string): Promise<RoomParticipant> {
    const participant = this.#requireParticipant(roomId, participantId);
    participant.left_at ??= this.now().toISOString();
    return structuredClone(participant);
  }

  async listParticipants(roomId: string): Promise<DialogueParticipant[]> {
    const participants: DialogueParticipant[] = [];
    for (const participant of this.#participants.values()) {
      if (participant.room_id !== roomId) continue;
      if (participant.persona_id === null) {
        participants.push({ ...participant, persona: null });
      } else {
        const persona = this.#personas.get(participant.persona_id);
        const version = this.#versions.get(persona?.current_version_id ?? '');
        if (!persona || !version) throw new Error('참여자의 현재 인물 설정을 찾을 수 없습니다.');
        participants.push({ ...participant, persona: { slug: persona.slug, version } });
      }
    }
    return structuredClone(participants);
  }

  async addMessage(input: NewMessage): Promise<Message> {
    this.#requireMessageAuthor(input);
    this.#validateMessageLinks(input);
    const message = this.#newMessage(input, this.now().toISOString());
    this.#insertMessage(message);
    return structuredClone(message);
  }

  async listMessages(
    roomId: string,
    { afterId }: { afterId?: MessageId } = {},
  ): Promise<Message[]> {
    const messages = this.#roomMessages.get(roomId) ?? [];
    return structuredClone(
      afterId === undefined ? messages : messages.filter((message) => message.id > afterId),
    );
  }

  async saveGeneratedTurn(input: GeneratedTurn): Promise<SavedTurn> {
    const { message: newMessage, generation: details } = input;
    const participant = this.#requireMessageAuthor(newMessage);
    this.#validateMessageLinks(newMessage);
    const roomId = newMessage.room_id;
    if ((this.#roomMessages.get(roomId)?.at(-1)?.id ?? null) !== input.expectedLastMessageId) {
      throw new Error('생성 중 새 발화가 추가되었습니다. 현재 대화를 기준으로 다시 진행해 주세요.');
    }
    const version = this.#versions.get(details.persona_version_id);
    if (!version || version.persona_id !== participant.persona_id) {
      throw new Error('발화자와 생성 로그의 인물 설정 버전이 일치해야 합니다.');
    }
    this.#validateGeneration(input);

    const createdAt = this.now().toISOString();
    const existingSnapshot = this.#snapshotsByHash.get(input.snapshot.sha256);
    if (existingSnapshot && existingSnapshot.content !== input.snapshot.content) {
      throw new Error('같은 프롬프트 해시에 다른 내용이 있습니다.');
    }
    const snapshot: PromptSnapshot = existingSnapshot ?? {
      ...input.snapshot,
      id: randomUUID(),
      created_at: createdAt,
    };
    const generationId = randomUUID();
    const message = this.#newMessage(
      { ...newMessage, generation_id: generationId, line_index: 0 },
      createdAt,
    );
    const generation: Generation = {
      ...structuredClone(details),
      prompt_version: details.prompt_version ?? '',
      scene_note: details.scene_note ?? null,
      planned_lines: details.planned_lines ?? null,
      id: generationId,
      message_id: message.id,
      prompt_snapshot_id: snapshot.id,
      created_at: createdAt,
    };
    const rating = input.rating
      ? this.#newRating({ ...input.rating, message_id: message.id }, createdAt)
      : null;

    if (!existingSnapshot) {
      this.#snapshots.set(snapshot.id, snapshot);
      this.#snapshotsByHash.set(snapshot.sha256, snapshot);
    }
    this.#insertMessage(message);
    this.#generations.set(message.id, generation);
    if (rating) this.#ratings.set(message.id, [rating]);
    return structuredClone({ message, snapshot, generation, rating });
  }

  async getGeneration(messageId: MessageId): Promise<Generation | undefined> {
    return structuredClone(this.#generations.get(messageId));
  }

  async getPromptSnapshot(id: string): Promise<PromptSnapshot | undefined> {
    return structuredClone(this.#snapshots.get(id));
  }

  async addRating(input: NewRating): Promise<Rating> {
    if (!this.#messages.has(input.message_id)) throw new Error('평가할 발화를 찾을 수 없습니다.');
    const rating = this.#newRating(input, this.now().toISOString());
    const ratings = this.#ratings.get(input.message_id) ?? [];
    ratings.push(rating);
    this.#ratings.set(input.message_id, ratings);
    return structuredClone(rating);
  }

  async listRatings(messageId: MessageId): Promise<Rating[]> {
    return structuredClone(this.#ratings.get(messageId) ?? []);
  }

  async listMemories(personaId: string): Promise<Memory[]> {
    return structuredClone(
      [...this.#memories.values()].filter((row) => row.persona_id === personaId),
    );
  }

  async getMemoryProgress(roomId: string, personaId: string): Promise<MemoryProgress | undefined> {
    return structuredClone(this.#memoryProgress.get(`${roomId}:${personaId}`));
  }

  async saveMemories(input: SaveMemories): Promise<Memory[]> {
    const { roomId, personaId, expectedLastMessageId, newLastMessageId, memories } = input;
    const key = `${roomId}:${personaId}`;
    const current = this.#memoryProgress.get(key)?.last_message_id ?? null;
    if (current !== expectedLastMessageId) throw new MemoryProgressError('PNC08');
    if (newLastMessageId == null || (current !== null && newLastMessageId <= current)) {
      throw new MemoryProgressError('PNC09');
    }
    if (!this.#rooms.has(roomId)) throw new Error('대화방을 찾을 수 없습니다.');
    if (!this.#personas.has(personaId)) throw new Error('인물을 찾을 수 없습니다.');
    const createdAt = this.now().toISOString();
    const rows = structuredClone(memories).map((memory): Memory => ({
      ...memory,
      id: randomUUID(),
      room_id: roomId,
      persona_id: personaId,
      created_at: createdAt,
      archived_at: null,
    }));
    for (const row of rows) this.#memories.set(row.id, row);
    this.#memoryProgress.set(key, {
      room_id: roomId,
      persona_id: personaId,
      last_message_id: newLastMessageId,
      updated_at: createdAt,
    });
    return structuredClone(rows);
  }

  async archiveMemory(id: string): Promise<void> {
    const row = this.#memories.get(id);
    if (row) row.archived_at ??= this.now().toISOString();
  }

  async createWorld(input: NewWorld): Promise<World> {
    if (!slugPattern.test(input.slug)) {
      throw new Error(
        '세계관 slug는 소문자 영문 또는 숫자로 시작하고 소문자 영문, 숫자, _, -만 써야 합니다.',
      );
    }
    if (!input.name) throw new Error('세계관 이름을 입력해야 합니다.');
    if ([...this.#worlds.values()].some((world) => world.slug === input.slug)) {
      throw new Error('같은 slug의 세계관이 이미 있습니다.');
    }
    const world: World = {
      id: randomUUID(),
      slug: input.slug,
      name: input.name,
      description: input.description ?? '',
      wiki_source: input.wiki_source ?? null,
      created_at: this.now().toISOString(),
    };
    this.#worlds.set(world.id, world);
    return structuredClone(world);
  }

  async listWorlds(): Promise<World[]> {
    return structuredClone([...this.#worlds.values()]);
  }

  async updateWorld(id: string, patch: WorldPatch): Promise<World> {
    const world = this.#requireWorld(id);
    if (patch.name !== undefined && !patch.name) throw new Error('세계관 이름을 입력해야 합니다.');
    Object.assign(world, structuredClone(patch));
    return structuredClone(world);
  }

  async setPersonaWorld(personaId: string, worldId: string | null): Promise<Persona> {
    const persona = this.#personas.get(personaId);
    if (!persona) throw new Error('인물을 찾을 수 없습니다.');
    if (worldId !== null) this.#requireWorld(worldId);
    persona.world_id = worldId;
    return structuredClone(persona);
  }

  async setKnowledgeWorld(itemId: string, worldId: string | null): Promise<KnowledgeItem> {
    const item = this.#knowledge.find((row) => row.id === itemId);
    if (!item) throw new Error('지식을 찾을 수 없습니다.');
    if (worldId !== null) this.#requireWorld(worldId);
    item.world_id = worldId;
    return structuredClone(item);
  }

  async setRoomWorld(roomId: string, worldId: string | null): Promise<Room> {
    const room = this.#requireRoom(roomId);
    if (worldId !== null) this.#requireWorld(worldId);
    room.world_id = worldId;
    return structuredClone(room);
  }

  async updateRoomSetting(roomId: string, setting: string): Promise<Room> {
    const room = this.#requireRoom(roomId);
    room.setting = setting;
    return structuredClone(room);
  }

  async linkAppRoom(roomId: string, appRoomId: string | null): Promise<Room> {
    const room = this.#requireRoom(roomId);
    if (
      appRoomId !== null &&
      [...this.#rooms.values()].some((row) => row.id !== roomId && row.app_room_id === appRoomId)
    ) {
      throw new Error('이 앱 방은 이미 다른 대화방에 연결되어 있습니다.');
    }
    room.app_room_id = appRoomId;
    return structuredClone(room);
  }

  async getRoomByAppRoomId(appRoomId: string): Promise<Room | undefined> {
    return structuredClone([...this.#rooms.values()].find((row) => row.app_room_id === appRoomId));
  }

  async advanceSyncedSequence(roomId: string, expected: bigint, next: bigint): Promise<Room> {
    const room = this.#requireRoom(roomId);
    if (next <= expected) throw new Error('동기화 위치는 앞으로만 옮길 수 있습니다.');
    if (room.last_synced_sequence !== expected) {
      throw new Error('다른 작업이 먼저 동기화했습니다. 다시 읽고 진행해 주세요.');
    }
    room.last_synced_sequence = next;
    return structuredClone(room);
  }

  async updateSceneState(
    roomId: string,
    participantId: string,
    state: SceneState,
  ): Promise<RoomParticipant> {
    const participant = this.#requireParticipant(roomId, participantId);
    participant.scene_state = validateSceneState(state);
    return structuredClone(participant);
  }

  async renameUserParticipant(
    roomId: string,
    participantId: string,
    name: string,
  ): Promise<RoomParticipant> {
    const participant = this.#requireParticipant(roomId, participantId);
    if (participant.persona_id !== null) throw new Error('NPC 참여자의 이름은 고칠 수 없습니다.');
    if (!name.trim()) throw new Error('이름을 입력해야 합니다.');
    participant.user_name = name.trim();
    return structuredClone(participant);
  }

  async getMessageByAppMessageId(appMessageId: string): Promise<Message | undefined> {
    return structuredClone(
      [...this.#messages.values()].find((row) => row.app_message_id === appMessageId),
    );
  }

  async listGenerationLines(generationId: string): Promise<Message[]> {
    return structuredClone(
      [...this.#messages.values()]
        .filter((row) => row.generation_id === generationId)
        .sort((a, b) => (a.line_index ?? 0) - (b.line_index ?? 0)),
    );
  }

  async linkAppCharacter(personaId: string, appCharacterId: string): Promise<AppCharacter> {
    if (!this.#personas.has(personaId)) throw new Error('인물을 찾을 수 없습니다.');
    const taken = [...this.#appCharacters.values()].find(
      (row) => row.app_character_id === appCharacterId && row.persona_id !== personaId,
    );
    if (taken) throw new Error('이 앱 캐릭터는 이미 다른 인물에 연결되어 있습니다.');
    const link: AppCharacter = {
      persona_id: personaId,
      app_character_id: appCharacterId,
      created_at: this.#appCharacters.get(personaId)?.created_at ?? this.now().toISOString(),
    };
    this.#appCharacters.set(personaId, link);
    return structuredClone(link);
  }

  async listAppCharacters(): Promise<AppCharacter[]> {
    return structuredClone([...this.#appCharacters.values()]);
  }

  async addDirective(input: NewDirective): Promise<Directive> {
    this.#requireRoom(input.room_id);
    if (!input.author || !input.content) throw new Error('지시한 사람과 내용을 입력해야 합니다.');
    const personaId = input.persona_id ?? null;
    if (personaId !== null && !this.#personas.has(personaId)) {
      throw new Error('인물을 찾을 수 없습니다.');
    }
    const directive: Directive = {
      id: randomUUID(),
      room_id: input.room_id,
      persona_id: personaId,
      author: input.author,
      content: input.content,
      created_at: this.now().toISOString(),
      resolved_at: null,
    };
    this.#directives.set(directive.id, directive);
    return structuredClone(directive);
  }

  async listDirectives(
    roomId: string,
    { includeResolved = false }: { includeResolved?: boolean } = {},
  ): Promise<Directive[]> {
    return structuredClone(
      [...this.#directives.values()].filter(
        (row) => row.room_id === roomId && (includeResolved || row.resolved_at === null),
      ),
    );
  }

  async resolveDirective(id: string): Promise<Directive> {
    const directive = this.#directives.get(id);
    if (!directive) throw new Error('지시를 찾을 수 없습니다.');
    directive.resolved_at ??= this.now().toISOString();
    return structuredClone(directive);
  }

  #requireRoom(roomId: string): Room {
    const room = this.#rooms.get(roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    return room;
  }

  #requireWorld(worldId: string): World {
    const world = this.#worlds.get(worldId);
    if (!world) throw new Error('세계관을 찾을 수 없습니다.');
    return world;
  }

  #validateMessageLinks(input: NewMessage): void {
    if (
      input.app_message_id != null &&
      [...this.#messages.values()].some((row) => row.app_message_id === input.app_message_id)
    ) {
      throw new Error('이미 복사한 앱 메시지입니다.');
    }
    if (input.line_index != null) {
      if (!Number.isInteger(input.line_index) || input.line_index < 0) {
        throw new Error('줄 번호는 0 이상 정수여야 합니다.');
      }
      if (input.generation_id == null) throw new Error('줄 번호에는 생성 기록이 있어야 합니다.');
    }
    if (
      input.generation_id != null &&
      ![...this.#generations.values()].some((row) => row.id === input.generation_id)
    ) {
      throw new Error('생성 기록을 찾을 수 없습니다.');
    }
  }

  #requireOpenRoom(roomId: string): void {
    const room = this.#rooms.get(roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    if (room.closed_at !== null) throw new Error('이미 닫힌 대화방입니다.');
  }

  #requireParticipant(roomId: string, participantId: string): RoomParticipant {
    const participant = this.#participants.get(participantId);
    if (!participant || participant.room_id !== roomId) {
      throw new Error('이 대화방의 참여자를 찾을 수 없습니다.');
    }
    return participant;
  }

  #requireMessageAuthor(input: NewMessage): RoomParticipant {
    this.#requireOpenRoom(input.room_id);
    const participant = this.#requireParticipant(input.room_id, input.participant_id);
    if (participant.left_at !== null) throw new Error('이미 대화방을 나간 참여자입니다.');
    return participant;
  }

  #newMessage(input: NewMessage, createdAt: string): Message {
    return {
      room_id: input.room_id,
      participant_id: input.participant_id,
      content: input.content,
      app_message_id: input.app_message_id ?? null,
      app_sequence_no: input.app_sequence_no ?? null,
      generation_id: input.generation_id ?? null,
      line_index: input.line_index ?? null,
      id: this.#nextMessageId,
      created_at: createdAt,
    };
  }

  #insertMessage(message: Message): void {
    this.#roomMessages.get(message.room_id)?.push(message);
    this.#messages.set(message.id, message);
    this.#nextMessageId += 1n;
  }

  #validateGeneration(input: GeneratedTurn): void {
    const { generation, snapshot } = input;
    if (!/^[0-9a-f]{64}$/.test(snapshot.sha256))
      throw new Error('프롬프트 해시 형식이 올바르지 않습니다.');
    if (
      !Number.isInteger(generation.latency_ms) ||
      generation.latency_ms < 0 ||
      generation.latency_ms > 2_147_483_647 ||
      !['stop', 'length', 'other'].includes(generation.finish_reason)
    ) {
      throw new Error('생성 소요 시간 또는 종료 사유가 올바르지 않습니다.');
    }
  }

  #newRating(input: NewRating, createdAt: string): Rating {
    if (input.verdict !== 'good' && input.verdict !== 'bad') {
      throw new Error('평가는 good 또는 bad여야 합니다.');
    }
    if (input.cause != null && !ratingCauses.includes(input.cause)) {
      throw new Error('평가 원인은 format, habit, persona, fact, flow 중 하나여야 합니다.');
    }
    return {
      message_id: input.message_id,
      verdict: input.verdict,
      reason: input.reason ?? '',
      rater: input.rater ?? '',
      cause: input.cause ?? null,
      id: randomUUID(),
      created_at: createdAt,
    };
  }
}

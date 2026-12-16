import type { ChatResponse } from '../llm/types.js';
import type { Memory, MemoryProgress, SaveMemories } from '../memory/types.js';
import type { PersonaProfile, SceneState } from '../persona/types.js';

// PostgreSQL bigint을 정밀도 손실 없이 저장한다.
export type MessageId = bigint;

/** 세계관 그룹 (D-025). */
export interface World {
  id: string;
  slug: string;
  name: string;
  description: string;
  wiki_source: Record<string, unknown> | null;
  created_at: string;
}

export interface Persona {
  id: string;
  slug: string;
  current_version_id: string | null;
  world_id: string | null;
  created_at: string;
  archived_at: string | null;
}

export interface PersonaVersion {
  id: string;
  persona_id: string;
  version: number;
  profile: PersonaProfile;
  created_at: string;
}

export interface KnowledgeItem {
  id: string;
  title: string;
  content: string;
  kind: 'fact' | 'event';
  visibility: 'public' | 'region' | 'affiliation' | 'private';
  scope: string[];
  starts_at: string | null;
  ends_at: string | null;
  world_id: string | null;
  created_at: string;
}

export interface Room {
  id: string;
  title: string;
  setting: string;
  world_id: string | null;
  /** 연결된 역극 앱 방 (D-026). */
  app_room_id: string | null;
  /** 앱 메시지를 어디까지 복사했는지 (앱 `messages.sequence_no`). */
  last_synced_sequence: bigint;
  created_at: string;
  closed_at: string | null;
}

export type ParticipantIdentity =
  | { persona_id: string; user_name: null }
  | {
      persona_id: null;
      user_name: string;
    };

export interface ParticipantAppLink {
  app_user_id?: string | null;
  app_character_id?: string | null;
}

export type RoomParticipant = ParticipantIdentity & {
  id: string;
  room_id: string;
  app_user_id: string | null;
  app_character_id: string | null;
  scene_state: SceneState;
  joined_at: string;
  left_at: string | null;
};

export type DialogueParticipant =
  | (RoomParticipant & { persona_id: string; persona: { slug: string; version: PersonaVersion } })
  | (RoomParticipant & { persona_id: null; persona: null });

export interface Message {
  id: MessageId;
  room_id: string;
  participant_id: string;
  content: string;
  app_message_id: string | null;
  app_sequence_no: bigint | null;
  /** 이 줄을 만든 차례의 생성 기록. 사람 발화는 null. */
  generation_id: string | null;
  line_index: number | null;
  created_at: string;
}

export interface PromptSnapshot {
  id: string;
  sha256: string;
  content: string;
  created_at: string;
}

export interface Generation {
  id: string;
  message_id: MessageId;
  persona_version_id: string;
  prompt_snapshot_id: string;
  history_message_ids: MessageId[];
  memory_ids: string[];
  prompt_format: string;
  provider: string;
  model: string;
  options: ChatResponse['options'];
  finish_reason: ChatResponse['finishReason'];
  usage: NonNullable<ChatResponse['usage']> | null;
  latency_ms: number;
  raw_content: string | null;
  prompt_version: string;
  /** 숨은 연출 메모 (D-020 장치 2). */
  scene_note: string | null;
  /** 코드가 정한 줄 수 (D-024). */
  planned_lines: number | null;
  created_at: string;
}

export type RatingCause = 'format' | 'habit' | 'persona' | 'fact' | 'flow';
export const ratingCauses: readonly RatingCause[] = ['format', 'habit', 'persona', 'fact', 'flow'];

export interface Rating {
  id: string;
  message_id: MessageId;
  verdict: 'good' | 'bad';
  reason: string;
  rater: string;
  cause: RatingCause | null;
  created_at: string;
}

export interface AppCharacter {
  persona_id: string;
  app_character_id: string;
  created_at: string;
}

/** 장면 밖 지시 (D-021 4). 채팅에 나오지 않는다. */
export interface Directive {
  id: string;
  room_id: string;
  /** null이면 방 전체에 대한 지시. */
  persona_id: string | null;
  author: string;
  content: string;
  created_at: string;
  resolved_at: string | null;
}

export type NewWorld = Pick<World, 'slug' | 'name'> &
  Partial<Pick<World, 'description' | 'wiki_source'>>;
export type WorldPatch = Partial<Pick<World, 'name' | 'description' | 'wiki_source'>>;
export type NewMessage = Pick<Message, 'room_id' | 'participant_id' | 'content'> &
  Partial<Pick<Message, 'app_message_id' | 'app_sequence_no' | 'generation_id' | 'line_index'>>;
export type NewRating = Pick<Rating, 'message_id' | 'verdict'> &
  Partial<Pick<Rating, 'reason' | 'rater' | 'cause'>>;
export type NewKnowledgeItem = Pick<KnowledgeItem, 'title' | 'content' | 'kind' | 'visibility'> &
  Partial<Pick<KnowledgeItem, 'scope' | 'starts_at' | 'ends_at' | 'world_id'>>;
export type NewDirective = Pick<Directive, 'room_id' | 'author' | 'content'> &
  Partial<Pick<Directive, 'persona_id'>>;

export interface GeneratedTurn {
  /** 차례의 첫 줄. 생성 기록과 함께 저장되고 line_index 0이 붙는다. */
  message: Omit<NewMessage, 'generation_id' | 'line_index'>;
  snapshot: Pick<PromptSnapshot, 'content' | 'sha256'>;
  generation: Omit<
    Generation,
    | 'id'
    | 'message_id'
    | 'prompt_snapshot_id'
    | 'created_at'
    | 'prompt_version'
    | 'scene_note'
    | 'planned_lines'
  > &
    Partial<Pick<Generation, 'prompt_version' | 'scene_note' | 'planned_lines'>>;
  expectedLastMessageId: MessageId | null;
  rating?: Omit<NewRating, 'message_id'>;
}

export interface SavedTurn {
  message: Message;
  snapshot: PromptSnapshot;
  generation: Generation;
  rating: Rating | null;
}

export interface NpcStore {
  savePersonaVersion(slug: string, profile: PersonaProfile): Promise<PersonaVersion>;
  listPersonas(): Promise<Persona[]>;
  getPersonaVersion(id: string): Promise<PersonaVersion | undefined>;
  addKnowledgeItem(input: NewKnowledgeItem): Promise<KnowledgeItem>;
  listKnowledgeItems(): Promise<KnowledgeItem[]>;
  createRoom(title: string, setting?: string): Promise<Room>;
  getRoom(id: string): Promise<Room | undefined>;
  listRooms(): Promise<Room[]>;
  addParticipant(
    roomId: string,
    identity: ParticipantIdentity,
    app?: ParticipantAppLink,
  ): Promise<RoomParticipant>;
  leaveParticipant(roomId: string, participantId: string): Promise<RoomParticipant>;
  /** 나간 참여자를 포함하며 참여 순서대로 반환한다. */
  listParticipants(roomId: string): Promise<DialogueParticipant[]>;
  addMessage(input: NewMessage): Promise<Message>;
  /** ID 오름차순으로 반환한다. */
  listMessages(roomId: string, options?: { afterId?: MessageId }): Promise<Message[]>;
  /** 마지막 발화가 그대로인 경우에만 스냅샷, 발화, 생성 로그 및 선택적 평가를 함께 저장한다. */
  saveGeneratedTurn(input: GeneratedTurn): Promise<SavedTurn>;
  getGeneration(messageId: MessageId): Promise<Generation | undefined>;
  getPromptSnapshot(id: string): Promise<PromptSnapshot | undefined>;
  addRating(input: NewRating): Promise<Rating>;
  listRatings(messageId: MessageId): Promise<Rating[]>;
  /** 보관한 기억을 포함한다. */
  listMemories(personaId: string): Promise<Memory[]>;
  getMemoryProgress(roomId: string, personaId: string): Promise<MemoryProgress | undefined>;
  saveMemories(input: SaveMemories): Promise<Memory[]>;
  archiveMemory(id: string): Promise<void>;

  // D-026: 세계관 그룹과 역극 앱 연결
  createWorld(input: NewWorld): Promise<World>;
  listWorlds(): Promise<World[]>;
  updateWorld(id: string, patch: WorldPatch): Promise<World>;
  setPersonaWorld(personaId: string, worldId: string | null): Promise<Persona>;
  setKnowledgeWorld(itemId: string, worldId: string | null): Promise<KnowledgeItem>;
  setRoomWorld(roomId: string, worldId: string | null): Promise<Room>;
  /** 방 설정(세계선·달라진 말투·상황, D-025 4). */
  updateRoomSetting(roomId: string, setting: string): Promise<Room>;
  /** 한 앱 방은 NPC 방 하나에만 연결된다. null이면 연결을 끊는다. */
  linkAppRoom(roomId: string, appRoomId: string | null): Promise<Room>;
  getRoomByAppRoomId(appRoomId: string): Promise<Room | undefined>;
  /** 현재 값이 expected일 때만 next로 바꾼다. next는 expected보다 커야 한다. */
  advanceSyncedSequence(roomId: string, expected: bigint, next: bigint): Promise<Room>;
  updateSceneState(
    roomId: string,
    participantId: string,
    state: SceneState,
  ): Promise<RoomParticipant>;
  /** 사람 참여자(persona 없음)의 표시 이름을 고친다. 앱 캐릭터 이름을 나중에 읽게 됐을 때 쓴다. */
  renameUserParticipant(
    roomId: string,
    participantId: string,
    name: string,
  ): Promise<RoomParticipant>;
  getMessageByAppMessageId(appMessageId: string): Promise<Message | undefined>;
  /** 한 차례의 줄을 line_index 순서로 반환한다. */
  listGenerationLines(generationId: string): Promise<Message[]>;
  linkAppCharacter(personaId: string, appCharacterId: string): Promise<AppCharacter>;
  listAppCharacters(): Promise<AppCharacter[]>;
  addDirective(input: NewDirective): Promise<Directive>;
  /** 만든 순서대로. 기본은 해결되지 않은 지시만. */
  listDirectives(roomId: string, options?: { includeResolved?: boolean }): Promise<Directive[]>;
  resolveDirective(id: string): Promise<Directive>;
}

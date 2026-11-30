import type { ChatResponse } from '../llm/types.js';
import type { Memory, MemoryProgress, SaveMemories } from '../memory/types.js';
import type { PersonaProfile } from '../persona/types.js';

// PostgreSQL bigint을 정밀도 손실 없이 저장한다.
export type MessageId = bigint;

export interface Persona {
  id: string;
  slug: string;
  current_version_id: string | null;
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
  created_at: string;
}

export interface Room {
  id: string;
  title: string;
  setting: string;
  created_at: string;
  closed_at: string | null;
}

export type ParticipantIdentity =
  | { persona_id: string; user_name: null }
  | {
      persona_id: null;
      user_name: string;
    };

export type RoomParticipant = ParticipantIdentity & {
  id: string;
  room_id: string;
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
  created_at: string;
}

export interface Rating {
  id: string;
  message_id: MessageId;
  verdict: 'good' | 'bad';
  reason: string;
  created_at: string;
}

export type NewMessage = Pick<Message, 'room_id' | 'participant_id' | 'content'>;
export type NewRating = Pick<Rating, 'message_id' | 'verdict'> & { reason?: string };
export type NewKnowledgeItem = Pick<KnowledgeItem, 'title' | 'content' | 'kind' | 'visibility'> &
  Partial<Pick<KnowledgeItem, 'scope' | 'starts_at' | 'ends_at'>>;

export interface GeneratedTurn {
  message: NewMessage;
  snapshot: Pick<PromptSnapshot, 'content' | 'sha256'>;
  generation: Omit<Generation, 'id' | 'message_id' | 'prompt_snapshot_id' | 'created_at'>;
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
  addParticipant(roomId: string, identity: ParticipantIdentity): Promise<RoomParticipant>;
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
}

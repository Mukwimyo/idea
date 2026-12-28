import type { Memory } from '../../src/memory/types.js';
import type { PersonaProfile } from '../../src/persona/types.js';
import type { Room } from '../../src/store/types.js';

export type PersonaCard = Pick<PersonaProfile, 'name' | 'summary' | 'region' | 'affiliations'> & {
  slug: string;
  version: number;
};

export interface Relationship {
  slug: string;
  name: string | null;
  description: string;
}

export type Profile = Omit<PersonaProfile, 'relationships'> & {
  slug: string;
  version: number;
  updated_at: string;
  relationships: Relationship[];
  received_relationships: Relationship[];
  rooms: Room[];
  memories: Pick<Memory, 'content' | 'about' | 'room_id' | 'created_at'>[];
};

export interface RelationNode {
  slug: string;
  name: string;
}

export interface RelationEdge {
  from: string;
  to: string;
  description: string;
  missing?: true;
}

export interface Relations {
  nodes: RelationNode[];
  edges: RelationEdge[];
}

export type RoomCard = Room & { participants: string[] };

export interface Participant {
  name: string;
  slug?: string;
  joined_at: string;
  left_at: string | null;
}

export type RoomDetail = Room & { participants: Participant[] };

export interface Message {
  id: string;
  speaker: string;
  slug?: string;
  content: string;
  created_at: string;
}

export async function getApi<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/${path}`, { signal, cache: 'no-store' });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? '요청을 처리할 수 없습니다.');
  }
  return (await response.json()) as T;
}

export async function postApi<T>(path: string, body: unknown = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(result?.error ?? '요청을 처리할 수 없습니다.');
  return result as T;
}

export interface AppRoomRow {
  id: string;
  name: string;
  show_typing_indicator: boolean;
  npc_room_id: string | null;
}

export interface World {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface CastMember {
  participant_id: string;
  slug: string;
  name: string;
  scene_state: { mood?: string; fatigue?: number; reveal_stage?: number; note?: string };
}

export interface LineProblem {
  kind: string;
  index: number;
  detail: string;
}

export type TurnSummary =
  | { state: 'idle' }
  | { state: 'preparing'; startedAt: string }
  | { state: 'failed'; finishedAt: string; error: string }
  | { state: 'discarded'; finishedAt: string; reason: string }
  | {
      state: 'posting' | 'done';
      at: string;
      speaker: string;
      lines: string[];
      planned_lines: number;
      prompt_version: string | null;
      scene_note: string | null;
      state_suggestion: CastMember['scene_state'] | null;
      problems: LineProblem[];
      attempts: number;
      posted?: number;
      stopped?: { reason: string; atIndex: number } | null;
    };

export type AutoPhase =
  | { phase: 'off' }
  | { phase: 'idle' }
  | { phase: 'typing' }
  | { phase: 'quiet'; remaining_ms: number; called: boolean }
  | { phase: 'turn' }
  | { phase: 'limited'; reason: string }
  | { phase: 'error'; reason: string };

export interface AutoStatus {
  on: boolean;
  state: AutoPhase;
  turns_last_hour: number;
  last_error: string | null;
}

export interface TimingStats {
  count: number;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  early_called: number | null;
  early_other: number | null;
}

export interface RoomControl {
  room: {
    id: string;
    title: string;
    setting: string;
    world_id: string | null;
    app_room_id: string | null;
  };
  cast: CastMember[];
  turn: TurnSummary | null;
  auto: AutoStatus | null;
  features: { app: boolean; turn: boolean; auto: boolean; candidates: boolean };
}

export interface CandidateSet {
  id: string;
  created_at: string;
  note: string | null;
  candidates: { stance: string; lines: string[]; scene_note: string | null }[];
}

export interface CandidateView {
  state: 'empty' | 'generating' | 'ready' | 'failed';
  error: string | null;
  sets: CandidateSet[];
  used: { set_id: string; index: number } | null;
  stale: boolean;
}

export interface PickStats {
  sets: number;
  picked: number;
  edited: number;
}

export interface Directive {
  id: string;
  persona_id: string | null;
  author: string;
  content: string;
  created_at: string;
  resolved_at: string | null;
}

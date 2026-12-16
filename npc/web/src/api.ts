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

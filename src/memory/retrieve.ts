import type { MemoryConfig } from '../config.js';
import { formatKnowledgeItem, isKnowledgeVisible } from '../knowledge/filter.js';
import type { PersonaProfile } from '../persona/types.js';
import type { KnowledgeItem, Message, MessageId } from '../store/types.js';
import { bigramJaccard, cosineSimilarity, isUsableVector } from './similarity.js';
import { compareTimestamps } from './timestamp.js';
import type { Memory } from './types.js';

const queryMessages = 3;
const minRelevance = 0.1;
const hourMs = 60 * 60 * 1000;

export type MemoryCandidate =
  | (Memory & { source: 'memory' })
  | {
      source: 'event';
      id: string;
      content: string;
      created_at: string;
      importance: 3;
      about: string[];
    };

export function memoryQuery(history: readonly Message[], setting: string): string {
  return history.length
    ? history
        .slice(-queryMessages)
        .map(({ content }) => content)
        .join('\n')
    : setting;
}

export function buildMemoryCandidates(input: {
  memories: readonly Memory[];
  items: readonly KnowledgeItem[];
  persona: { slug: string; profile: Pick<PersonaProfile, 'region' | 'affiliations'> };
  roomId: string;
  oldestHistoryId: MessageId | undefined;
  now: Date;
}): MemoryCandidate[] {
  const { memories, items, persona, roomId, oldestHistoryId, now } = input;
  const candidates: MemoryCandidate[] = [];
  for (const memory of memories) {
    if (memory.archived_at !== null) continue;
    if (
      memory.room_id === roomId &&
      memory.last_message_id !== null &&
      oldestHistoryId !== undefined &&
      memory.last_message_id >= oldestHistoryId
    )
      continue;
    candidates.push({ ...memory, source: 'memory' });
  }
  for (const item of items) {
    if (
      item.kind === 'event' &&
      item.ends_at !== null &&
      compareTimestamps(item.ends_at, now.toISOString()) <= 0 &&
      isKnowledgeVisible(item, persona.slug, persona.profile)
    ) {
      candidates.push({
        source: 'event',
        id: item.id,
        content: formatKnowledgeItem(item).slice(2),
        created_at: item.ends_at,
        importance: 3,
        about: [],
      });
    }
  }
  return candidates;
}

export function hasMemoryEmbedding(
  candidate: MemoryCandidate,
  model: string,
): candidate is Memory & { source: 'memory'; embedding: number[] } {
  return (
    model !== '' &&
    candidate.source === 'memory' &&
    candidate.embedding_model === model &&
    isUsableVector(candidate.embedding)
  );
}

export function formatMemoryLine(memory: MemoryCandidate, now: Date): string {
  const days = Math.floor(
    Math.max(0, now.getTime() - Date.parse(memory.created_at)) / (24 * hourMs),
  );
  const age = days === 0 ? '오늘' : days === 1 ? '어제' : days > 30 ? '오래전' : `${days}일 전`;
  return `- ${age} ${memory.content}`;
}

export function compareMemoryAge(a: MemoryCandidate, b: MemoryCandidate): number {
  return compareTimestamps(a.created_at, b.created_at);
}

export function scoreMemories(input: {
  candidates: readonly MemoryCandidate[];
  query: string;
  queryVector?: readonly number[];
  embeddingModel: string;
  people: ReadonlySet<string>;
  now: Date;
  halfLifeHours: number;
}): { candidate: MemoryCandidate; relevance: number; score: number }[] {
  const { candidates, query, queryVector, embeddingModel, people, now, halfLifeHours } = input;
  const related = candidates.map((candidate) => ({
    candidate,
    relevance:
      isUsableVector(queryVector) &&
      hasMemoryEmbedding(candidate, embeddingModel) &&
      queryVector.length === candidate.embedding.length
        ? cosineSimilarity(queryVector, candidate.embedding)
        : bigramJaccard(query, candidate.content),
  }));
  let min = Infinity;
  let max = -Infinity;
  for (const { relevance } of related) {
    min = Math.min(min, relevance);
    max = Math.max(max, relevance);
  }
  return related.map(({ candidate, relevance }) => {
    const normalized = max > min ? (relevance - min) / (max - min) : 0;
    const elapsedHours = Math.max(0, now.getTime() - Date.parse(candidate.created_at)) / hourMs;
    const recency = 0.5 ** (elapsedHours / halfLifeHours);
    const importance = (candidate.importance - 1) / 4;
    const bonus = candidate.about.some((id) => people.has(id)) ? 0.3 : 0;
    return { candidate, relevance, score: normalized + 0.5 * recency + 0.5 * importance + bonus };
  });
}

export function selectMemories(
  input: Parameters<typeof scoreMemories>[0],
  limits: Pick<MemoryConfig, 'charBudget' | 'maxItems'>,
): MemoryCandidate[] {
  const ranked = scoreMemories(input)
    .filter(({ relevance }) => relevance >= minRelevance)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareMemoryAge(b.candidate, a.candidate) ||
        (a.candidate.id < b.candidate.id ? -1 : Number(a.candidate.id > b.candidate.id)),
    );
  const selected: MemoryCandidate[] = [];
  let remaining = limits.charBudget;
  for (const { candidate } of ranked) {
    if (selected.length >= limits.maxItems) break;
    const length = formatMemoryLine(candidate, input.now).length + Number(selected.length > 0);
    if (length > remaining) continue;
    selected.push(candidate);
    remaining -= length;
  }
  return selected;
}

import type { MemoryConfig } from '../config.js';
import { formatKnowledgeItem, isKnowledgeVisible } from '../knowledge/filter.js';
import type { PersonaProfile } from '../persona/types.js';
import type { KnowledgeItem, Message, MessageId } from '../store/types.js';
import { bigramJaccard, cosineSimilarity, isUsableVector } from './similarity.js';
import { calendarDayMs, seoulCalendarDay } from './summarize.js';
import { compareTimestamps } from './timestamp.js';
import type { Memory } from './types.js';

const queryMessages = 3;
export const minMemoryRelevance = { cosine: 0.5, bigram: 0.1 };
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

function nearestDate(month: number, day: number, reference: Date): number {
  const year = reference.getUTCFullYear();
  const yearRange = month === 2 && day === 29 ? 4 : 1;
  let nearest = NaN;
  let distance = Infinity;
  for (let candidateYear = year - yearRange; candidateYear <= year + yearRange; candidateYear++) {
    const candidate = new Date(Date.UTC(candidateYear, month - 1, day));
    if (candidate.getUTCMonth() + 1 !== month || candidate.getUTCDate() !== day) continue;
    const difference = Math.abs(candidate.getTime() - reference.getTime());
    if (difference < distance) {
      nearest = candidate.getTime();
      distance = difference;
    }
  }
  return nearest;
}

const relativeDates = ['그제', '어제', '오늘', '내일', '모레'];

export function formatMemoryLine(memory: MemoryCandidate, now: Date): string {
  const today = seoulCalendarDay(now).getTime();
  const created = seoulCalendarDay(new Date(memory.created_at));
  const days = Math.max(0, (today - created.getTime()) / calendarDayMs);
  const age = days === 0 ? '오늘' : days === 1 ? '어제' : days > 30 ? '오래전' : `${days}일 전`;
  const content = memory.content.replace(/(?<!\d)(\d{1,2})월 (\d{1,2})일/g, (date, month, day) => {
    const offset = (nearestDate(Number(month), Number(day), created) - today) / calendarDayMs;
    const relative = relativeDates[offset + 2];
    return relative ? `${relative}(${date})` : date;
  });
  return `- ${content} (${age} 대화에서)`;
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
}): {
  candidate: MemoryCandidate;
  relevance: number;
  method: 'cosine' | 'bigram';
  score: number;
}[] {
  const { candidates, query, queryVector, embeddingModel, people, now, halfLifeHours } = input;
  const related = candidates.map((candidate) => {
    if (
      isUsableVector(queryVector) &&
      hasMemoryEmbedding(candidate, embeddingModel) &&
      queryVector.length === candidate.embedding.length
    ) {
      return {
        candidate,
        relevance: cosineSimilarity(queryVector, candidate.embedding),
        method: 'cosine' as const,
      };
    }
    return {
      candidate,
      relevance: bigramJaccard(query, candidate.content),
      method: 'bigram' as const,
    };
  });
  let min = Infinity;
  let max = -Infinity;
  for (const { relevance } of related) {
    min = Math.min(min, relevance);
    max = Math.max(max, relevance);
  }
  return related.map(({ candidate, relevance, method }) => {
    const normalized = max > min ? (relevance - min) / (max - min) : 0;
    const elapsedHours = Math.max(0, now.getTime() - Date.parse(candidate.created_at)) / hourMs;
    const recency = 0.5 ** (elapsedHours / halfLifeHours);
    const bonus = candidate.about.some((id) => people.has(id)) ? 0.3 : 0;
    return { candidate, relevance, method, score: normalized + 0.5 * recency + bonus };
  });
}

export function selectMemories(
  input: Parameters<typeof scoreMemories>[0],
  limits: Pick<MemoryConfig, 'charBudget' | 'maxItems'>,
): MemoryCandidate[] {
  const ranked = scoreMemories(input)
    .filter(({ relevance, method }) => relevance >= minMemoryRelevance[method])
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

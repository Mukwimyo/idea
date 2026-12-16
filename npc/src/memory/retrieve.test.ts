import { describe, expect, it } from 'vitest';
import type { KnowledgeItem, Message } from '../store/types.js';
import {
  buildMemoryCandidates,
  formatMemoryLine,
  memoryQuery,
  scoreMemories,
  selectMemories,
} from './retrieve.js';
import type { MemoryCandidate } from './retrieve.js';
import { bigramJaccard, cosineSimilarity } from './similarity.js';

const now = new Date('2026-11-30T12:00:00Z');
const yesterday = '2026-11-29T12:00:00Z';
const memory = {
  id: 'memory',
  source: 'memory',
  room_id: 'room',
  persona_id: 'npc',
  kind: 'episode',
  content: '지도 약속',
  importance: 3,
  about: [],
  first_message_id: 1n,
  last_message_id: 3n,
  embedding: null,
  embedding_model: null,
  model: 'chat',
  prompt_format: 'm1',
  created_at: yesterday,
  archived_at: null,
} satisfies MemoryCandidate;
const event = {
  id: 'event',
  title: '지도 전시',
  content: '광장에서 열렸다',
  kind: 'event',
  visibility: 'private',
  scope: ['hejin'],
  starts_at: null,
  ends_at: now.toISOString(),
  world_id: null,
  created_at: yesterday,
} satisfies KnowledgeItem;
const search = {
  query: '지도 약속',
  embeddingModel: 'bge-m3',
  now,
  halfLifeHours: 72,
  people: new Set(['손님']),
};

describe('기억 검색', () => {
  it('최근 세 실제 발화를 검색어로 사용하고 발화가 없으면 상황을 쓴다', () => {
    const history = ['먼저', '지도', '약속', '내일'].map((content): Message => ({
      id: 1n,
      content,
      room_id: 'room',
      participant_id: 'user',
      app_message_id: null,
      app_sequence_no: null,
      generation_id: null,
      line_index: null,
      created_at: yesterday,
    }));
    expect(memoryQuery(history, '상황')).toBe('지도\n약속\n내일');
    expect(memoryQuery([], '상황')).toBe('상황');
  });

  it('보관한 기억과 겹치는 방 기억은 제외하고, 공개 범위에 드는 종료 이벤트를 포함한다', () => {
    const candidates = buildMemoryCandidates({
      memories: [
        memory,
        { ...memory, id: 'earlier', last_message_id: 2n },
        { ...memory, id: 'other-room', room_id: 'different' },
        { ...memory, id: 'archived', archived_at: yesterday },
      ],
      items: [
        event,
        { ...event, id: 'outside', scope: ['mora'] },
        { ...event, id: 'ongoing', ends_at: null },
        { ...event, id: 'fact', kind: 'fact' },
      ],
      persona: { slug: 'hejin', profile: { region: '항구', affiliations: [] } },
      roomId: 'room',
      oldestHistoryId: 3n,
      now,
    });
    expect(candidates.map(({ id }) => id)).toEqual(['earlier', 'other-room', 'event']);
    expect(candidates.at(-1)).toMatchObject({
      source: 'event',
      created_at: now.toISOString(),
      importance: 3,
      content: '지도 전시: 광장에서 열렸다',
    });
  });

  it('정규화 관련도, 반감기, 동석 보너스를 합산하고 기존 중요도는 무시한다', () => {
    const candidates: MemoryCandidate[] = [
      {
        ...memory,
        embedding: [1, 0],
        embedding_model: 'bge-m3',
        about: ['손님', '다른 손님'],
        created_at: '2026-11-27T12:00:00Z',
        importance: 5,
      },
      {
        ...memory,
        id: 'other',
        embedding: [0, 1],
        embedding_model: 'bge-m3',
        created_at: now.toISOString(),
        importance: 1,
      },
    ];
    const scores = scoreMemories({ ...search, candidates, queryVector: [1, 0] });
    expect(scores.map(({ relevance }) => relevance)).toEqual([1, 0]);
    expect(scores[0]?.score).toBeCloseTo(1.55);
    expect(scores[1]?.score).toBeCloseTo(0.5);
    expect(
      scoreMemories({
        ...search,
        candidates: candidates.map((candidate) => ({ ...candidate, importance: 3 })),
        queryVector: [1, 0],
      }).map(({ score }) => score),
    ).toEqual(scores.map(({ score }) => score));
  });

  it('코사인은 0.5, bigram은 0.1 이상인 후보만 선택한다', () => {
    const candidates = [
      { ...memory, id: 'cosine-at', embedding: [1, 1, 1, 1], embedding_model: 'bge-m3' },
      {
        ...memory,
        id: 'cosine-below',
        content: 'abcdefghijk',
        embedding: [1, 2, 0, 0],
        embedding_model: 'bge-m3',
      },
      { ...memory, id: 'bigram-at', content: 'ab' },
      { ...memory, id: 'bigram-below', content: 'abz' },
    ];
    const selected = selectMemories(
      { ...search, candidates, query: 'abcdefghijk', queryVector: [1, 0, 0, 0] },
      { charBudget: 1000, maxItems: 10 },
    );
    expect(selected.map(({ id }) => id)).toEqual(['cosine-at', 'bigram-at']);
  });

  it('원래 관련도와 글자·항목 한도를 적용하고 동점은 최신순·ID순으로 고른다', () => {
    const shorter = {
      ...memory,
      id: 'a',
      created_at: '2026-11-30T11:59:59.999999Z',
      embedding: [1],
      embedding_model: 'bge-m3',
    };
    const input = {
      ...search,
      queryVector: [1],
      candidates: [
        { ...shorter, id: 'long', importance: 5, content: '매우 긴 기억'.repeat(10) },
        { ...shorter, id: 'z' },
        { ...shorter, id: '0', created_at: '2026-11-30T11:59:59.999998Z' },
        { ...shorter, id: 'b' },
        shorter,
        { ...memory, id: 'unrelated', content: '다른 일', importance: 5 },
      ],
    };
    const exact = formatMemoryLine(shorter, now).length;
    expect(
      selectMemories(input, { charBudget: exact * 2 + 1, maxItems: 10 }).map(({ id }) => id),
    ).toEqual(['a', 'b']);
    expect(
      selectMemories(input, { charBudget: exact * 2 + 1, maxItems: 1 }).map(({ id }) => id),
    ).toEqual(['a']);
    expect(selectMemories(input, { charBudget: 1000, maxItems: 10 }).map(({ id }) => id)).toEqual([
      'a',
      'b',
      'long',
      'z',
      '0',
    ]);
  });

  it('모델이 다르거나 벡터가 없으면 한국어 bigram으로 비교한다', () => {
    expect(cosineSimilarity([1, 1], [1, 0])).toBeCloseTo(Math.SQRT1_2);
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
    expect(cosineSimilarity([1], [1, 0])).toBe(0);
    expect(bigramJaccard('지도', '지도 약속')).toBeCloseTo(1 / 3);
    expect(bigramJaccard('지', '지')).toBe(0);
    const scores = scoreMemories({
      ...search,
      queryVector: [1, 0],
      candidates: [
        { ...memory, embedding: [0, 1], embedding_model: 'previous' },
        { ...memory, embedding: [1], embedding_model: 'bge-m3' },
        memory,
      ],
    });
    expect(scores.map(({ relevance }) => relevance)).toEqual([1, 1, 1]);
  });
});

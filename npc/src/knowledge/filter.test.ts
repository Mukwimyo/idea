import { describe, expect, it } from 'vitest';
import type { KnowledgeItem } from '../store/types.js';
import { filterKnowledge } from './filter.js';

const now = new Date('2026-11-30T10:00:00Z');
const persona = { slug: 'mora', profile: { region: '항구', affiliations: ['경비대', '상회'] } };

function item(id: string, changes: Partial<KnowledgeItem> = {}): KnowledgeItem {
  return {
    id,
    title: id,
    content: '소식',
    kind: 'fact',
    visibility: 'public',
    scope: [],
    world_id: null,
    starts_at: null,
    ends_at: null,
    created_at: '2026-11-29T12:00:00Z',
    ...changes,
  };
}

describe('filterKnowledge', () => {
  it('공개, 지역, 소속, 인물 범위를 각각 적용한다', () => {
    const items = [
      item('01'),
      item('02', { visibility: 'region', scope: ['항구'] }),
      item('03', { visibility: 'region', scope: ['산'] }),
      item('04', { visibility: 'affiliation', scope: ['학회', '상회'] }),
      item('05', { visibility: 'affiliation', scope: ['학회'] }),
      item('06', { visibility: 'private', scope: ['mora'] }),
      item('07', { visibility: 'private', scope: ['other'] }),
    ];
    expect(filterKnowledge(items, persona, now, 1500).map(({ id }) => id)).toEqual([
      '01',
      '02',
      '04',
      '06',
    ]);
  });

  it('시작은 포함하고 종료는 제외하며 시작이 없으면 생성 시각으로 정렬한다', () => {
    const items = [
      item('future', { kind: 'event', starts_at: '2026-11-30T10:00:00.001Z' }),
      item('old'),
      item('ended', { kind: 'event', ends_at: now.toISOString() }),
      item('starting', { kind: 'event', starts_at: now.toISOString() }),
      item('ending', {
        kind: 'event',
        ends_at: '2026-11-30T10:00:00.001Z',
        created_at: '2026-11-30T09:00:00Z',
      }),
    ];
    expect(filterKnowledge(items, persona, now, 1500).map(({ id }) => id)).toEqual([
      'starting',
      'ending',
      'old',
    ]);
  });

  it('제목, 본문, 목록 기호와 줄바꿈을 포함해 최신 항목부터 한도에 맞춘다', () => {
    const items = [item('z'), item('a', { starts_at: now.toISOString() })];
    expect(filterKnowledge(items, persona, now, '- a: 소식'.length)).toEqual([items[1]]);
    expect(filterKnowledge(items, persona, now, '- a: 소식\n- z: 소식'.length)).toEqual([
      items[1],
      items[0],
    ]);
    expect(filterKnowledge(items, persona, now, 0)).toEqual([]);
    expect(items.map(({ id }) => id)).toEqual(['z', 'a']);
  });
});

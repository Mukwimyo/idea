import { describe, expect, it } from 'vitest';
import type { Message } from '../store/types.js';
import { chooseSpeaker } from './speaker.js';
import type { NpcParticipant } from './speaker.js';

const time = '2026-11-30T12:00:00Z';

function npc(id: string, name: string, aliases: string[] = []): NpcParticipant {
  return {
    id,
    room_id: 'room',
    joined_at: time,
    left_at: null,
    persona_id: id,
    user_name: null,
    app_user_id: null,
    app_character_id: null,
    scene_state: {},
    persona: {
      slug: `npc-${id}`,
      version: {
        id: `profile-${id}`,
        persona_id: id,
        created_at: time,
        version: 1,
        profile: {
          name,
          aliases,
          summary: '소개',
          region: '항구',
          affiliations: [],
          personality: '성격',
          speechStyle: '말투',
          background: '배경',
        },
      },
    },
  };
}

function message(id: bigint, participant: string, content = '안녕'): Message {
  return {
    id,
    room_id: 'room',
    participant_id: participant,
    content,
    app_message_id: null,
    app_sequence_no: null,
    generation_id: null,
    line_index: null,
    created_at: time,
  };
}

const hejin = npc('a', '해진', ['선생님']);
const mora = npc('b', '모라');
const yuri = npc('c', '유리');

describe('chooseSpeaker', () => {
  it('명시한 화자를 이름, 별칭, ID 또는 slug로 고른다', () => {
    const history = [message(1n, hejin.id, '모라야')];
    for (const request of ['해진', '선생님', 'a', 'npc-a']) {
      expect(chooseSpeaker([mora, hejin], history, request)).toBe(hejin);
    }
    expect(chooseSpeaker([mora, hejin], history, '없음')).toBeUndefined();
  });

  it('마지막 발화에서 마지막 화자를 빼고 먼저 언급한 이름이나 별칭을 고른다', () => {
    const participants = [mora, hejin, yuri];
    expect(chooseSpeaker(participants, [message(2n, yuri.id, '유리야, 선생님, 모라야')])).toBe(
      hejin,
    );
    expect(chooseSpeaker(participants, [message(2n, yuri.id, '모라야, 해진아')])).toBe(mora);
  });

  it('한 번도 말하지 않은 인물부터 고르고 동률이면 참여 순서를 따른다', () => {
    const history = [message(2n, mora.id), message(1n, hejin.id), message(3n, 'user')];
    expect(chooseSpeaker([mora, hejin, yuri], history)).toBe(yuri);
    expect(chooseSpeaker([mora, hejin], history)).toBe(hejin);
    expect(chooseSpeaker([mora, hejin], [])).toBe(mora);
    expect(chooseSpeaker([hejin, mora], [message(1n, hejin.id)])).toBe(mora);
  });

  it('한 명뿐이면 직전 화자여도 고르고 나간 참여자는 지정해도 제외한다', () => {
    const left = { ...hejin, left_at: time };
    const history = [message(1n, mora.id, '해진아')];
    expect(chooseSpeaker([left, mora], history)).toBe(mora);
    expect(chooseSpeaker([left, mora], history, '선생님')).toBeUndefined();
    expect(chooseSpeaker([left], history)).toBeUndefined();
  });

  it('행동 묘사 속 이름은 호명으로 보지 않는다', () => {
    const history = [
      message(1n, mora.id),
      message(2n, hejin.id),
      message(3n, yuri.id, '*모라를 본다* 그래.'),
    ];
    expect(chooseSpeaker([mora, hejin, yuri], history)).toBe(mora);
    const named = [
      message(1n, mora.id),
      message(2n, hejin.id),
      message(3n, yuri.id, '(해진을 보며) 그래.'),
    ];
    expect(chooseSpeaker([mora, hejin, yuri], named)).toBe(mora);
  });

  it('NPC끼리 서로 부르더라도 오래 말하지 못한 인물을 먼저 고른다', () => {
    const history = [
      message(1n, yuri.id),
      message(2n, hejin.id, '모라야'),
      message(3n, mora.id, '해진아'),
      message(4n, hejin.id, '모라야'),
      message(5n, mora.id, '해진아'),
      message(6n, hejin.id, '모라야'),
    ];
    expect(chooseSpeaker([mora, hejin, yuri], history)).toBe(yuri);
    expect(chooseSpeaker([mora, hejin, yuri], history.slice(0, 4))).toBe(mora);
  });

  it('사용자가 이름을 부르면 오래 말하지 못한 인물보다 우선한다', () => {
    const user = { ...hejin, id: 'user', persona_id: null, persona: null, user_name: '손님' };
    const history = [
      message(1n, yuri.id),
      message(2n, hejin.id),
      message(3n, mora.id),
      message(4n, hejin.id),
      message(5n, mora.id),
      message(6n, hejin.id),
      message(7n, 'user', '모라야, 어때?'),
    ];
    expect(chooseSpeaker([mora, hejin, yuri, user], history)).toBe(mora);
  });

  it('재참여한 인물도 이전 발화 기록을 기준으로 고른다', () => {
    const former = { ...hejin, left_at: time };
    const rejoined = { ...hejin, id: 'rejoined' };
    const participants = [former, rejoined, mora];
    expect(chooseSpeaker(participants, [message(2n, former.id, '해진아')])).toBe(mora);
    const history = [message(1n, mora.id), message(2n, former.id), message(3n, 'user')];
    expect(chooseSpeaker(participants, history)).toBe(mora);
  });
});

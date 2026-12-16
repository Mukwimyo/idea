import { describe, expect, it } from 'vitest';
import { validatePersonaProfile, validateSceneState } from './validate.js';

const basic = {
  name: '해진',
  summary: '지도 제작자',
  region: '루미',
  affiliations: [],
  personality: '차분하다',
  speechStyle: '짧게 답한다',
  background: '산에서 자랐다',
};

describe('validatePersonaProfile', () => {
  it('필수 항목과 모든 선택 항목을 읽고 다섯 줄이 넘는 예시도 허용한다', () => {
    const profile = {
      ...basic,
      aliases: ['지도 선생'],
      interests: ['별자리'],
      relationships: [{ slug: 'mora-2', description: '옛 친구' }],
      exampleLines: ['하나', '둘', '셋', '넷', '다섯', '여섯'],
    };
    expect(validatePersonaProfile(profile)).toEqual(profile);
    expect(validatePersonaProfile(basic)).toEqual(basic);
  });

  it('엑스트라 칸(D-026)을 읽는다', () => {
    const profile = {
      ...basic,
      tier: 'extra',
      goal: '측정표를 누군가에게 보여 주기',
      surface: '밝고 수다스럽다',
      inner: '아무도 봐 주지 않을까 불안하다',
      flaw: '부품을 몰래 쓴다',
      revealStages: ['피곤함', '부품 무단 사용', '아버지에 대한 의심'],
      traits: { initiative: 4, stubbornness: 3, talkativeness: 5, expressiveness: 2 },
    };
    expect(validatePersonaProfile(profile)).toEqual(profile);
  });

  it.each([
    [null, '인물 설정: JSON 객체여야 합니다.'],
    [{ ...basic, tier: 'boss' }, 'tier: extra 또는 major'],
    [{ ...basic, goal: '' }, 'goal: 비어 있지 않은 문자열'],
    [{ ...basic, revealStages: 'x' }, 'revealStages: 배열이어야 합니다.'],
    [{ ...basic, traits: { initiative: 6 } }, 'traits.initiative: 1~5 정수'],
    [{ ...basic, traits: { wariness: 2.5 } }, 'traits.wariness: 1~5 정수'],
    [{ ...basic, traits: { charm: 3 } }, 'traits.charm: 알 수 없는 성격값'],
    [{ ...basic, region: ' ' }, 'region: 비어 있지 않은 문자열이어야 합니다.'],
    [{ ...basic, background: undefined }, 'background: 비어 있지 않은 문자열이어야 합니다.'],
    [{ ...basic, affiliations: '조합' }, 'affiliations: 배열이어야 합니다.'],
    [{ ...basic, aliases: [1] }, 'aliases[0]: 비어 있지 않은 문자열이어야 합니다.'],
    [{ ...basic, interests: null }, 'interests: 배열이어야 합니다.'],
    [{ ...basic, relationships: [null] }, 'relationships[0]: JSON 객체여야 합니다.'],
    [{ ...basic, relationships: [{ slug: '친구' }] }, 'relationships[0].slug: 소문자'],
    [
      { ...basic, relationships: [{ slug: 'friend' }] },
      'relationships[0].description: 비어 있지 않은 문자열',
    ],
  ])('잘못된 인물 설정에는 필드 경로가 있는 한국어 오류를 반환한다', (input, message) => {
    expect(() => validatePersonaProfile(input)).toThrow(message);
  });
});

describe('validateSceneState', () => {
  it('빈 상태와 모든 칸을 읽는다', () => {
    expect(validateSceneState({})).toEqual({});
    const state = { mood: '초조함', fatigue: 4, reveal_stage: 2, note: '' };
    expect(validateSceneState(state)).toEqual(state);
  });

  it.each([
    [[], '상태값: JSON 객체여야 합니다.'],
    [{ fatigue: 0 }, 'fatigue: 1~5 정수'],
    [{ reveal_stage: -1 }, 'reveal_stage: 0 이상 정수'],
    [{ mood: ' ' }, 'mood: 비어 있지 않은 문자열'],
    [{ note: 3 }, 'note: 문자열이어야 합니다.'],
  ])('잘못된 상태값을 거부한다', (input, message) => {
    expect(() => validateSceneState(input)).toThrow(message);
  });
});

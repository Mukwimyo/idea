import { describe, expect, it } from 'vitest';
import { validatePersonaProfile } from './validate.js';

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

  it.each([
    [null, '인물 설정: JSON 객체여야 합니다.'],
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

import { describe, expect, it } from 'vitest';
import {
  buildFactCheckMessages,
  factCheckCue,
  parseFactCheck,
  relatedKnowledge,
  relatedKnowledgeCue,
} from './fact-check.js';

const jangyo = {
  title: '동쪽 잔교 보수',
  content: '동쪽 잔교를 보수하는 동안 해무항 주민들은 새벽 물품을 서쪽 잔교에서 받는다.',
};
const mulryu = {
  title: '편의점 물류 시간',
  content: '새벽편의점은 새벽 2시부터 3시까지 물류 정리 때문에 계산대를 닫는다.',
};

describe('relatedKnowledge', () => {
  it('글자 쌍이 3개 이상 겹치는 지식을 많이 겹치는 순으로 고른다', () => {
    expect(relatedKnowledge([mulryu, jangyo], '그럼 동쪽 잔교에서 받으면 되죠?')).toEqual([jangyo]);
    expect(
      relatedKnowledge([jangyo, mulryu], '새벽 2시부터 3시까지도 계산 되죠? 새벽 물품'),
    ).toEqual([mulryu, jangyo]);
  });

  it('조사·어미만 겹치거나 관련이 없으면 고르지 않는다', () => {
    expect(relatedKnowledge([jangyo, mulryu], '어디에서 하는 거예요? 있는 그런 거')).toEqual([]);
    expect(relatedKnowledge([jangyo, mulryu], '라면 하나 계산이요.')).toEqual([]);
  });

  it('고른 지식을 속으로 떠올리는 문구로 만든다', () => {
    expect(relatedKnowledgeCue([jangyo])).toContain(`떠올린다: ${jangyo.content} 상대의 말이`);
    expect(relatedKnowledgeCue([])).toBeUndefined();
  });
});

describe('buildFactCheckMessages', () => {
  it('[아는 것]과 상대의 말을 넣고, 지식이 없으면 (없음)으로 쓴다', () => {
    const [system, user] = buildFactCheckMessages(
      [{ content: '관문은 해 질 녘에 닫힌다.' }],
      '밤에도 열려 있죠?',
    );
    expect(system?.content).toContain('- 관문은 해 질 녘에 닫힌다.');
    expect(user).toEqual({ role: 'user', content: '상대의 말: 밤에도 열려 있죠?' });
    expect(buildFactCheckMessages([], '안녕')[0]?.content).toContain('- (없음)');
  });
});

describe('parseFactCheck', () => {
  it.each([
    [
      '아니요, 새벽 물품은 서쪽 잔교에서 받아야 합니다.',
      '새벽 물품은 서쪽 잔교에서 받아야 합니다.',
    ],
    [
      '예, 해가 진 뒤 북쪽 고개에는 늑대 무리가 나타나 길이 막힌다',
      '해가 진 뒤 북쪽 고개에는 늑대 무리가 나타나 길이 막힌다',
    ],
    [
      '아니요, "등대의 흰 불빛이 두 번 이어지면 들어올 수 있다."',
      '등대의 흰 불빛이 두 번 이어지면 들어올 수 있다.',
    ],
    ['네: 2시부터 3시까지 계산대를 닫습니다\n덧붙임', '2시부터 3시까지 계산대를 닫습니다'],
  ])('예/아니요 뒤의 근거를 사실로 읽는다: %s', (output, fact) => {
    expect(parseFactCheck(output)).toEqual({ kind: 'fact', fact });
  });

  it('끝맺음이 없으면 마침표를 붙인다', () => {
    expect(parseFactCheck('예, 관문은 해 뜰 때 열림')).toEqual({
      kind: 'fact',
      fact: '관문은 해 뜰 때 열림.',
    });
  });

  it.each(['모름', '"모름"', '모릅니다'])('%s는 모르는 일로 읽는다', (output) => {
    expect(parseFactCheck(output)).toEqual({ kind: 'unknown' });
  });

  it.each(['해당 없음', '예, [아는 것]과 같습니다.', '예', '판정: 일치'])(
    '%s는 짚을 사실이 없다',
    (output) => {
      expect(parseFactCheck(output)).toEqual({ kind: 'none' });
    },
  );
});

describe('factCheckCue', () => {
  it('사실은 속으로 떠올리게 하고, 모르는 일은 지어내지 않게 한다', () => {
    expect(factCheckCue({ kind: 'fact', fact: '관문은 해 질 녘에 닫힌다.' })).toBe(
      '(속으로 떠올린다: 관문은 해 질 녘에 닫힌다. 상대의 말이 이와 다르면 동의하지 말고 바로잡는다)',
    );
    expect(factCheckCue({ kind: 'unknown' })).toContain('지어내지 말고 모른다고 한다');
    expect(factCheckCue({ kind: 'none' })).toBeUndefined();
  });
});

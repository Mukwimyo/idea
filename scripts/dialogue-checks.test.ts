import { describe, expect, it } from 'vitest';
import { assessDialogue, bigrams } from './dialogue-checks.js';

describe('평가와 학습의 공통 대사 판정', () => {
  it('행동을 빼고 말투 표지와 금지 말투를 검사한다', () => {
    const style = { marker: /하오/, forbidden: /요[.!]/, earlier: [] };
    expect(assessDialogue('*하오체로 중얼거리며* 문을 닫는다.', style).styleOk).toBe(false);
    expect(assessDialogue('이리 와 보시오. 내가 하오. 기다려요.', style).styleOk).toBe(false);
    expect(assessDialogue('*고개를 끄덕인다* 이미 확인하오.', style).styleOk).toBe(true);
    expect(assessDialogue('문을 닫는다.', { earlier: [] }).styleOk).toBeUndefined();
  });

  it('이름표, 설정 복사, 반복을 검사한다', () => {
    const source = '뒷마당 창고에 젖은 자루를 오래 보관한다.';
    const profile = {
      name: '길해',
      aliases: ['길 선생'],
      exampleLines: [source],
    };
    const text = `길 선생: ${source}`;
    expect(assessDialogue(text, { profile, earlier: [bigrams(source)] })).toMatchObject({
      nameTag: true,
      recites: true,
      repeated: true,
    });
    expect(assessDialogue('그래.', { profile, earlier: [bigrams('그래.')] }).repeated).toBe(false);
  });

  it('현대 배경에서는 현대어만 허용한다', () => {
    const text = '웹사이트도 참고하세요. Hello, 더 궁금한 점 있으신가요?';
    expect(assessDialogue(text, { earlier: [] })).toMatchObject({
      modern: true,
      foreign: true,
      service: true,
    });
    expect(assessDialogue(text, { earlier: [], modern: true })).toMatchObject({
      modern: false,
      foreign: true,
      service: true,
    });
  });
});

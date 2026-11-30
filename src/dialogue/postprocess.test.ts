import { describe, expect, it } from 'vitest';
import { postprocessResponse } from './postprocess.js';

const clean = (content: string) =>
  postprocessResponse(content, ['해진', '지도(선생)'], ['모라', '손님+']);

describe('postprocessResponse', () => {
  it.each(['해진:', '해진 :', '**해진**:', '[해진]', '[지도(선생)]:', '**지도(선생)** :'])(
    '앞쪽 이름표 %s를 제거한다',
    (label) =>
      expect(clean(`  \n${label}  *고개를 든다* 준비됐어.  `)).toBe('*고개를 든다* 준비됐어.'),
  );

  it.each(['모라:', '  **모라** :', '손님+:'])('다른 화자 %s부터 뒤를 자른다', (label) => {
    expect(clean(`해진: 너도 왔구나, 모라.\r\n${label} 나도 갈게.\n남은 줄`)).toBe(
      '너도 왔구나, 모라.',
    );
  });

  it('이름표와 무관한 대사와 행동을 보존한다', () => {
    expect(clean('*웃는다* 안녕, 모라.\n내일 봐.')).toBe('*웃는다* 안녕, 모라.\n내일 봐.');
  });

  it.each([
    ['"*웃는다* 안녕."', '*웃는다* 안녕.'],
    ['“어서 와.”', '어서 와.'],
    ['해진: "준비됐어."', '준비됐어.'],
  ])('대사 전체를 감싼 따옴표를 벗긴다 (%s)', (raw, expected) => expect(clean(raw)).toBe(expected));

  it.each(['"안녕" 하고 "잘 가"', '그가 "안녕"이라 했다'])(
    '인용 따옴표는 그대로 둔다 (%s)',
    (raw) => expect(clean(raw)).toBe(raw),
  );

  it.each(['  ', '**해진**:', '모라: 첫 대사', '해진:\n모라: 다른 대사'])(
    '%j를 다듬으면 빈 결과가 된다',
    (raw) => expect(clean(raw)).toBe(''),
  );
});

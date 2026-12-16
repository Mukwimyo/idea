import { describe, expect, it } from 'vitest';
import { parseTheme, readTheme } from './theme.js';

describe('테마 설정', () => {
  it.each(['light', 'dark', 'system'])('저장된 %s 설정을 읽는다', (value) => {
    expect(readTheme((key) => (key === 'npc-admin-theme' ? value : null))).toBe(value);
  });

  it.each([null, '', 'Dark', 'unknown'])('유효하지 않은 값 %s은 시스템으로 처리한다', (value) => {
    expect(parseTheme(value)).toBe('system');
  });

  it('저장소 읽기가 실패하면 시스템을 사용한다', () => {
    expect(
      readTheme(() => {
        throw new Error('저장소에 접근할 수 없습니다.');
      }),
    ).toBe('system');
  });
});

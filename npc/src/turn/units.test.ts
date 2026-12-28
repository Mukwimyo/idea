import { describe, expect, it } from 'vitest';
import { checkLines } from './check.js';
import { loadTurnConfig } from './config.js';
import { lineDistributions, pickLineCount } from './lines.js';
import { parseTurnOutput } from './parse.js';
import { buildTurnPrompt, maxLineChars, targetLineChars } from './prompt.js';
import type { TurnPromptInput } from './prompt.js';

describe('pickLineCount', () => {
  it('분포 합은 100이고 기본은 한두 줄 85%다', () => {
    for (const distribution of Object.values(lineDistributions)) {
      expect(distribution.reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(lineDistributions[3]![0] + lineDistributions[3]![1]).toBe(85);
  });
  it('난수 구간에 맞춰 줄 수를 고르고 모르는 말 수는 기본으로 본다', () => {
    expect(pickLineCount(3, () => 0)).toBe(1);
    expect(pickLineCount(3, () => 0.449)).toBe(1);
    expect(pickLineCount(3, () => 0.45)).toBe(2);
    expect(pickLineCount(3, () => 0.86)).toBe(3);
    expect(pickLineCount(3, () => 0.999)).toBe(4);
    expect(pickLineCount(1, () => 0.74)).toBe(1);
    expect(pickLineCount(5, () => 0.3)).toBe(2);
    expect(pickLineCount(undefined, () => 0.5)).toBe(2);
    expect(pickLineCount(9, () => 0.5)).toBe(2);
  });
});

describe('parseTurnOutput', () => {
  it('코드 울타리 안 JSON을 읽고 잘못된 상태 제안은 버린다', () => {
    expect(
      parseTurnOutput(
        '```json\n{"lines":["왔어요?"],"scene_note":" 측정표 ","state_suggestion":{"fatigue":9}}\n```',
      ),
    ).toEqual({ lines: ['왔어요?'], sceneNote: '측정표', stateSuggestion: null });
    expect(
      parseTurnOutput('{"lines":[],"state_suggestion":{"mood":"초조"}}').stateSuggestion,
    ).toEqual({ mood: '초조' });
  });
  it('JSON이 없거나 lines가 배열이 아니면 거부한다', () => {
    expect(() => parseTurnOutput('그냥 대사')).toThrow('JSON을 찾지');
    expect(() => parseTurnOutput('{"lines":"x"}')).toThrow('문자열 배열');
    expect(() => parseTurnOutput('{bad}')).toThrow('읽지 못했습니다');
  });
});

describe('checkLines', () => {
  const base = { planned: 2, speakerName: '미나', recentLines: [] as string[] };

  it('자기 이름표·따옴표를 고치고 침묵 줄은 허용한다', () => {
    const result = checkLines(['미나: (하품을 삼키며) 왔어요?', '“네.”', '......'], {
      ...base,
      planned: 3,
    });
    expect(result.lines).toEqual(['(하품을 삼키며) 왔어요?', '네.', '......']);
    expect(result.problems.map((row) => row.kind)).toEqual(['quoted']);
    expect(result.retry).toBe(false);
  });

  it('다른 인물 대사·깨진 글자·너무 긴 줄·직전과 같은 줄은 빼고 다시 생성을 권한다', () => {
    const result = checkLines(
      [
        '엘르: 그래?',
        '깨�짐',
        '가'.repeat(151),
        '하나. 둘. 셋. 넷.',
        '어제 한 말.',
        '(시계를 보며) 아, 벌써 아홉 시... 10:30까지는 돼요.',
      ],
      { ...base, planned: 4, recentLines: ['어제 한 말.'] },
    );
    expect(result.lines).toEqual(['(시계를 보며) 아, 벌써 아홉 시... 10:30까지는 돼요.']);
    expect(result.problems.map((row) => row.kind)).toEqual([
      'other_speaker',
      'broken_char',
      'too_long',
      'too_long',
      'repeat',
    ]);
    expect(result.retry).toBe(true);
  });

  it('turn-v2에서는 행동으로 시작하는 줄이 절반을 넘으면 다시 생성을 권한다', () => {
    const heavy = checkLines(['(웃으며) 왔어?', '(공구를 들고) 잠깐만.', '앉아.'], {
      planned: 3,
      speakerName: '미나',
      recentLines: [],
      limitActions: true,
    });
    expect(heavy.problems.map((problem) => problem.kind)).toContain('action_heavy');
    expect(heavy.retry).toBe(true);
    const fine = checkLines(['(웃으며) 왔어?', '잠깐만.'], {
      planned: 2,
      speakerName: '미나',
      recentLines: [],
      limitActions: true,
    });
    expect(fine.retry).toBe(false);
    // 한 줄짜리 차례와 turn-v1은 대상이 아니다.
    expect(
      checkLines(['(웃으며) 왔어?'], {
        planned: 1,
        speakerName: '미나',
        recentLines: [],
        limitActions: true,
      }).retry,
    ).toBe(false);
    expect(
      checkLines(['(웃으며) 왔어?', '(앉으며) 응.'], {
        planned: 2,
        speakerName: '미나',
        recentLines: [],
      }).retry,
    ).toBe(false);
  });

  it('줄이 많으면 앞에서 자르고 같은 말끝이 이어지면 기록만 한다', () => {
    const result = checkLines(['하나...', '둘.', '셋.'], {
      ...base,
      recentLines: ['그건......', '아마......'],
    });
    expect(result.lines).toEqual(['하나...', '둘.']);
    expect(result.problems.map((row) => row.kind)).toEqual(['too_many']);
    const habit = checkLines(['또......'], { ...base, recentLines: ['그건......', '아마......'] });
    expect(habit.problems.map((row) => row.kind)).toEqual(['habit']);
    expect(habit.retry).toBe(false);
  });
});

describe('buildTurnPrompt', () => {
  const baseInput = (): TurnPromptInput => ({
    world: {
      id: 'w',
      slug: 'idea',
      name: '이데아',
      description: '',
      wiki_source: null,
      created_at: '',
    },
    roomSetting: '아포칼립스 세계선',
    profile: {
      name: '미나',
      summary: '정비공',
      region: '에스타시온',
      affiliations: ['정비부'],
      personality: '수다',
      speechStyle: '빠르게',
      background: '술집',
      goal: '측정표를 보여 주기',
      revealStages: ['피곤함', '부품 무단 사용'],
      traits: { initiative: 4 },
    },
    sceneState: { reveal_stage: 1, fatigue: 4 },
    knowledge: [],
    directives: [
      {
        id: 'd',
        room_id: 'r',
        persona_id: null,
        author: '엘르',
        content: '곧 정전',
        created_at: '',
        resolved_at: null,
      },
    ],
    lastSceneNote: '측정표 꺼낼 기회',
    history: [
      { speaker: '엘르', content: '미나?', narration: false },
      { speaker: '나레이션', content: '불이 깜빡인다.', narration: true },
    ],
    plannedLines: 2,
  });

  it('줄 수·숨김 단계·지시·연출 메모·대화를 넣고 숨길 칸은 구분한다', () => {
    const prompt = buildTurnPrompt(baseInput());
    expect(prompt.system).toContain('정확히 2줄');
    expect(prompt.system).toContain('"미나" 한 사람만');
    expect(prompt.user).toContain('(이미 드러남) 피곤함');
    expect(prompt.user).toContain('(아직 숨김) 부품 무단 사용');
    expect(prompt.user).toContain('주도성 4/5');
    expect(prompt.user).toContain('- 곧 정전');
    expect(prompt.user).toContain('측정표 꺼낼 기회');
    expect(prompt.user).toContain('엘르: 미나?\n[지문] 불이 깜빡인다.');
    expect(prompt.user).toContain('## 세계관\n이데아');
  });

  it('turn-v2는 목표 글자 수·행동 빈도·메모 성격을 지시하고, turn-v1은 그대로 둔다', () => {
    const v2 = buildTurnPrompt({ ...baseInput(), version: 'turn-v2', targetChars: 30 });
    expect(v2.system).toContain('30자 안팎');
    expect(v2.system).toContain('말투 설정을 무엇보다 먼저');
    expect(v2.system).toContain('많아야 한 줄');
    expect(v2.system).toContain('scene_note는 비우지 않는다');
    expect(v2.user).toContain('참고만 한다');
    expect(v2.user).toContain('줄마다 30자 안팎');

    const v1 = buildTurnPrompt({ ...baseInput(), version: 'turn-v1', targetChars: 30 });
    expect(v1.system).not.toContain('30자');
    expect(v1.system).toContain('행동은 괄호로 쓴다');
    expect(v1.user).toContain('## 지난 차례의 연출 메모');
  });
});

describe('한 줄 길이 (D-027 1)', () => {
  it('사람의 최근 대사 중앙값 × 1.5를 20~80자로 자르고, 상한은 그 2.5배를 60~150자로 자른다', () => {
    expect(targetLineChars([])).toBe(40);
    expect(targetLineChars(['그냥 구경~', '...아.. 그러셔?', '여! 천장에서 등장'])).toBe(20);
    expect(targetLineChars(['가'.repeat(30), '가'.repeat(20), '가'.repeat(40)])).toBe(45);
    expect(targetLineChars(['가'.repeat(100)])).toBe(80);
    // 최근 6줄만 본다.
    expect(targetLineChars([...Array(6).fill('가'.repeat(100)), ...Array(6).fill('가가')])).toBe(
      20,
    );
    expect(maxLineChars(20)).toBe(60);
    expect(maxLineChars(45)).toBe(113);
    expect(maxLineChars(80)).toBe(150);
  });
});

describe('loadTurnConfig', () => {
  it('키가 없으면 끄고 기본 모델과 효과를 쓴다', () => {
    expect(loadTurnConfig({})).toBeUndefined();
    expect(loadTurnConfig({ ANTHROPIC_API_KEY: 'k' })).toMatchObject({
      modelExtra: 'claude-haiku-5-5',
      modelMajor: 'claude-sonnet-5-5',
      modelPick: 'claude-sonnet-5-6',
      effort: 'low',
      maxTokens: 4000,
    });
    expect(() => loadTurnConfig({ ANTHROPIC_API_KEY: 'k', NPC_TURN_EFFORT: 'max' })).toThrow();
    expect(() => loadTurnConfig({ ANTHROPIC_API_KEY: 'k', NPC_TURN_HISTORY: '0' })).toThrow();
    expect(
      loadTurnConfig({ ANTHROPIC_API_KEY: 'k', NPC_MODEL_PICK: 'claude-haiku-5-5' })?.modelPick,
    ).toBe('claude-haiku-5-5');
    expect(loadTurnConfig({ ANTHROPIC_API_KEY: 'k' })?.promptVersion).toBe('turn-v2');
    expect(
      loadTurnConfig({ ANTHROPIC_API_KEY: 'k', NPC_TURN_PROMPT: 'turn-v1' })?.promptVersion,
    ).toBe('turn-v1');
    expect(() => loadTurnConfig({ ANTHROPIC_API_KEY: 'k', NPC_TURN_PROMPT: 'turn-v9' })).toThrow();
  });
});

export type LineProblemKind =
  | 'empty'
  | 'broken_char'
  | 'quoted'
  | 'other_speaker'
  | 'too_long'
  | 'too_many'
  | 'repeat'
  | 'habit'
  | 'action_heavy';

export interface LineProblem {
  kind: LineProblemKind;
  index: number;
  detail: string;
}

export interface CheckResult {
  lines: string[];
  problems: LineProblem[];
  /** 다시 생성할 만한 문제가 있는지. */
  retry: boolean;
}

export interface CheckOptions {
  planned: number;
  speakerName: string;
  /** 직전 차례들의 이 인물 줄 (오래된 것부터). */
  recentLines: string[];
  maxChars?: number;
  maxSentences?: number;
  /** 행동 머리말이 많은 차례를 재생성할지 (turn-v2, D-027 2). */
  limitActions?: boolean;
}

const retryKinds = new Set<LineProblemKind>([
  'broken_char',
  'other_speaker',
  'too_long',
  'repeat',
  'action_heavy',
]);

function countSentences(line: string): number {
  // 괄호 행동은 문장으로 세지 않는다. 말줄임표는 한 번으로 센다.
  const speech = line.replace(/\([^)]*\)/g, '').replace(/\.{2,}|…+/g, '…');
  return speech.split(/[.!?…]+/).filter((part) => part.trim().length > 0).length;
}

function ending(line: string): string {
  return line.trim().match(/(\.{3,}|…+|[~!?]+)$/)?.[1] ?? '';
}

/**
 * 출력 형식 검사 (D-026 4-6, D-022 "형식"·"버릇"). 고칠 수 있는 것은 고치고, 고칠 수 없는 줄은 뺀다.
 * 침묵 줄("......")은 실제 역극에서 쓰므로 허용한다.
 */
export function checkLines(raw: string[], options: CheckOptions): CheckResult {
  const { planned, speakerName, recentLines } = options;
  const maxChars = options.maxChars ?? 150;
  const maxSentences = options.maxSentences ?? 3;
  const problems: LineProblem[] = [];
  const lines: string[] = [];
  const recent = new Set(recentLines.map((line) => line.trim()));
  const recentEndings = recentLines.slice(-3).map(ending).filter(Boolean);

  raw.forEach((original, index) => {
    let line = original.trim();
    const ownPrefix = new RegExp(`^${speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`);
    line = line.replace(ownPrefix, '');
    if (!line) {
      problems.push({ kind: 'empty', index, detail: '빈 줄' });
      return;
    }
    if (line.includes('�')) {
      problems.push({ kind: 'broken_char', index, detail: line });
      return;
    }
    const other = line.match(/^([^\s:()]{1,12})\s*:\s/);
    if (other) {
      problems.push({ kind: 'other_speaker', index, detail: `${other[1]}의 대사를 썼다` });
      return;
    }
    const quoted = line.match(/^["“”'‘’「『](.*)["“”'‘’」』]$/s);
    if (quoted) {
      line = quoted[1]!.trim();
      problems.push({ kind: 'quoted', index, detail: '따옴표를 벗겼다' });
    }
    if ([...line].length > maxChars || countSentences(line) > maxSentences) {
      problems.push({ kind: 'too_long', index, detail: `${[...line].length}자` });
      return;
    }
    if (recent.has(line)) {
      problems.push({ kind: 'repeat', index, detail: '직전 차례와 같은 줄' });
      return;
    }
    const end = ending(line);
    if (end && recentEndings.length >= 2 && recentEndings.every((value) => value === end)) {
      problems.push({ kind: 'habit', index, detail: `같은 말끝(${end}) 연속` });
    }
    lines.push(line);
  });

  if (lines.length > planned) {
    problems.push({
      kind: 'too_many',
      index: planned,
      detail: `${lines.length}줄 중 앞 ${planned}줄만 쓴다`,
    });
    lines.length = planned;
  }
  if (options.limitActions) {
    const actionLed = lines.filter((line) => line.startsWith('(')).length;
    if (actionLed >= 2 && actionLed * 2 > lines.length) {
      problems.push({
        kind: 'action_heavy',
        index: 0,
        detail: `${lines.length}줄 중 ${actionLed}줄이 행동으로 시작한다(많아야 한 줄)`,
      });
    }
  }
  return { lines, problems, retry: problems.some((problem) => retryKinds.has(problem.kind)) };
}

import type { Random } from '../app-bridge/pacing.js';

/**
 * 말 수(talkativeness 1~5)별 줄 수 분포, 1줄/2줄/3줄/4줄 확률(%) (D-024 1).
 * 3이 기본(한두 줄 85%). 최대 4줄은 공통.
 */
export const lineDistributions: Record<number, readonly [number, number, number, number]> = {
  1: [75, 22, 2, 1],
  2: [60, 32, 6, 2],
  3: [45, 40, 10, 5],
  4: [35, 40, 17, 8],
  5: [25, 40, 23, 12],
};

export function pickLineCount(talkativeness: number | undefined, random: Random): number {
  const distribution = lineDistributions[talkativeness ?? 3] ?? lineDistributions[3]!;
  let roll = random() * 100;
  for (let index = 0; index < distribution.length; index += 1) {
    roll -= distribution[index]!;
    if (roll < 0) return index + 1;
  }
  return distribution.length;
}

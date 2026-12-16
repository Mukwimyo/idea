/** D-024 3·4의 시간 값. 설정으로 바꿀 수 있다. */
export interface PacingConfig {
  typingBaseMs: number;
  typingPerCharMs: number;
  typingJitter: number;
  typingMinMs: number;
  typingMaxMs: number;
  /** 앱의 입력 중 상태는 5초 뒤 만료되므로 이 간격으로 다시 켠다. */
  typingRefreshMs: number;
  /** 앱에 적는 만료 시각 = 지금 + 이 값. 앱 클라이언트와 같은 5초. */
  typingTtlMs: number;
  gapMinMs: number;
  gapMaxMs: number;
  /** 사람 입력 확인 주기. */
  pollMs: number;
}

export const defaultPacing: PacingConfig = {
  typingBaseMs: 800,
  typingPerCharMs: 120,
  typingJitter: 0.2,
  typingMinMs: 1500,
  typingMaxMs: 8000,
  typingRefreshMs: 3000,
  typingTtlMs: 5000,
  gapMinMs: 600,
  gapMaxMs: 1500,
  pollMs: 500,
};

/** 0 이상 1 미만의 난수. 시험에서 바꿔 끼운다. */
export type Random = () => number;

export function typingDuration(content: string, config: PacingConfig, random: Random): number {
  const chars = [...content].length;
  const base = config.typingBaseMs + chars * config.typingPerCharMs;
  const jitter = 1 + (random() * 2 - 1) * config.typingJitter;
  return Math.round(Math.min(config.typingMaxMs, Math.max(config.typingMinMs, base * jitter)));
}

export function lineGap(config: PacingConfig, random: Random): number {
  return Math.round(config.gapMinMs + random() * (config.gapMaxMs - config.gapMinMs));
}

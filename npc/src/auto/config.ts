/** 자동 차례 설정 (D-028 2·4·7). 숫자는 기록을 보고 조정한다. */
export interface AutoConfig {
  /** 자동이 켜진 방을 읽는 간격. */
  pollMs: number;
  /** 이름을 부르거나 물음표로 끝났을 때 조용히 기다릴 시간. */
  quietCalledMs: number;
  /** 그 밖에 조용히 기다릴 시간. */
  quietOtherMs: number;
  /** 입력 중 표시가 꺼진 방(입력 신호 없음)에서의 두 값. */
  quietCalledBlindMs: number;
  quietOtherBlindMs: number;
  /** 준비가 끝난 뒤 사람이 계속 입력하면 이만큼 기다리다 버린다. */
  maxTypingWaitMs: number;
  /** 방마다 한 시간에 자동 차례 상한. */
  turnsPerHour: number;
}

export const defaultAutoConfig: AutoConfig = {
  pollMs: 1500,
  quietCalledMs: 8000,
  quietOtherMs: 20000,
  quietCalledBlindMs: 15000,
  quietOtherBlindMs: 30000,
  maxTypingWaitMs: 30000,
  turnsPerHour: 60,
};

const keys: Record<keyof AutoConfig, string> = {
  pollMs: 'NPC_AUTO_POLL_MS',
  quietCalledMs: 'NPC_AUTO_QUIET_CALLED_MS',
  quietOtherMs: 'NPC_AUTO_QUIET_OTHER_MS',
  quietCalledBlindMs: 'NPC_AUTO_QUIET_CALLED_BLIND_MS',
  quietOtherBlindMs: 'NPC_AUTO_QUIET_OTHER_BLIND_MS',
  maxTypingWaitMs: 'NPC_AUTO_MAX_TYPING_WAIT_MS',
  turnsPerHour: 'NPC_AUTO_TURNS_PER_HOUR',
};

export function loadAutoConfig(env: Record<string, string | undefined> = process.env): AutoConfig {
  const config = { ...defaultAutoConfig };
  for (const [field, key] of Object.entries(keys) as [keyof AutoConfig, string][]) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${key}에 양의 정수를 입력해야 합니다.`);
    }
    config[field] = value;
  }
  return config;
}

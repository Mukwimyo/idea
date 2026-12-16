import { defaultPacing } from './pacing.js';
import type { PacingConfig } from './pacing.js';

export interface AppBridgeConfig {
  url: string;
  anonKey: string;
  botEmail: string;
  botPassword: string;
  pacing: PacingConfig;
}

const pacingKeys: [keyof PacingConfig, string][] = [
  ['typingBaseMs', 'NPC_TYPING_BASE_MS'],
  ['typingPerCharMs', 'NPC_TYPING_PER_CHAR_MS'],
  ['typingMinMs', 'NPC_TYPING_MIN_MS'],
  ['typingMaxMs', 'NPC_TYPING_MAX_MS'],
  ['gapMinMs', 'NPC_LINE_GAP_MIN_MS'],
  ['gapMaxMs', 'NPC_LINE_GAP_MAX_MS'],
];

/** 앱 연결 설정. 값이 하나라도 없으면 undefined(연결 기능을 끈다). */
export function loadAppBridgeConfig(
  env: Record<string, string | undefined> = process.env,
): AppBridgeConfig | undefined {
  const url = env.APP_SUPABASE_URL?.trim();
  const anonKey = env.APP_SUPABASE_ANON_KEY?.trim();
  const botEmail = env.NPC_BOT_EMAIL?.trim();
  const botPassword = env.NPC_BOT_PASSWORD;
  const given = [url, anonKey, botEmail, botPassword].filter(Boolean).length;
  if (given === 0) return undefined;
  if (given < 4) {
    throw new Error(
      'APP_SUPABASE_URL, APP_SUPABASE_ANON_KEY, NPC_BOT_EMAIL, NPC_BOT_PASSWORD를 모두 채워야 합니다.',
    );
  }
  const parsed = URL.parse(url!);
  if (!parsed || parsed.protocol !== 'https:') {
    throw new Error('APP_SUPABASE_URL은 https URL이어야 합니다.');
  }
  const pacing: PacingConfig = { ...defaultPacing };
  for (const [field, key] of pacingKeys) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${key}에 0 이상의 정수(밀리초)를 입력해야 합니다.`);
    }
    pacing[field] = value;
  }
  if (pacing.typingMinMs > pacing.typingMaxMs || pacing.gapMinMs > pacing.gapMaxMs) {
    throw new Error('입력 중 표시·줄 간격의 최솟값은 최댓값보다 클 수 없습니다.');
  }
  return { url: url!, anonKey: anonKey!, botEmail: botEmail!, botPassword: botPassword!, pacing };
}

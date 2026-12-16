import type { NpcConfig } from '../config.js';
import { MemoryStore } from './memory.js';
import { SupabaseStore } from './supabase.js';
import type { NpcStore } from './types.js';

export function createNpcStore(
  config: NpcConfig,
  env: Record<string, string | undefined> = process.env,
): NpcStore {
  if (config.store === 'memory') return new MemoryStore();
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url) throw new Error('SUPABASE_URL을 설정해야 합니다.');
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY를 설정해야 합니다.');
  return new SupabaseStore(url, key);
}

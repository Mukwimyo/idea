import { compareTimestamps } from '../memory/timestamp.js';
import type { Memory } from '../memory/types.js';
import { createNpcStore } from '../store/index.js';
import type { NpcStore } from '../store/types.js';
import { runCliWithConfig } from './common.js';

export const memoryDisabled = '기억 기능이 꺼져 있습니다 (MEMORY_ENABLED=false).';

const usage =
  '사용법은 npm run memory -- list <slug> [--all] 또는 npm run memory -- forget <id> 입니다.';

export async function listMemories(
  store: Pick<NpcStore, 'listMemories'>,
  personaId: string,
  all = false,
): Promise<Memory[]> {
  return (await store.listMemories(personaId))
    .filter(({ archived_at }) => all || archived_at === null)
    .sort((a, b) => compareTimestamps(b.created_at, a.created_at) || a.id.localeCompare(b.id));
}

export function showMemories(memories: readonly Memory[]): void {
  if (!memories.length) console.log('저장된 기억이 없습니다.');
  for (const memory of memories) {
    console.log(
      `${memory.id} · ${memory.created_at} · 중요도 ${memory.importance}${memory.archived_at ? ' · 보관됨' : ''} · ${memory.content}`,
    );
  }
}

export async function runMemory(
  args: string[],
  getStore: () => Pick<NpcStore, 'listPersonas' | 'listMemories' | 'archiveMemory'>,
  enabled: boolean,
): Promise<void> {
  const [command, target, ...options] = args;
  const all = options.length === 1 && options[0] === '--all';
  if (
    !target?.trim() ||
    target.startsWith('-') ||
    !((command === 'list' && (!options.length || all)) || (command === 'forget' && !options.length))
  ) {
    throw new Error(usage);
  }
  if (!enabled) {
    console.log(memoryDisabled);
    return;
  }
  const store = getStore();
  if (command === 'forget') {
    await store.archiveMemory(target);
    console.log(`기억 보관 요청을 처리했습니다 (${target}).`);
    return;
  }
  const persona = (await store.listPersonas()).find(({ slug }) => slug === target);
  if (!persona) throw new Error(`인물을 찾을 수 없습니다 (${target}).`);
  showMemories(await listMemories(store, persona.id, all));
}

if (import.meta.main) {
  await runCliWithConfig((args, config) =>
    runMemory(args, () => createNpcStore(config), config.memory.enabled),
  );
}

import { readdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { validateKnowledgeItems } from '../knowledge/validate.js';
import { validatePersonaProfile } from '../persona/validate.js';
import type { NpcStore } from '../store/types.js';
import { readJson } from './common.js';

/** 메모리 저장소는 실행마다 비어 있으므로, 대화 전에 읽어 올 위치 (data/가 examples/보다 나중이라 같은 slug면 덮어쓴다). */
export const memorySeedDirs = ['examples', 'data'] as const;

async function jsonFiles(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir))
      .filter((name) => extname(name) === '.json')
      .sort()
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
}

export async function seedMemoryStore(
  store: NpcStore,
  dirs: readonly string[] = memorySeedDirs,
): Promise<{ personas: number; knowledge: number }> {
  let personas = 0;
  let knowledge = 0;
  for (const dir of dirs) {
    for (const path of await jsonFiles(join(dir, 'personas'))) {
      await store.savePersonaVersion(
        basename(path, '.json'),
        validatePersonaProfile(await readJson(path)),
      );
      personas++;
    }
    if ((await jsonFiles(dir)).includes(join(dir, 'knowledge.json'))) {
      for (const item of validateKnowledgeItems(await readJson(join(dir, 'knowledge.json')))) {
        await store.addKnowledgeItem(item);
        knowledge++;
      }
    }
  }
  return { personas, knowledge };
}

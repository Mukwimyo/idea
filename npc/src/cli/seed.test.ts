import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../store/memory.js';
import { seedMemoryStore } from './seed.js';

describe('seedMemoryStore', () => {
  it('예시 인물과 지식을 메모리 저장소에 넣는다', async () => {
    const store = new MemoryStore();
    const result = await seedMemoryStore(store, ['examples']);
    expect(result.personas).toBeGreaterThanOrEqual(2);
    expect(result.knowledge).toBeGreaterThan(0);
    expect((await store.listPersonas()).map(({ slug }) => slug)).toContain('yun-haeon');
  });

  it('없는 폴더는 건너뛰고, 뒤 폴더의 같은 slug는 새 버전이 된다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'npc-seed-'));
    await mkdir(join(dir, 'personas'));
    const profile = {
      name: '테스트',
      summary: '시험용 인물',
      region: '해무항',
      affiliations: [],
      personality: '차분함',
      speechStyle: '존댓말',
      background: '없음',
    };
    await writeFile(join(dir, 'personas', 'yun-haeon.json'), JSON.stringify(profile));
    const store = new MemoryStore();
    await seedMemoryStore(store, ['examples', join(dir, 'missing'), dir]);
    const persona = (await store.listPersonas()).find(({ slug }) => slug === 'yun-haeon');
    const version = await store.getPersonaVersion(persona!.current_version_id!);
    expect(version?.profile.name).toBe('테스트');
    expect(version?.version).toBe(2);
  });
});

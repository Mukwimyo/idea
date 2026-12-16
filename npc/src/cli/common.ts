import { readFile } from 'node:fs/promises';
import { loadNpcConfig } from '../config.js';
import { createNpcStore } from '../store/index.js';
import type { NpcStore, Persona } from '../store/types.js';

export async function runCli(
  run: (args: string[], store: NpcStore, config: ReturnType<typeof loadNpcConfig>) => Promise<void>,
): Promise<void> {
  await runCliWithConfig((args, config) => run(args, createNpcStore(config), config));
}

export async function runCliWithConfig(
  run: (args: string[], config: ReturnType<typeof loadNpcConfig>) => Promise<void>,
): Promise<void> {
  try {
    process.loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('.env 설정 파일을 읽을 수 없습니다.');
      process.exitCode = 1;
      return;
    }
  }
  try {
    const config = loadNpcConfig();
    await run(process.argv.slice(2), config);
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
}

export function printError(error: unknown): void {
  console.error(error instanceof Error ? error.message : '명령을 처리할 수 없습니다.');
}

export async function readJson(path: string): Promise<unknown> {
  let content: string;
  try {
    content = await readFile(path, 'utf8');
  } catch {
    throw new Error('가져올 파일을 읽을 수 없습니다.');
  }
  try {
    return JSON.parse(content.replace(/^\uFEFF/, '')) as unknown;
  } catch {
    throw new Error('파일에 올바른 JSON을 입력해 주세요.');
  }
}

export function findPersona(personas: Persona[], slug: string): Persona {
  const persona = personas.find(
    (item) => item.slug === slug && item.archived_at === null && item.current_version_id !== null,
  );
  if (!persona) throw new Error(`사용 가능한 인물을 찾을 수 없습니다 (${slug}).`);
  return persona;
}

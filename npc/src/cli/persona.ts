import { basename, extname } from 'node:path';
import { validatePersonaProfile } from '../persona/validate.js';
import { readJson, runCli } from './common.js';

await runCli(async (args, store) => {
  const [command, path] = args;
  if (command === 'import' && path && args.length === 2) {
    const slug = basename(path, extname(path));
    const version = await store.savePersonaVersion(
      slug,
      validatePersonaProfile(await readJson(path)),
    );
    console.log(`${version.profile.name} (${slug}) 버전 ${version.version} 저장 완료`);
    return;
  }
  if (command === 'list' && args.length === 1) {
    const personas = await store.listPersonas();
    if (!personas.length) console.log('저장된 인물이 없습니다.');
    for (const persona of personas) {
      const version = persona.current_version_id
        ? await store.getPersonaVersion(persona.current_version_id)
        : undefined;
      const label = version ? `${version.profile.name} · 버전 ${version.version}` : '설정 없음';
      console.log(`${persona.slug} · ${label}${persona.archived_at ? ' · 보관됨' : ''}`);
    }
    return;
  }
  throw new Error(
    '사용법은 npm run persona -- import <파일.json> 또는 npm run persona -- list 입니다.',
  );
});

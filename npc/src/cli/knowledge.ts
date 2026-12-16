import { validateKnowledgeItems } from '../knowledge/validate.js';
import { readJson, runCli } from './common.js';

await runCli(async (args, store) => {
  const [command, path] = args;
  if (command === 'import' && path && args.length === 2) {
    const items = validateKnowledgeItems(await readJson(path));
    for (const item of items) {
      const saved = await store.addKnowledgeItem(item);
      console.log(`${saved.title} (${saved.id}) 저장 완료`);
    }
    console.log(`지식 ${items.length}개를 가져왔습니다.`);
    return;
  }
  if (command === 'list' && args.length === 1) {
    const items = await store.listKnowledgeItems();
    if (!items.length) console.log('저장된 지식이 없습니다.');
    for (const item of items) {
      console.log(
        `${item.id} · ${item.title} · ${item.kind} · ${item.visibility} ${item.scope.join(', ')}`.trimEnd(),
      );
    }
    return;
  }
  throw new Error(
    '사용법은 npm run knowledge -- import <파일.json> 또는 npm run knowledge -- list 입니다.',
  );
});

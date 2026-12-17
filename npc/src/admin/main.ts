import { once } from 'node:events';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { loadAppBridgeConfig } from '../app-bridge/config.js';
import { SupabaseAppBridge } from '../app-bridge/supabase.js';
import { loadAutoConfig } from '../auto/config.js';
import { AutoWatcher } from '../auto/watcher.js';
import type { TimingRecord } from '../auto/watcher.js';
import { runCliWithConfig } from '../cli/common.js';
import { loadAdminPort } from '../config.js';
import { AnthropicProvider } from '../llm/anthropic.js';
import { createNpcStore } from '../store/index.js';
import { loadTurnConfig } from '../turn/config.js';
import { TurnRunner } from '../turn/runner.js';
import { ADMIN_HOST, createAdminServer } from './server.js';

/** 자동 차례 시간 기록 (D-028 3). data/는 저장소에 넣지 않는다. */
const timingFile = resolve('data', 'auto-timing.jsonl');

async function readTimings(): Promise<TimingRecord[]> {
  try {
    const text = await readFile(timingFile, 'utf8');
    return text
      .split('\n')
      .filter((line) => line.trim())
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as TimingRecord];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

await runCliWithConfig(async (_args, config) => {
  const port = loadAdminPort();
  const store = createNpcStore(config);
  const appConfig = loadAppBridgeConfig();
  const turnConfig = loadTurnConfig();
  const bridge = appConfig ? await SupabaseAppBridge.connect(appConfig) : undefined;
  const runner =
    bridge && appConfig && turnConfig
      ? new TurnRunner({
          store,
          bridge,
          llm: new AnthropicProvider({
            apiKey: turnConfig.apiKey,
            model: turnConfig.modelExtra,
            timeoutMs: turnConfig.timeoutMs,
            maxTokens: turnConfig.maxTokens,
            effort: turnConfig.effort,
          }),
          config: turnConfig,
          pacing: appConfig.pacing,
        })
      : undefined;
  const auto =
    bridge && runner
      ? new AutoWatcher({
          store,
          bridge,
          runner,
          config: loadAutoConfig(),
          timings: await readTimings(),
          onTiming: (record) => {
            void mkdir(dirname(timingFile), { recursive: true })
              .then(() => appendFile(timingFile, `${JSON.stringify(record)}\n`))
              .catch(() => {});
          },
        })
      : undefined;
  const server = createAdminServer(store, undefined, {
    ...(bridge ? { bridge } : {}),
    ...(runner ? { runner } : {}),
    ...(auto ? { auto } : {}),
    defaultAuthor: process.env.NPC_ADMIN_AUTHOR?.trim() || '관리자',
  });
  await once(server.listen(port, ADMIN_HOST), 'listening');
  console.log(`NPC 관리자 서버가 열렸습니다. http://${ADMIN_HOST}:${port}`);
  if (!bridge) console.log('역극 앱 연결 설정이 없어 앱 연결 기능은 꺼져 있습니다.');
  else if (!runner)
    console.log(
      '역극 앱에 봇으로 연결했습니다. ANTHROPIC_API_KEY가 없어 차례 생성은 꺼져 있습니다.',
    );
  else console.log('역극 앱에 봇으로 연결했습니다. 차례 생성·자동 차례를 쓸 수 있습니다.');
  if (auto) {
    auto.run().catch((error: unknown) => {
      console.error('자동 차례 감시가 멈췄습니다.', error instanceof Error ? error.message : error);
    });
  }
});

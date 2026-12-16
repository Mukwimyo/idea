import { once } from 'node:events';
import { loadAppBridgeConfig } from '../app-bridge/config.js';
import { SupabaseAppBridge } from '../app-bridge/supabase.js';
import { runCliWithConfig } from '../cli/common.js';
import { loadAdminPort } from '../config.js';
import { AnthropicProvider } from '../llm/anthropic.js';
import { createNpcStore } from '../store/index.js';
import { loadTurnConfig } from '../turn/config.js';
import { TurnRunner } from '../turn/runner.js';
import { ADMIN_HOST, createAdminServer } from './server.js';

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
  const server = createAdminServer(store, undefined, {
    ...(bridge ? { bridge } : {}),
    ...(runner ? { runner } : {}),
    defaultAuthor: process.env.NPC_ADMIN_AUTHOR?.trim() || '관리자',
  });
  await once(server.listen(port, ADMIN_HOST), 'listening');
  console.log(`NPC 관리자 서버가 열렸습니다. http://${ADMIN_HOST}:${port}`);
  if (!bridge) console.log('역극 앱 연결 설정이 없어 앱 연결 기능은 꺼져 있습니다.');
  else if (!runner)
    console.log(
      '역극 앱에 봇으로 연결했습니다. ANTHROPIC_API_KEY가 없어 차례 생성은 꺼져 있습니다.',
    );
  else console.log('역극 앱에 봇으로 연결했습니다. 차례 생성을 쓸 수 있습니다.');
});

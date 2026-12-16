import { once } from 'node:events';
import { runCliWithConfig } from '../cli/common.js';
import { loadAdminPort } from '../config.js';
import { createNpcStore } from '../store/index.js';
import { ADMIN_HOST, createAdminServer } from './server.js';

await runCliWithConfig(async (_args, config) => {
  const port = loadAdminPort();
  const server = createAdminServer(createNpcStore(config));
  await once(server.listen(port, ADMIN_HOST), 'listening');
  console.log(`NPC 관리자 서버가 열렸습니다. http://${ADMIN_HOST}:${port}`);
});

import { once } from 'node:events';
import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeAppBridge } from '../app-bridge/fake.js';
import { MemoryStore } from '../store/memory.js';
import { ADMIN_HOST, createAdminServer } from './server.js';

async function requestWithHost(url: string, host?: string) {
  // fetch는 URL의 Host를 사용하므로 헤더를 직접 지정해 검사 경로를 검증한다.
  const response = await new Promise<IncomingMessage>((resolve, reject) =>
    get(url, { setHost: false, headers: host ? { Host: host } : {} }, resolve).on('error', reject),
  );
  let body = '';
  for await (const chunk of response.setEncoding('utf8')) body += chunk;
  return { status: response.statusCode, body: JSON.parse(body) as unknown };
}

describe('관리자 HTTP 서버', () => {
  let workspace: string;
  let webRoot: string;
  let origin: string;
  let port: number;
  let server: Server;

  beforeEach(async () => {
    workspace = await mkdtemp(join(process.cwd(), 'node_modules', '.admin-test-'));
    webRoot = join(workspace, 'web');
    server = createAdminServer(new MemoryStore(), webRoot);
    await once(server.listen(0, ADMIN_HOST), 'listening');
    ({ port } = server.address() as AddressInfo);
    origin = `http://${ADMIN_HOST}:${port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(join(webRoot, 'index.html'), { force: true });
    await rm(join(webRoot, 'main.js'), { force: true });
    await rm(join(workspace, 'outside.txt'), { force: true });
    await rmdir(webRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await rmdir(workspace);
  });

  it('루프백에 열리고 실제 포트의 두 Host로 API를 제공한다', async () => {
    expect(server.address()).toMatchObject({ address: '127.0.0.1' });
    const response = await fetch(`${origin}/api/personas`, {
      headers: { Origin: 'https://example.invalid' },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.has('access-control-allow-origin')).toBe(false);
    expect(await response.json()).toEqual([]);
    expect(await requestWithHost(`${origin}/api/personas`, `localhost:${port}`)).toEqual({
      status: 200,
      body: [],
    });
  });

  it.each(['example.invalid', 'localhost:0', undefined])(
    '허용되지 않는 Host %s를 거절한다',
    async (host) => {
      expect(await requestWithHost(`${origin}/api/personas`, host)).toEqual({
        status: 403,
        body: { error: '허용되지 않은 Host입니다.' },
      });
    },
  );

  it('API가 아닌 경로의 POST와 GET·POST 밖의 메서드를 거절한다', async () => {
    const page = await fetch(`${origin}/`, { method: 'POST' });
    expect(page.status).toBe(405);
    const put = await fetch(`${origin}/api/personas`, { method: 'PUT' });
    expect(put.status).toBe(405);
    expect(put.headers.get('allow')).toBe('GET, POST');
  });

  it('bigint가 든 응답(앱 방 입장 결과)을 HTTP로 보낼 수 있다', async () => {
    const store = new MemoryStore();
    await store.savePersonaVersion('mina', {
      name: '미나',
      summary: '정비공',
      region: '에스타시온',
      affiliations: [],
      personality: '수다',
      speechStyle: '빠르게',
      background: '술집',
    });
    const appServer = createAdminServer(store, webRoot, { bridge: new FakeAppBridge() });
    await once(appServer.listen(0, ADMIN_HOST), 'listening');
    const appOrigin = `http://${ADMIN_HOST}:${(appServer.address() as AddressInfo).port}`;
    try {
      const response = await fetch(`${appOrigin}/api/app/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite_code: 'abc', persona_slug: 'mina' }),
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ last_synced_sequence: '0' });
    } finally {
      await new Promise<void>((resolve) => appServer.close(() => resolve()));
    }
  });

  it('POST는 JSON 본문만, 같은 Origin에서만 받는다', async () => {
    const plain = await fetch(`${origin}/api/worlds`, { method: 'POST', body: '{}' });
    expect(plain.status).toBe(415);
    const foreign = await fetch(`${origin}/api/worlds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ slug: 'idea', name: '이데아' }),
    });
    expect(foreign.status).toBe(403);
    const broken = await fetch(`${origin}/api/worlds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    });
    expect(broken.status).toBe(400);
    const created = await fetch(`${origin}/api/worlds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ slug: 'idea', name: '이데아' }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ slug: 'idea', name: '이데아' });
    const readOnly = await fetch(`${origin}/api/personas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(readOnly.status).toBe(405);
  });

  it('정적 파일 디렉터리가 없으면 페이지 빌드 명령을 안내한다', async () => {
    const response = await fetch(origin);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('먼저 npm run web:build');
  });

  it('정적 파일과 SPA 폴백을 제공하고 API 404는 JSON으로 반환한다', async () => {
    await mkdir(webRoot);
    await writeFile(join(webRoot, 'index.html'), '<title>NPC 관리자</title>');
    await writeFile(join(webRoot, 'main.js'), 'export {};');

    const asset = await fetch(`${origin}/main.js?v=1`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toContain('text/javascript');
    expect(await asset.text()).toBe('export {};');
    const page = await fetch(`${origin}/rooms/one`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toBe('<title>NPC 관리자</title>');
    const missingApi = await fetch(`${origin}/api/unknown`);
    expect(missingApi.status).toBe(404);
    expect(await missingApi.json()).toEqual({ error: '요청한 API 경로를 찾을 수 없습니다.' });
  });

  it.each(['..%2foutside.txt', '..%5coutside.txt'])(
    '정적 경로 탈출 %s를 거절한다',
    async (path) => {
      await mkdir(webRoot);
      await writeFile(join(workspace, 'outside.txt'), '외부 파일');
      const response = await fetch(`${origin}/${path}`);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: '요청 경로를 읽을 수 없습니다.' });
    },
  );
});

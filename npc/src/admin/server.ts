import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NpcStore } from '../store/types.js';
import { handleAdminApi } from './api.js';
import { handleControlApi } from './control.js';
import type { AdminContext } from './control.js';

const MAX_BODY_BYTES = 64 * 1024;

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new RangeError('too large');
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as unknown) : {};
}

export const ADMIN_HOST = '127.0.0.1';

const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function json(response: ServerResponse, status: number, body: unknown): void {
  // 직렬화를 먼저 해서 실패해도 머리글을 두 번 쓰지 않게 한다. 앱 순번(bigint)은 문자열로 보낸다.
  const text = JSON.stringify(body, (_key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
  if (response.headersSent) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(text);
}

function missingFile(error: unknown): boolean {
  const { code } = error as NodeJS.ErrnoException;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

async function findFile(root: string, path: string): Promise<string | undefined> {
  try {
    const target = await realpath(path);
    const child = relative(root, target);
    if (child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) return;
    if ((await stat(target)).isFile()) return target;
  } catch (error) {
    if (!missingFile(error)) throw error;
  }
}

async function serveWeb(response: ServerResponse, webRoot: string, pathname: string) {
  let root: string;
  try {
    root = await realpath(webRoot);
  } catch (error) {
    if (!missingFile(error)) throw error;
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('관리자 페이지를 열려면 먼저 npm run web:build를 실행해 주세요.');
    return;
  }

  const file =
    (await findFile(root, resolve(root, `.${pathname}`))) ??
    (await findFile(root, resolve(root, 'index.html')));
  if (!file) return json(response, 404, { error: '관리자 페이지 파일을 찾을 수 없습니다.' });
  const body = await readFile(file);
  const type = contentTypes[extname(file).toLowerCase()] ?? 'application/octet-stream';
  response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  response.end(body);
}

function readPath(request: IncomingMessage): { url: URL; pathname: string } | undefined {
  const target = request.url ?? '';
  if (!target.startsWith('/') || target.startsWith('//')) return;
  try {
    // URL의 점 경로 정규화 전에 원래 요청 경로를 확인한다.
    const pathname = decodeURIComponent(target.split('?', 1)[0] ?? '');
    if (pathname.includes('\\') || pathname.includes('\0') || pathname.includes(':')) return;
    if (pathname.split('/').some((segment) => segment === '..')) return;
    return { url: new URL(target, `http://${ADMIN_HOST}`), pathname };
  } catch {
    return;
  }
}

export function createAdminServer(
  store: NpcStore,
  webRoot = fileURLToPath(new URL('../../dist/web/', import.meta.url)),
  options: Omit<Partial<AdminContext>, 'store'> = {},
) {
  const context: AdminContext = { defaultAuthor: '관리자', ...options, store };
  const server = createServer({ requireHostHeader: false }, async (request, response) => {
    const address = server.address();
    const port = typeof address === 'object' ? address?.port : undefined;
    const hosts = request.headersDistinct.host;
    if (
      port === undefined ||
      hosts?.length !== 1 ||
      (hosts[0] !== `localhost:${port}` && hosts[0] !== `${ADMIN_HOST}:${port}`)
    ) {
      return json(response, 403, { error: '허용되지 않은 Host입니다.' });
    }
    const method = request.method ?? 'GET';
    if (method !== 'GET' && method !== 'POST') {
      response.setHeader('Allow', 'GET, POST');
      return json(response, 405, { error: 'GET 또는 POST 요청만 지원합니다.' });
    }
    const path = readPath(request);
    if (!path) return json(response, 400, { error: '요청 경로를 읽을 수 없습니다.' });
    const isApi = path.url.pathname === '/api' || path.url.pathname.startsWith('/api/');

    let body: unknown;
    if (method === 'POST') {
      // 다른 사이트에서 보낸 요청을 막는다: JSON 본문만 받고(사전 확인 필요), Origin이 있으면 같아야 한다.
      const origin = request.headers.origin;
      if (!isApi) return json(response, 405, { error: 'POST는 API에만 쓸 수 있습니다.' });
      if (origin !== undefined && origin !== `http://${hosts[0]}`) {
        return json(response, 403, { error: '허용되지 않은 Origin입니다.' });
      }
      if (!request.headers['content-type']?.startsWith('application/json')) {
        return json(response, 415, { error: 'JSON 본문(application/json)만 받습니다.' });
      }
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return error instanceof RangeError
          ? json(response, 413, { error: '요청 본문이 너무 큽니다.' })
          : json(response, 400, { error: '요청 본문이 올바른 JSON이 아닙니다.' });
      }
    }

    try {
      if (isApi) {
        const control = await handleControlApi(context, method, path.url, body);
        const { status, body: result } = control ?? (await handleAdminApi(store, method, path.url));
        json(response, status, result);
      } else {
        await serveWeb(response, webRoot, path.pathname);
      }
    } catch {
      json(response, 500, { error: '관리자 서버 요청을 처리할 수 없습니다.' });
    }
  });
  return server;
}

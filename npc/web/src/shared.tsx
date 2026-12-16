import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { getApi } from './api.js';

type Result<T> = { data: T } | { error: string };

export function Load<T>({ path, children }: { path: string; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<Result<T>>();
  useEffect(() => {
    const controller = new AbortController();
    getApi<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            error:
              error instanceof Error && error.name !== 'TypeError'
                ? error.message
                : '관리자 서버에 연결할 수 없습니다.',
          });
        }
      });
    return () => controller.abort();
  }, [path]);

  if (!result)
    return (
      <p role="status" className="notice">
        불러오는 중…
      </p>
    );
  if ('error' in result)
    return (
      <p role="alert" className="notice error">
        {result.error}
      </p>
    );
  return children(result.data);
}

export function personaPath(slug: string) {
  return `#/personas/${encodeURIComponent(slug)}`;
}

export function roomPath(id: string) {
  return `#/rooms/${encodeURIComponent(id)}`;
}

const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

export function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>;
}

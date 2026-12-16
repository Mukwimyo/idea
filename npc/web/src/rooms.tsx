import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getApi } from './api.js';
import { AppRoomsPanel, RatingButtons, RoomControl } from './control.js';
import type { Message, RoomCard, RoomDetail } from './api.js';
import { Load, personaPath, roomPath, Timestamp } from './shared.js';

export function RoomList() {
  return (
    <>
      <h1>대화방</h1>
      <AppRoomsPanel />
      <Load<RoomCard[]> path="rooms">
        {(rooms) =>
          rooms.length === 0 ? (
            <p className="notice">등록된 대화방이 없습니다.</p>
          ) : (
            <ul className="cards">
              {rooms.map((room) => (
                <li key={room.id}>
                  <a className="card" href={roomPath(room.id)}>
                    <div className="card-heading">
                      <h2>{room.title}</h2>
                      <span className="status">{room.closed_at ? '종료' : '진행 중'}</span>
                    </div>
                    <p className="prose">{room.setting}</p>
                    <dl className="metadata">
                      <div>
                        <dt>참여자</dt>
                        <dd>{room.participants.join(', ') || '없음'}</dd>
                      </div>
                      <div>
                        <dt>개설</dt>
                        <dd>
                          <Timestamp value={room.created_at} />
                        </dd>
                      </div>
                    </dl>
                  </a>
                </li>
              ))}
            </ul>
          )
        }
      </Load>
    </>
  );
}

const statusLabels = {
  loading: '발화 불러오는 중…',
  watching: '지켜보는 중',
  disconnected: '연결 끊김 — 다시 시도 중',
  paused: '지켜보기 일시 중지',
};

function Transcript({ roomId }: { roomId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<keyof typeof statusLabels>('loading');
  const scrollbox = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  useLayoutEffect(() => {
    const box = scrollbox.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  }, [messages]);

  useEffect(() => {
    let lastId: string | undefined;
    let timer: number | undefined;
    let controller: AbortController | undefined;

    async function poll() {
      if (document.hidden) return;
      const request = new AbortController();
      controller = request;
      const query = lastId === undefined ? '' : `?after=${encodeURIComponent(lastId)}`;
      try {
        const batch = await getApi<Message[]>(`rooms/${roomId}/messages${query}`, request.signal);
        if (request.signal.aborted) return;
        const lastMessage = batch.at(-1);
        if (lastMessage) {
          lastId = lastMessage.id;
          setMessages((previous) => [...previous, ...batch]);
        }
        setStatus('watching');
      } catch {
        if (!request.signal.aborted) setStatus('disconnected');
      } finally {
        if (!request.signal.aborted && !document.hidden) {
          timer = window.setTimeout(() => void poll(), 2000);
        }
      }
    }

    function stop() {
      window.clearTimeout(timer);
      controller?.abort();
    }

    function syncVisibility() {
      stop();
      if (document.hidden) setStatus('paused');
      else void poll();
    }

    document.addEventListener('visibilitychange', syncVisibility);
    syncVisibility();
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      stop();
    };
  }, [roomId]);

  return (
    <section className="panel transcript">
      <div className="section-heading">
        <h2 id="transcript-heading">발화 기록</h2>
        <span className="status" data-status={status} role="status">
          {statusLabels[status]}
        </span>
      </div>
      <div
        className="transcript-scroll"
        role="region"
        aria-labelledby="transcript-heading"
        ref={scrollbox}
        tabIndex={0}
        onScroll={({ currentTarget: box }) => {
          atBottom.current = box.scrollHeight - box.clientHeight - box.scrollTop <= 4;
        }}
      >
        {messages.length > 0 ? (
          <ol className="records">
            {messages.map((message) => (
              <li key={message.id}>
                <div className="message-heading">
                  {message.slug ? (
                    <a href={personaPath(message.slug)}>{message.speaker}</a>
                  ) : (
                    <strong>{message.speaker}</strong>
                  )}
                  <Timestamp value={message.created_at} />
                  {message.slug && <RatingButtons messageId={message.id} />}
                </div>
                <p className="prose">{message.content}</p>
              </li>
            ))}
          </ol>
        ) : (
          status === 'watching' && <p className="muted">아직 발화가 없습니다.</p>
        )}
      </div>
    </section>
  );
}

export function RoomPage({ id }: { id: string }) {
  return (
    <>
      <a className="back-link" href="#/rooms">
        ← 대화방 목록
      </a>
      <Load<RoomDetail> path={`rooms/${id}`}>
        {(room) => (
          <>
            <div className="section-heading">
              <h1>{room.title}</h1>
              <span className="status">{room.closed_at ? '종료' : '진행 중'}</span>
            </div>
            <p className="summary prose">{room.setting}</p>
            <section className="panel">
              <h2>참여자</h2>
              {room.participants.length ? (
                <ul className="participants">
                  {room.participants.map(({ name, slug, joined_at, left_at }, index) => (
                    <li key={index} className={left_at ? 'departed' : undefined}>
                      {slug ? <a href={personaPath(slug)}>{name}</a> : <strong>{name}</strong>}
                      <div className="record-meta">
                        <span>
                          입장 · <Timestamp value={joined_at} />
                        </span>
                        {left_at && (
                          <span>
                            퇴장 · <Timestamp value={left_at} />
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">참여자가 없습니다.</p>
              )}
            </section>
            <RoomControl roomId={room.id} />
            <Transcript roomId={room.id} />
          </>
        )}
      </Load>
    </>
  );
}

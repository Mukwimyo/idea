import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PersonaList, PersonaPage } from './personas.js';
import { RelationsPage } from './relations.js';
import { WorldsPage } from './control.js';
import { RoomList, RoomPage } from './rooms.js';
import { applyTheme, readTheme, saveTheme } from './theme.js';
import type { Theme } from './theme.js';
import './styles.css';

const menu = [
  { path: '/personas', label: '인물' },
  { path: '/relations', label: '관계도' },
  { path: '/rooms', label: '대화방' },
  { path: '/worlds', label: '세계관' },
];

function currentPath() {
  return window.location.hash.slice(1) || '/personas';
}

function Page({ path }: { path: string }) {
  const [, section, id, ...rest] = path.split('/');
  if (path === '/personas') return <PersonaList />;
  if (path === '/relations') return <RelationsPage />;
  if (path === '/rooms') return <RoomList />;
  if (path === '/worlds') return <WorldsPage />;
  if (path.startsWith('/') && id && rest.length === 0) {
    if (section === 'personas') return <PersonaPage id={id} />;
    if (section === 'rooms') return <RoomPage id={id} />;
  }
  return <h1>페이지를 찾을 수 없습니다.</h1>;
}

function App({ initialTheme }: { initialTheme: Theme }) {
  const [theme, setTheme] = useState(initialTheme);
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    function navigate() {
      setPath(currentPath());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#/personas">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />
            </svg>
            NPC 관리자
          </a>
          <nav aria-label="관리자 메뉴">
            {menu.map(({ path: target, label }) => (
              <a
                key={target}
                href={`#${target}`}
                aria-current={
                  path === target ? 'page' : path.startsWith(`${target}/`) ? 'location' : undefined
                }
              >
                {label}
              </a>
            ))}
          </nav>
          <label className="theme-picker">
            테마
            <select
              value={theme}
              onChange={(event) => {
                const next = saveTheme(event.currentTarget.value as Theme);
                applyTheme(next);
                setTheme(next);
              }}
            >
              <option value="system">시스템</option>
              <option value="light">라이트</option>
              <option value="dark">다크</option>
            </select>
          </label>
        </div>
      </header>
      <main>
        <Page key={path} path={path} />
      </main>
    </>
  );
}

const theme = readTheme((key) => window.localStorage.getItem(key));
applyTheme(theme);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialTheme={theme} />
  </StrictMode>,
);

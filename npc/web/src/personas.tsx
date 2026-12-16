import type { PersonaCard, Profile, Relationship } from './api.js';
import { Load, personaPath, roomPath, Timestamp } from './shared.js';

export function PersonaList() {
  return (
    <>
      <h1>인물</h1>
      <Load<PersonaCard[]> path="personas">
        {(personas) =>
          personas.length === 0 ? (
            <p className="notice">등록된 인물이 없습니다.</p>
          ) : (
            <ul className="cards">
              {personas.map(({ slug, name, summary, region, affiliations }) => (
                <li key={slug}>
                  <a className="card" href={personaPath(slug)}>
                    <h2>{name}</h2>
                    <p>{summary}</p>
                    <dl className="metadata">
                      <div>
                        <dt>지역</dt>
                        <dd>{region}</dd>
                      </div>
                      <div>
                        <dt>소속</dt>
                        <dd>{affiliations.join(', ') || '없음'}</dd>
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

function RelationshipList({ title, items }: { title: string; items: Relationship[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="muted">등록된 관계가 없습니다.</p>
      ) : (
        <ul className="records">
          {items.map(({ slug, name, description }, index) => (
            <li key={index}>
              {name === null ? (
                <strong>알 수 없는 인물 ({slug})</strong>
              ) : (
                <a href={personaPath(slug)}>{name}</a>
              )}
              <p className="prose">{description}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PersonaPage({ id }: { id: string }) {
  return (
    <>
      <a className="back-link" href="#/personas">
        ← 인물 목록
      </a>
      <Load<Profile> path={`personas/${id}`}>
        {(profile) => (
          <>
            <h1>{profile.name}</h1>
            <p className="summary prose">{profile.summary}</p>
            <dl className="metadata profile-meta">
              {profile.aliases && profile.aliases.length > 0 && (
                <div>
                  <dt>별칭</dt>
                  <dd>{profile.aliases.join(', ')}</dd>
                </div>
              )}
              <div>
                <dt>지역</dt>
                <dd>{profile.region}</dd>
              </div>
              <div>
                <dt>소속</dt>
                <dd>{profile.affiliations.join(', ') || '없음'}</dd>
              </div>
              <div>
                <dt>버전</dt>
                <dd>
                  {profile.version} · <Timestamp value={profile.updated_at} />
                </dd>
              </div>
            </dl>
            <section className="panel">
              <h2>프로필</h2>
              <dl className="profile-fields">
                <div>
                  <dt>성격</dt>
                  <dd className="prose">{profile.personality}</dd>
                </div>
                <div>
                  <dt>말투</dt>
                  <dd className="prose">{profile.speechStyle}</dd>
                </div>
                <div>
                  <dt>배경</dt>
                  <dd className="prose">{profile.background}</dd>
                </div>
                <div>
                  <dt>관심사</dt>
                  <dd>{profile.interests?.join(', ') || '없음'}</dd>
                </div>
                <div>
                  <dt>예시 대사</dt>
                  <dd>
                    {profile.exampleLines?.length ? (
                      <ul>
                        {profile.exampleLines.map((line, index) => (
                          <li key={index} className="prose">
                            {line}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      '없음'
                    )}
                  </dd>
                </div>
              </dl>
            </section>
            <section className="panel">
              <h2>관계</h2>
              <div className="columns">
                <RelationshipList title="보낸 관계" items={profile.relationships} />
                <RelationshipList title="받은 관계" items={profile.received_relationships} />
              </div>
            </section>
            <section className="panel">
              <h2>참여한 대화방</h2>
              {profile.rooms.length ? (
                <ul className="records">
                  {profile.rooms.map((room) => (
                    <li key={room.id}>
                      <a href={roomPath(room.id)}>{room.title}</a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">참여한 대화방이 없습니다.</p>
              )}
            </section>
            <section className="panel">
              <h2>기억</h2>
              {profile.memories.length ? (
                <ul className="records">
                  {profile.memories.map((memory, index) => (
                    <li key={index}>
                      <p className="prose">{memory.content}</p>
                      <div className="record-meta">
                        <Timestamp value={memory.created_at} />
                        {memory.about.length > 0 && (
                          <span>관련 인물 · {memory.about.join(', ')}</span>
                        )}
                        {memory.room_id && <a href={roomPath(memory.room_id)}>대화방 보기</a>}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">저장된 기억이 없습니다.</p>
              )}
            </section>
          </>
        )}
      </Load>
    </>
  );
}

import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { RelationEdge, Relations } from './api.js';
import { layoutRelations } from './relations-layout.js';
import { Load, personaPath } from './shared.js';

const nodeRadius = 13;

function edgePath(start: { x: number; y: number }, end: { x: number; y: number }, bend: number) {
  if (start === end) {
    const { x, y } = start;
    const reach = 32 + bend;
    return `M ${x - 9} ${y - 10} C ${x - reach} ${y - reach}, ${x + reach} ${y - reach}, ${x + 9} ${y - 10}`;
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const cx = (start.x + end.x) / 2 - (dy / distance) * bend;
  const cy = (start.y + end.y) / 2 + (dx / distance) * bend;
  // 화살표의 끝을 인물 원의 테두리 바깥에 둔다.
  const trim = (point: typeof start) => {
    const scale = (nodeRadius + 2) / Math.hypot(cx - point.x, cy - point.y);
    return `${point.x + (cx - point.x) * scale} ${point.y + (cy - point.y) * scale}`;
  };
  return `M ${trim(start)} Q ${cx} ${cy}, ${trim(end)}`;
}

function onSelectKey(event: KeyboardEvent<SVGGElement>, select: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    select();
  }
}

function RelationTable({ edges, names }: { edges: RelationEdge[]; names: Map<string, string> }) {
  if (!edges.length) return <p className="muted">등록된 관계가 없습니다.</p>;

  return (
    <table>
      <thead>
        <tr>
          <th scope="col">보낸 인물</th>
          <th scope="col">받은 인물</th>
          <th scope="col">설명</th>
        </tr>
      </thead>
      <tbody>
        {edges.map(({ from, to, description, missing }, index) => (
          <tr key={index}>
            <td>
              <a href={personaPath(from)}>{names.get(from)}</a>
            </td>
            <td>
              {missing ? (
                <>
                  알 수 없는 인물 <span className="muted">({to})</span>
                </>
              ) : (
                <a href={personaPath(to)}>{names.get(to)}</a>
              )}
            </td>
            <td className="prose">{description}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Selection = { slug: string } | { edgeIndex: number };

function RelationGraph({ nodes, edges }: Relations) {
  const [selection, setSelection] = useState<Selection>();
  const names = new Map(nodes.map(({ slug, name }) => [slug, name]));
  if (!nodes.length) return <p className="notice">표시할 인물이 없습니다.</p>;

  const visibleEdges = edges.filter(({ missing }) => !missing);
  const radius = Math.max(105, (nodes.length * 44) / (2 * Math.PI));
  const size = 2 * (radius + 54);
  const points = layoutRelations(nodes.length, { x: size / 2, y: size / 2 }, radius);
  const positions = new Map(nodes.map(({ slug }, index) => [slug, points[index]!]));
  const edgeCounts = new Map<string, number>();
  const edgeKey = (from: string, to: string) => JSON.stringify([from, to]);
  visibleEdges.forEach(({ from, to }) => {
    const key = edgeKey(from, to);
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
  });
  const drawn = new Map<string, number>();
  const selectedEdge =
    selection && 'edgeIndex' in selection ? visibleEdges[selection.edgeIndex] : undefined;
  const selectedSlug = selection && 'slug' in selection ? selection.slug : undefined;
  const related = selectedSlug
    ? visibleEdges.filter(({ from, to }) => from === selectedSlug || to === selectedSlug)
    : [];

  return (
    <>
      <section className="panel">
        <p className="muted graph-help">인물이나 화살표를 선택하면 관계 설명을 볼 수 있습니다.</p>
        <svg
          className="graph"
          viewBox={`0 0 ${size} ${size}`}
          role="group"
          aria-label="인물 관계도"
        >
          <defs>
            <marker
              id="arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
            </marker>
          </defs>
          {visibleEdges.map(({ from, to }, index) => {
            const start = positions.get(from);
            const end = positions.get(to);
            if (!start || !end) return null;
            const key = edgeKey(from, to);
            const count = drawn.get(key) ?? 0;
            drawn.set(key, count + 1);
            const curved = edgeCounts.has(edgeKey(to, from)) || (edgeCounts.get(key) ?? 0) > 1;
            const path = edgePath(start, end, curved ? 16 + count * 14 : 0);
            const select = () => setSelection({ edgeIndex: index });
            const label = `${names.get(from)} → ${names.get(to)}`;
            return (
              <g
                key={index}
                className="graph-edge"
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={selectedEdge === visibleEdges[index]}
                onClick={select}
                onKeyDown={(event) => onSelectKey(event, select)}
              >
                <title>{label}</title>
                <path className="edge-hit" d={path} />
                <path className="edge-line" d={path} markerEnd="url(#arrow)" />
              </g>
            );
          })}
          {nodes.map(({ slug, name }, index) => {
            const { x, y } = points[index]!;
            const select = () => setSelection({ slug });
            const chars = Array.from(name);
            const label = chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : name;
            return (
              <g
                key={slug}
                className="graph-node"
                role="button"
                tabIndex={0}
                aria-label={name}
                aria-pressed={selectedSlug === slug}
                onClick={select}
                onKeyDown={(event) => onSelectKey(event, select)}
              >
                <title>{name}</title>
                <circle cx={x} cy={y} r={nodeRadius} />
                <text x={x} y={y + nodeRadius + 14} textAnchor="middle">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="relation-selection" aria-live="polite">
          {selectedEdge && (
            <>
              <h2>
                {names.get(selectedEdge.from)} → {names.get(selectedEdge.to)}
              </h2>
              <p className="prose">{selectedEdge.description}</p>
            </>
          )}
          {selectedSlug && (
            <>
              <h2>
                <a href={personaPath(selectedSlug)}>{names.get(selectedSlug)}</a>
              </h2>
              <RelationTable edges={related} names={names} />
            </>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>관계 목록</h2>
        <RelationTable edges={edges} names={names} />
      </section>
    </>
  );
}

export function RelationsPage() {
  return (
    <>
      <h1>관계도</h1>
      <Load<Relations> path="relations">{(relations) => <RelationGraph {...relations} />}</Load>
    </>
  );
}

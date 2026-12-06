import { useMemo } from 'react';
import type { MemoryGraphSnapshot } from '@titan/types';

/**
 * MemoryGraph - the knowledge-graph canvas (010 section 14 / 016
 * Phase 8: Knowledge Graph). Deterministic SVG layout: nodes sit on a
 * golden-angle spiral ordered by category, high-importance memories
 * pull toward the centre, hubs grow with their degree; edges carry
 * their relationship type, CONTRADICTS renders as a red dashed line.
 * No physics simulation - the same graph always draws the same way.
 */

/** Category palette (010 section 8). */
export const MEMORY_TYPE_COLORS: Readonly<Record<string, string>> = {
  FACT: '#38bdf8',
  DECISION: '#a78bfa',
  TASK: '#f472b6',
  PROJECT: '#fbbf24',
  CONVERSATION: '#34d399',
  DOCUMENT: '#60a5fa',
  OBSERVATION: '#94a3b8',
  RELATIONSHIP: '#f87171',
  PREDICTION: '#2dd4bf',
  INSIGHT: '#facc15',
};

const WIDTH = 640;
const HEIGHT = 460;
const CENTER_X = WIDTH / 2;
const CENTER_Y = HEIGHT / 2;

interface NodeLayout {
  readonly x: number;
  readonly y: number;
  readonly degree: number;
}

/** Deterministic positions: golden-angle spiral, radius by importance and degree. */
function layoutNodes(graph: MemoryGraphSnapshot): Map<string, NodeLayout> {
  const positions = new Map<string, NodeLayout>();
  const ordered = [...graph.nodes].sort((a, b) =>
    a.type === b.type ? a.id.localeCompare(b.id) : a.type.localeCompare(b.type),
  );
  const degree = new Map<string, number>();
  for (const link of graph.links) {
    degree.set(link.sourceId, (degree.get(link.sourceId) ?? 0) + 1);
    degree.set(link.targetId, (degree.get(link.targetId) ?? 0) + 1);
  }
  ordered.forEach((node, index) => {
    const angle = (index * 2.399963) % (Math.PI * 2);
    const radius = 210 - (node.importance / 100) * 110 - Math.min(30, (degree.get(node.id) ?? 0) * 8);
    positions.set(node.id, {
      x: CENTER_X + radius * Math.cos(angle) * 1.25,
      y: CENTER_Y + radius * Math.sin(angle) * 0.85,
      degree: degree.get(node.id) ?? 0,
    });
  });
  return positions;
}

export function MemoryGraph({
  graph,
  activeMemoryId,
  onSelect,
}: {
  graph: MemoryGraphSnapshot;
  activeMemoryId: string | null;
  onSelect: (id: string) => void;
}) {
  const positions = useMemo(() => layoutNodes(graph), [graph]);

  if (graph.nodes.length === 0) {
    return (
      <div
        data-testid="memory-graph-empty"
        className="flex h-full min-h-64 items-center justify-center text-xs text-muted-foreground"
      >
        The knowledge graph appears once memories exist and are linked.
      </div>
    );
  }

  return (
    <div className="scrollbar-thin h-full overflow-auto">
      <svg
        data-testid="memory-graph"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="min-h-64 w-full"
        role="img"
        aria-label="Memory knowledge graph"
      >
        {graph.links.map((link) => {
          const from = positions.get(link.sourceId);
          const to = positions.get(link.targetId);
          if (!from || !to) return null;
          const contradicting = link.type === 'CONTRADICTS';
          return (
            <g key={link.id} data-testid="memory-graph-edge">
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={contradicting ? '#ef4444' : 'currentColor'}
                className={contradicting ? 'text-destructive' : 'text-muted-foreground'}
                strokeWidth={0.6 + (link.strength / 100) * 1.6}
                strokeDasharray={contradicting ? '5 4' : undefined}
                opacity={0.55}
              >
                <title>{`${link.type} (strength ${link.strength})`}</title>
              </line>
            </g>
          );
        })}

        {graph.nodes.map((node) => {
          const position = positions.get(node.id);
          if (!position) return null;
          const color = MEMORY_TYPE_COLORS[node.type] ?? '#94a3b8';
          const radius = 7 + Math.min(9, position.degree * 2.5);
          const active = node.id === activeMemoryId;
          return (
            <g
              key={node.id}
              data-testid={`memory-graph-node-${node.id}`}
              transform={`translate(${position.x}, ${position.y})`}
              onClick={() => onSelect(node.id)}
              className="cursor-pointer"
              opacity={node.archived ? 0.35 : 1}
            >
              <circle
                r={radius}
                fill={node.archived ? 'transparent' : color}
                stroke={active ? '#0ea5e9' : color}
                strokeWidth={active ? 3 : 1}
                strokeDasharray={node.archived ? '3 3' : undefined}
              >
                <title>
                  {`${node.title} — ${node.type}${node.archived ? ' (archived)' : ''} · importance ${node.importance}`}
                </title>
              </circle>
              {node.pinned ? (
                <circle r={radius + 4} fill="none" stroke="#f59e0b" strokeWidth={1.4} strokeDasharray="2 3" />
              ) : null}
              <text
                y={radius + 12}
                textAnchor="middle"
                className="fill-current text-[9px] text-muted-foreground"
              >
                {node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-2 px-4 pb-3 pt-1">
        {Object.keys(MEMORY_TYPE_COLORS)
          .filter((type) => graph.nodes.some((node) => node.type === type))
          .map((type) => (
            <span key={type} className="flex items-center gap-1 text-[9px] text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: MEMORY_TYPE_COLORS[type] }}
              />
              {type}
            </span>
          ))}
      </div>
    </div>
  );
}

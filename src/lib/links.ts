import { estimateNodeHeight, NODE_WIDTH } from './layout';
import type { ThinkingCanvas, ThoughtNode } from '../types';

const WIKILINK_REGEX = /\[\[([^[\]|#]+?)(?:\|([^[\]]+?))?\]\]/g;
const TAG_REGEX = /(?:^|[\s(])#([a-zA-Z][a-zA-Z0-9_-]{1,31})\b/g;

export interface ParsedWikilink {
  raw: string;
  target: string;
  alias: string;
}

export function extractWikilinks(text: string): ParsedWikilink[] {
  if (!text) return [];
  const results: ParsedWikilink[] = [];
  const seen = new Set<string>();
  WIKILINK_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = WIKILINK_REGEX.exec(text)) !== null) {
    const target = match[1].trim();
    const alias = (match[2] ?? match[1]).trim();
    const key = target.toLowerCase();
    if (target && !seen.has(key)) {
      seen.add(key);
      results.push({ raw: match[0], target, alias });
    }
  }
  return results;
}

export function extractTags(text: string): string[] {
  if (!text) return [];
  // Strip fenced code blocks and inline code so code syntax isn't treated as tags
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  const results: string[] = [];
  const seen = new Set<string>();
  TAG_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TAG_REGEX.exec(cleaned)) !== null) {
    const tag = match[1].toLowerCase();
    // Skip 3- or 6-digit hex colors if somehow matched
    if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(tag)) continue;
    if (!seen.has(tag)) {
      seen.add(tag);
      results.push(tag);
    }
  }
  return results;
}

export function appendWikilinkToText(text: string, targetTitle: string): string {
  const cleanTarget = targetTitle.trim().replace(/[[\]|]/g, '');
  if (!cleanTarget) return text;
  const existing = extractWikilinks(text);
  if (existing.some((l) => l.target.toLowerCase() === cleanTarget.toLowerCase())) {
    return text;
  }
  const token = `[[${cleanTarget}]]`;
  const trimmed = text.trimEnd();
  if (!trimmed) return `Related: ${token}`;
  if (trimmed.includes('Related:')) {
    return `${trimmed} · ${token}`;
  }
  return `${trimmed}\n\nRelated: ${token}`;
}

export function findCanvasByTitle(
  title: string,
  canvases: ThinkingCanvas[],
): ThinkingCanvas | undefined {
  const norm = title.trim().toLowerCase();
  return canvases.find((c) => c.title.trim().toLowerCase() === norm);
}

export interface CanvasBacklink {
  sourceCanvasId: string;
  sourceCanvasTitle: string;
  sourceNodeId?: string;
  excerpt: string;
}

export function computeCanvasLinksAndBacklinks(
  activeCanvas: ThinkingCanvas | null,
  canvases: ThinkingCanvas[],
  nodesByCanvas: Record<string, ThoughtNode[]>,
): {
  outgoing: Array<{ targetTitle: string; targetCanvas: ThinkingCanvas | null }>;
  backlinks: CanvasBacklink[];
  tags: string[];
} {
  if (!activeCanvas) {
    return { outgoing: [], backlinks: [], tags: [] };
  }

  const activeTitleLower = activeCanvas.title.trim().toLowerCase();
  const activeNodes = nodesByCanvas[activeCanvas.id] ?? [];

  // Outgoing wikilinks and tags from active canvas
  const outgoingMap = new Map<string, { targetTitle: string; targetCanvas: ThinkingCanvas | null }>();
  const tagSet = new Set<string>();

  const collectFromText = (text: string) => {
    for (const link of extractWikilinks(text)) {
      const key = link.target.toLowerCase();
      if (key === activeTitleLower) continue;
      if (!outgoingMap.has(key)) {
        outgoingMap.set(key, {
          targetTitle: link.target,
          targetCanvas: findCanvasByTitle(link.target, canvases) ?? null,
        });
      }
    }
    for (const tag of extractTags(text)) {
      tagSet.add(tag);
    }
  };

  collectFromText(activeCanvas.description);
  for (const n of activeNodes) {
    collectFromText(n.question);
    collectFromText(n.answer);
  }

  // Incoming backlinks from all other canvases
  const backlinks: CanvasBacklink[] = [];
  for (const other of canvases) {
    if (other.id === activeCanvas.id) continue;
    const descLinks = extractWikilinks(other.description);
    if (descLinks.some((l) => l.target.toLowerCase() === activeTitleLower)) {
      backlinks.push({
        sourceCanvasId: other.id,
        sourceCanvasTitle: other.title,
        excerpt: other.description.slice(0, 120),
      });
    }
    const otherNodes = nodesByCanvas[other.id] ?? [];
    for (const node of otherNodes) {
      const links = [
        ...extractWikilinks(node.question),
        ...extractWikilinks(node.answer),
      ];
      if (links.some((l) => l.target.toLowerCase() === activeTitleLower)) {
        backlinks.push({
          sourceCanvasId: other.id,
          sourceCanvasTitle: other.title,
          sourceNodeId: node.id,
          excerpt: node.question.slice(0, 120),
        });
      }
    }
  }

  return {
    outgoing: Array.from(outgoingMap.values()),
    backlinks,
    tags: Array.from(tagSet),
  };
}

/**
 * Exports a thinking canvas into the open JSON Canvas 1.0 format (.canvas),
 * natively readable by Obsidian Canvas.
 */
export function exportToObsidianCanvas(
  canvas: ThinkingCanvas,
  nodes: ThoughtNode[],
): string {
  const nodeIds = new Set(nodes.map((n) => n.id));

  const jsonNodes = nodes.map((n) => {
    const headerParts: string[] = [];
    if (n.branchType === 'excerpt' && n.quoteText) {
      headerParts.push(`> "${n.quoteText}"`, '');
    }
    headerParts.push(`### ${n.question}`);
    if (n.answer) {
      headerParts.push('', n.answer);
    }
    return {
      id: n.id,
      type: 'text',
      x: Math.round(n.x),
      y: Math.round(n.y),
      width: NODE_WIDTH,
      height: Math.max(200, Math.round(estimateNodeHeight(n))),
      color: n.branchType === 'excerpt' ? '3' : n.branchType === 'root' ? '5' : undefined,
      text: headerParts.join('\n'),
    };
  });

  const jsonEdges = nodes
    .filter((n) => n.parentId && nodeIds.has(n.parentId))
    .map((n) => ({
      id: `edge_${n.parentId}_${n.id}`,
      fromNode: n.parentId,
      fromSide: 'right',
      toNode: n.id,
      toSide: 'left',
      color: n.branchType === 'excerpt' ? '3' : '5',
      label:
        n.branchType === 'excerpt' && n.quoteText
          ? `"${n.quoteText.slice(0, 36)}${n.quoteText.length > 36 ? '...' : ''}"`
          : undefined,
    }));

  return JSON.stringify(
    {
      nodes: jsonNodes,
      edges: jsonEdges,
      metadata: {
        title: canvas.title,
        exportedFrom: 'Canopy',
      },
    },
    null,
    2,
  );
}

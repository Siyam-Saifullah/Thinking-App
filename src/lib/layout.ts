import type { ThinkingCanvas, ThoughtNode } from '../types';

export const NODE_WIDTH = 392;
export const HORIZONTAL_GAP = 128;
export const VERTICAL_GAP = 44;

export type ChildPlacement = 'below' | 'side';

export function estimateNodeHeight(
  node: Pick<ThoughtNode, 'collapsed' | 'answer' | 'quoteText' | 'question'>,
): number {
  if (node.collapsed) {
    return 118;
  }
  const quoteLines = node.quoteText ? Math.min(3, Math.ceil(node.quoteText.length / 55)) : 0;
  const questionLines = Math.min(4, Math.max(1, Math.ceil(node.question.length / 44)));
  const answerChars = node.answer.length;
  const estimatedAnswerPx = Math.min(340, Math.max(108, Math.ceil(answerChars / 52) * 21));
  return 132 + quoteLines * 22 + questionLines * 24 + estimatedAnswerPx;
}

export function isVerticalContinuation(parent: ThoughtNode, child: ThoughtNode): boolean {
  if (child.branchType === 'excerpt') return false;
  return Math.abs(child.x - parent.x) < NODE_WIDTH * 0.55 && child.y >= parent.y + 40;
}

export function getLineagePath(nodeId: string, nodes: ThoughtNode[]): ThoughtNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chain: ThoughtNode[] = [];
  const visited = new Set<string>();
  let current = byId.get(nodeId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }

  return chain.reverse();
}

export function getDescendantIds(rootId: string, nodes: ThoughtNode[]): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = childrenMap.get(n.parentId) ?? [];
    list.push(n.id);
    childrenMap.set(n.parentId, list);
  }

  const result: string[] = [];
  const stack = [...(childrenMap.get(rootId) ?? [])];
  const visited = new Set<string>([rootId]);

  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    result.push(id);
    const next = childrenMap.get(id);
    if (next) stack.push(...next);
  }

  return result;
}

export function computeChildPosition(
  parent: ThoughtNode,
  existingNodes: ThoughtNode[],
  placement: ChildPlacement = 'side',
  measuredParentHeight?: number,
  anchorOffsetY?: number,
): { x: number; y: number } {
  const parentHeight = measuredParentHeight ?? estimateNodeHeight(parent);
  const newEstimatedHeight = 250;

  if (placement === 'below') {
    const targetX = parent.x;
    let targetY = parent.y + parentHeight + VERTICAL_GAP;

    // Avoid overlapping any card already sitting in this vertical column
    let guard = 0;
    while (guard < 30) {
      const collision = existingNodes.find((other) => {
        if (other.id === parent.id) return false;
        const xOverlap = Math.abs(other.x - targetX) < NODE_WIDTH * 0.72;
        if (!xOverlap) return false;
        const otherHeight = estimateNodeHeight(other);
        return (
          targetY < other.y + otherHeight + VERTICAL_GAP &&
          targetY + newEstimatedHeight + VERTICAL_GAP > other.y
        );
      });
      if (!collision) break;
      targetY = collision.y + estimateNodeHeight(collision) + VERTICAL_GAP;
      guard++;
    }

    return { x: Math.round(targetX), y: Math.round(targetY) };
  }

  // Side branch (highlighted excerpt OR free side branch to the right)
  const targetX = parent.x + NODE_WIDTH + HORIZONTAL_GAP;
  const sideSiblings = existingNodes.filter(
    (n) => n.parentId === parent.id && !isVerticalContinuation(parent, n),
  );

  let targetY =
    typeof anchorOffsetY === 'number'
      ? Math.max(parent.y - 24, parent.y + anchorOffsetY - 56)
      : parent.y;

  if (sideSiblings.length > 0 && typeof anchorOffsetY !== 'number') {
    const lowestSibling = sideSiblings.reduce((lowest, current) =>
      current.y > lowest.y ? current : lowest,
    );
    targetY = lowestSibling.y + estimateNodeHeight(lowestSibling) + VERTICAL_GAP;
  }

  let guard = 0;
  while (guard < 30) {
    const collision = existingNodes.find((other) => {
      const xOverlap = Math.abs(other.x - targetX) < NODE_WIDTH + 32;
      if (!xOverlap) return false;
      const otherHeight = estimateNodeHeight(other);
      return (
        targetY < other.y + otherHeight + VERTICAL_GAP &&
        targetY + newEstimatedHeight + VERTICAL_GAP > other.y
      );
    });
    if (!collision) break;
    targetY = collision.y + estimateNodeHeight(collision) + VERTICAL_GAP;
    guard++;
  }

  return { x: Math.round(targetX), y: Math.round(targetY) };
}

export function computeNewRootPosition(existingNodes: ThoughtNode[]): { x: number; y: number } {
  const roots = existingNodes.filter((n) => !n.parentId);
  if (roots.length === 0) {
    return { x: 80, y: 120 };
  }
  let maxBottom = 0;
  for (const node of existingNodes) {
    maxBottom = Math.max(maxBottom, node.y + estimateNodeHeight(node));
  }
  return { x: 80, y: Math.round(maxBottom + 96) };
}

/**
 * 2D Thinking Tree Auto-Layout:
 * - Linear follow-ups stack cleanly directly BELOW their parent in the same column.
 * - Highlighted excerpt branches and free side-branches fan out cleanly to the RIGHT.
 */
export function autoLayoutTree(nodes: ThoughtNode[]): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const verticalChildMap = new Map<string, ThoughtNode>();
  const sideChildrenMap = new Map<string, ThoughtNode[]>();

  const childrenByParent = new Map<string, ThoughtNode[]>();
  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId)) {
      const list = childrenByParent.get(node.parentId) ?? [];
      list.push(node);
      childrenByParent.set(node.parentId, list);
    }
  }

  for (const [parentId, list] of childrenByParent.entries()) {
    list.sort((a, b) => a.createdAtMs - b.createdAtMs);
    const parent = byId.get(parentId)!;
    const sides: ThoughtNode[] = [];
    let primaryVertical: ThoughtNode | null = null;

    for (const child of list) {
      if (child.branchType === 'followup' && !primaryVertical) {
        // Keep the first follow-up (or one already positioned below) stacked vertically
        if (isVerticalContinuation(parent, child) || list.every((c) => c.branchType !== 'followup' || !isVerticalContinuation(parent, c))) {
          primaryVertical = child;
          continue;
        }
      }
      sides.push(child);
    }

    if (primaryVertical) {
      verticalChildMap.set(parentId, primaryVertical);
    }
    if (sides.length > 0) {
      sideChildrenMap.set(parentId, sides);
    }
  }

  const roots = nodes
    .filter((n) => !n.parentId || !byId.has(n.parentId))
    .sort((a, b) => a.createdAtMs - b.createdAtMs);

  const visited = new Set<string>();

  function placeColumn(node: ThoughtNode, colX: number, startY: number): number {
    if (visited.has(node.id)) return startY;
    visited.add(node.id);

    const ownHeight = estimateNodeHeight(node);
    positions.set(node.id, { x: Math.round(colX), y: Math.round(startY) });

    let blockBottom = startY + ownHeight;

    // Place side branches (excerpts & free side branches) to the right
    const sides = sideChildrenMap.get(node.id) ?? [];
    if (sides.length > 0) {
      let sideY = startY;
      for (const sideChild of sides) {
        const sideEnd = placeColumn(sideChild, colX + NODE_WIDTH + HORIZONTAL_GAP, sideY);
        sideY = sideEnd + VERTICAL_GAP;
        blockBottom = Math.max(blockBottom, sideEnd);
      }
    }

    // Place vertical follow-up continuation cleanly underneath
    const nextVertical = verticalChildMap.get(node.id);
    if (nextVertical) {
      const nextStartY = Math.max(startY + ownHeight + VERTICAL_GAP, blockBottom + VERTICAL_GAP);
      blockBottom = Math.max(blockBottom, placeColumn(nextVertical, colX, nextStartY));
    }

    return blockBottom;
  }

  let cursorY = 80;
  for (const root of roots) {
    const endY = placeColumn(root, 80, cursorY);
    cursorY = endY + 96;
  }

  return positions;
}

export function exportCanvasToMarkdown(canvas: ThinkingCanvas, nodes: ThoughtNode[]): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenMap = new Map<string, ThoughtNode[]>();

  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId)) {
      const list = childrenMap.get(node.parentId) ?? [];
      list.push(node);
      childrenMap.set(node.parentId, list);
    }
  }
  for (const list of childrenMap.values()) {
    list.sort((a, b) => a.createdAtMs - b.createdAtMs);
  }

  const roots = nodes
    .filter((n) => !n.parentId || !byId.has(n.parentId))
    .sort((a, b) => a.createdAtMs - b.createdAtMs);

  const lines: string[] = [`# ${canvas.title}`];
  if (canvas.description) {
    lines.push('', canvas.description);
  }

  function renderSubtree(node: ThoughtNode, depth: number, visited: Set<string>) {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    const headingLevel = Math.min(6, depth + 2);
    const prefix = '#'.repeat(headingLevel);
    const kindLabel =
      node.branchType === 'root'
        ? 'Root Question'
        : node.branchType === 'excerpt'
          ? 'Excerpt Branch'
          : 'Follow-up';

    lines.push('', `${prefix} ${node.question}`);
    lines.push(`*${kindLabel}*`);
    if (node.quoteText) {
      lines.push('', `> "${node.quoteText}"`);
    }
    if (node.answer) {
      lines.push('', node.answer);
    }

    const children = childrenMap.get(node.id) ?? [];
    for (const child of children) {
      renderSubtree(child, depth + 1, visited);
    }
  }

  const visited = new Set<string>();
  for (const root of roots) {
    renderSubtree(root, 0, visited);
  }

  return lines.join('\n');
}

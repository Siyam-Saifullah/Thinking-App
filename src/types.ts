export type BranchType = 'root' | 'followup' | 'excerpt';
export type AnswerSourceMode = 'paste' | 'api';

export interface ThinkingCanvas {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ThoughtNode {
  id: string;
  ownerId: string;
  canvasId: string;
  parentId: string;
  branchType: BranchType;
  quoteText: string;
  question: string;
  answer: string;
  x: number;
  y: number;
  collapsed: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  isStreaming?: boolean;
  error?: string;
}

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface TextSelectionDraft {
  nodeId: string;
  quoteText: string;
  anchorX: number;
  anchorY: number;
}

export const SCHEMA_LIMITS = {
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  TITLE_MAX: 140,
  DESCRIPTION_MAX: 400,
  QUOTE_MAX: 1200,
  QUESTION_MAX: 4000,
  ANSWER_MAX: 25000,
  COORD_MIN: -50000,
  COORD_MAX: 50000,
} as const;

export function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(SCHEMA_LIMITS.COORD_MIN, Math.min(SCHEMA_LIMITS.COORD_MAX, Math.round(value)));
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function createNodeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${randomPart}`;
}

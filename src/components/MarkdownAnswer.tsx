import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { BranchAccentPalette } from '../lib/branchColors';
import { EXCERPT_BRANCH_PALETTES } from '../lib/branchColors';
import type { TextSelectionDraft } from '../types';

export interface ExcerptBranchRef {
  id: string;
  quoteText: string;
  question: string;
  palette?: BranchAccentPalette;
}

interface MarkdownAnswerProps {
  nodeId: string;
  content: string;
  excerptBranches: ExcerptBranchRef[];
  hoveredBranchId: string | null;
  onTextSelect?: (draft: TextSelectionDraft) => void;
  onFocusBranch: (branchId: string) => void;
  onHoverBranch: (branchId: string | null) => void;
  onOpenWikilink?: (targetTitle: string) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderWikilinksInText(
  text: string,
  onOpenWikilink?: (targetTitle: string) => void,
): React.ReactNode {
  if (!text || !text.includes('[[')) return text;
  const parts = text.split(/(\[\[[^[\]]+\]\])/g);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) => {
    const match = part.match(/^\[\[([^[\]|#]+?)(?:\|([^[\]]+?))?\]\]$/);
    if (!match) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    const target = match[1].trim();
    const display = (match[2] ?? match[1]).trim();
    return (
      <button
        key={`wl_${idx}_${target}`}
        type="button"
        title={`Open linked chat: ${target}`}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onOpenWikilink?.(target);
        }}
        className="inline font-medium text-violet-700 dark:text-violet-400 underline decoration-violet-400/70 underline-offset-2 hover:text-violet-900 dark:hover:text-violet-300 hover:decoration-violet-600 transition-colors cursor-pointer"
      >
        {display}
      </button>
    );
  });
}

function highlightTextString(
  text: string,
  branches: ExcerptBranchRef[],
  hoveredBranchId: string | null,
  onFocusBranch: (id: string) => void,
  onHoverBranch: (id: string | null) => void,
  onOpenWikilink?: (targetTitle: string) => void,
): React.ReactNode {
  if (!text) return text;

  const valid = branches
    .filter((b) => b.quoteText.trim().length >= 2)
    .sort((a, b) => b.quoteText.length - a.quoteText.length);

  if (valid.length === 0) {
    return renderWikilinksInText(text, onOpenWikilink);
  }

  const pattern = new RegExp(`(${valid.map((b) => escapeRegExp(b.quoteText.trim())).join('|')})`, 'gi');
  const parts = text.split(pattern);
  if (parts.length <= 1) {
    return renderWikilinksInText(text, onOpenWikilink);
  }

  return parts.map((part, index) => {
    const matched = valid.find((b) => b.quoteText.trim().toLowerCase() === part.toLowerCase());
    if (!matched) {
      return (
        <React.Fragment key={index}>
          {renderWikilinksInText(part, onOpenWikilink)}
        </React.Fragment>
      );
    }
    const isHovered = hoveredBranchId === matched.id;
    const palette = matched.palette ?? EXCERPT_BRANCH_PALETTES[0];
    return (
      <mark
        key={`${matched.id}_${index}`}
        data-excerpt-branch-id={matched.id}
        role="button"
        tabIndex={0}
        title={`Jump to branch: ${matched.question}`}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onFocusBranch(matched.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onFocusBranch(matched.id);
          }
        }}
        onMouseEnter={() => onHoverBranch(matched.id)}
        onMouseLeave={() => onHoverBranch(null)}
        className={`rounded-xs px-0.5 text-inherit border-b-2 transition-colors cursor-pointer ${
          isHovered ? palette.markHoverClass : palette.markClass
        }`}
      >
        {part}
      </mark>
    );
  });
}

function injectHighlights(
  children: React.ReactNode,
  branches: ExcerptBranchRef[],
  hoveredBranchId: string | null,
  onFocusBranch: (id: string) => void,
  onHoverBranch: (id: string | null) => void,
  onOpenWikilink?: (targetTitle: string) => void,
): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === 'string') {
      return highlightTextString(
        child,
        branches,
        hoveredBranchId,
        onFocusBranch,
        onHoverBranch,
        onOpenWikilink,
      );
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.props.children) {
      return React.cloneElement(child, {
        ...child.props,
        children: injectHighlights(
          child.props.children,
          branches,
          hoveredBranchId,
          onFocusBranch,
          onHoverBranch,
          onOpenWikilink,
        ),
      });
    }
    return child;
  });
}

export function MarkdownAnswer({
  nodeId,
  content,
  excerptBranches,
  hoveredBranchId,
  onTextSelect,
  onFocusBranch,
  onHoverBranch,
  onOpenWikilink,
}: MarkdownAnswerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastTouchTimerRef = useRef<number | null>(null);

  const emitSelectionIfInside = useCallback(() => {
    if (!onTextSelect || !containerRef.current) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;

    const selectedText = selection.toString().replace(/\s+/g, ' ').trim();
    if (selectedText.length < 2) return;

    const range = selection.getRangeAt(0);
    if (!containerRef.current.contains(range.commonAncestorContainer)) return;

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    onTextSelect({
      nodeId,
      quoteText: selectedText.slice(0, 1200),
      anchorX: rect.left + rect.width / 2,
      anchorY: rect.top,
    });
  }, [nodeId, onTextSelect]);

  const handleMouseUp = (e: React.MouseEvent) => {
    e.stopPropagation();
    emitSelectionIfInside();
  };

  // Support mobile touch selection handles (iOS Safari / Android Chrome)
  useEffect(() => {
    if (!onTextSelect) return;
    const isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    if (!isTouchDevice) return;

    const handleSelectionChange = () => {
      if (lastTouchTimerRef.current) {
        window.clearTimeout(lastTouchTimerRef.current);
      }
      lastTouchTimerRef.current = window.setTimeout(() => {
        emitSelectionIfInside();
      }, 320);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (lastTouchTimerRef.current) {
        window.clearTimeout(lastTouchTimerRef.current);
      }
    };
  }, [onTextSelect, emitSelectionIfInside]);

  const components = useMemo(
    () => ({
      p: ({ children }: { children?: React.ReactNode }) => (
        <p>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </p>
      ),
      li: ({ children }: { children?: React.ReactNode }) => (
        <li>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </li>
      ),
      strong: ({ children }: { children?: React.ReactNode }) => (
        <strong>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </strong>
      ),
      em: ({ children }: { children?: React.ReactNode }) => (
        <em>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </em>
      ),
      blockquote: ({ children }: { children?: React.ReactNode }) => (
        <blockquote>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </blockquote>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td>
          {injectHighlights(
            children,
            excerptBranches,
            hoveredBranchId,
            onFocusBranch,
            onHoverBranch,
            onOpenWikilink,
          )}
        </td>
      ),
    }),
    [excerptBranches, hoveredBranchId, onFocusBranch, onHoverBranch, onOpenWikilink],
  );

  return (
    <div
      ref={containerRef}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={handleMouseUp}
      className="thought-prose select-text cursor-text break-words"
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

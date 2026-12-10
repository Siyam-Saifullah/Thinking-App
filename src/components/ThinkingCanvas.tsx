import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ChevronRight,
  CornerDownRight,
  GitBranch,
  LayoutGrid,
  Map as MapIcon,
  Maximize,
  Minus,
  Plus,
} from 'lucide-react';
import { getExcerptPaletteByIndex, type BranchAccentPalette } from '../lib/branchColors';
import {
  estimateNodeHeight,
  getLineagePath,
  isVerticalContinuation,
  NODE_WIDTH,
  type ChildPlacement,
} from '../lib/layout';
import type { AnswerSourceMode, CanvasViewport, TextSelectionDraft, ThoughtNode } from '../types';
import { ThoughtCard } from './ThoughtCard';
import type { ExcerptBranchRef } from './MarkdownAnswer';

interface ThinkingCanvasProps {
  nodes: ThoughtNode[];
  selectedNodeId: string | null;
  answerMode: AnswerSourceMode;
  darkMode?: boolean;
  onChangeAnswerMode: (mode: AnswerSourceMode) => void;
  viewport: CanvasViewport;
  onViewportChange: React.Dispatch<React.SetStateAction<CanvasViewport>>;
  onSelectNode: (nodeId: string | null) => void;
  onNodeDragMove: (nodeId: string, x: number, y: number) => void;
  onNodeDragEnd: (nodeId: string, x: number, y: number) => void;
  onAskRoot: (question: string, pastedAnswer?: string, modeOverride?: AnswerSourceMode) => void;
  onLoadExample: () => void;
  onOpenFollowUp: (nodeId: string, placement: ChildPlacement) => void;
  onOpenNewRootModal: () => void;
  onTextSelect: (draft: TextSelectionDraft) => void;
  onToggleCollapse: (nodeId: string) => void;
  onOpenReader: (nodeId: string) => void;
  onRegenerate: (nodeId: string) => void;
  onStopStream: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onSavePastedAnswer: (nodeId: string, answer: string) => void;
  onCopyNodePrompt: (nodeId: string) => Promise<boolean>;
  onOpenLinkModal: (nodeId: string) => void;
  onOpenWikilink: (targetTitle: string) => void;
  onAutoLayout: () => void;
  onFocusNode: (nodeId: string) => void;
  onFitView: () => void;
  hideBottomQuickBar?: boolean;
}

const STARTER_PROMPTS = [
  'Why do large language models struggle with long-horizon planning?',
  'How do central banks use interest rates to cool inflation?',
  'What makes distributed consensus algorithms like Raft reliable?',
];

export function ThinkingCanvas({
  nodes,
  selectedNodeId,
  answerMode,
  darkMode = false,
  onChangeAnswerMode,
  viewport,
  onViewportChange,
  onSelectNode,
  onNodeDragMove,
  onNodeDragEnd,
  onAskRoot,
  onLoadExample,
  onOpenFollowUp,
  onOpenNewRootModal,
  onTextSelect,
  onToggleCollapse,
  onOpenReader,
  onRegenerate,
  onStopStream,
  onDeleteNode,
  onSavePastedAnswer,
  onCopyNodePrompt,
  onOpenLinkModal,
  onOpenWikilink,
  onAutoLayout,
  onFocusNode,
  onFitView,
  hideBottomQuickBar = false,
}: ThinkingCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredBranchId, setHoveredBranchId] = useState<string | null>(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const [emptyPrompt, setEmptyPrompt] = useState('');
  const [emptyPastedAnswer, setEmptyPastedAnswer] = useState('');

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    worldMidX: number;
    worldMidY: number;
  } | null>(null);

  const panStateRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const nodeDragRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ThoughtNode[]>();
    for (const node of nodes) {
      if (!node.parentId) continue;
      const list = map.get(node.parentId) ?? [];
      list.push(node);
      map.set(node.parentId, list);
    }
    return map;
  }, [nodes]);

  // Deterministic accent color palette per highlighted excerpt branch
  const excerptPaletteByNodeId = useMemo(() => {
    const map = new Map<string, BranchAccentPalette>();
    for (const children of childrenByParent.values()) {
      const excerpts = children
        .filter((c) => c.branchType === 'excerpt')
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      excerpts.forEach((child, idx) => {
        map.set(child.id, getExcerptPaletteByIndex(idx));
      });
    }
    return map;
  }, [childrenByParent]);

  // Live DOM measurements: actual card heights (for exact vertical bottom-to-top connectors)
  // and exact vertical Y position of every <mark data-excerpt-branch-id> highlight
  const [cardMetrics, setCardMetrics] = useState<
    Record<string, { height: number; markOffsets: Record<string, number> }>
  >({});
  const scrollRafRef = useRef<number | null>(null);

  const measureCardAnchors = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const zoom = viewportRef.current.zoom || 1;
    const cardEls = container.querySelectorAll<HTMLElement>('[data-node-id]');
    const next: Record<string, { height: number; markOffsets: Record<string, number> }> = {};

    cardEls.forEach((cardEl) => {
      const id = cardEl.dataset.nodeId;
      if (!id) return;
      const height = cardEl.offsetHeight || 200;
      const cardRect = cardEl.getBoundingClientRect();
      const markOffsets: Record<string, number> = {};
      const marks = cardEl.querySelectorAll<HTMLElement>('mark[data-excerpt-branch-id]');
      marks.forEach((mark) => {
        const branchId = mark.dataset.excerptBranchId;
        if (!branchId || branchId in markOffsets) return;
        const markRect = mark.getBoundingClientRect();
        const rawY = (markRect.top + markRect.height / 2 - cardRect.top) / zoom;
        const clampedY = Math.max(88, Math.min(Math.max(88, height - 52), rawY));
        markOffsets[branchId] = Math.round(clampedY);
      });
      next[id] = { height, markOffsets };
    });

    setCardMetrics((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          const p = prev[k];
          const n = next[k];
          if (!p || p.height !== n.height) {
            same = false;
            break;
          }
          const pmKeys = Object.keys(p.markOffsets);
          const nmKeys = Object.keys(n.markOffsets);
          if (pmKeys.length !== nmKeys.length) {
            same = false;
            break;
          }
          for (const mk of nmKeys) {
            if (p.markOffsets[mk] !== n.markOffsets[mk]) {
              same = false;
              break;
            }
          }
          if (!same) break;
        }
        if (same) return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    measureCardAnchors();
    const raf = window.requestAnimationFrame(measureCardAnchors);
    return () => window.cancelAnimationFrame(raf);
  }, [nodes, measureCardAnchors]);

  const handleAnswerScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      measureCardAnchors();
    });
  }, [measureCardAnchors]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const activeLineage = useMemo(() => {
    if (!selectedNodeId) return [];
    return getLineagePath(selectedNodeId, nodes);
  }, [selectedNodeId, nodes]);

  const activeLineageIds = useMemo(
    () => new Set(activeLineage.map((n) => n.id)),
    [activeLineage],
  );

  // Wheel pan & Ctrl/Cmd+wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      // Allow scrolling inside scrollable card answer prose unless zooming
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest('.subtle-scroll');
      if (scrollable && !e.ctrlKey && !e.metaKey) {
        const canScrollY = scrollable.scrollHeight > scrollable.clientHeight;
        if (canScrollY) return;
      }

      e.preventDefault();
      const rect = el.getBoundingClientRect();

      if (e.ctrlKey || e.metaKey) {
        const pointerX = e.clientX - rect.left;
        const pointerY = e.clientY - rect.top;
        const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;

        onViewportChange((prev) => {
          const nextZoom = Math.max(0.35, Math.min(1.6, prev.zoom * zoomFactor));
          const ratio = nextZoom / prev.zoom;
          return {
            zoom: nextZoom,
            x: pointerX - (pointerX - prev.x) * ratio,
            y: pointerY - (pointerY - prev.y) * ratio,
          };
        });
      } else {
        onViewportChange((prev) => ({
          ...prev,
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onViewportChange]);

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (activePointersRef.current.size === 2) {
      // Transition cleanly into 2-finger pinch-to-zoom + pan
      panStateRef.current = null;
      nodeDragRef.current = null;
      setIsPanning(false);
      const pts = Array.from(activePointersRef.current.values());
      const rect = containerRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;
      const midX = (pts[0].x + pts[1].x) / 2 - left;
      const midY = (pts[0].y + pts[1].y) / 2 - top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const vp = viewportRef.current;
      pinchRef.current = {
        startDist: Math.max(12, dist),
        startZoom: vp.zoom,
        worldMidX: (midX - vp.x) / vp.zoom,
        worldMidY: (midY - vp.y) / vp.zoom,
      };
      return;
    }

    if (activePointersRef.current.size === 1) {
      onSelectNode(null);
      setIsPanning(true);
      panStateRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: viewportRef.current.x,
        originY: viewportRef.current.y,
      };
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const rect = containerRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;
      const midX = (pts[0].x + pts[1].x) / 2 - left;
      const midY = (pts[0].y + pts[1].y) / 2 - top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const pinch = pinchRef.current;
      const nextZoom = Math.max(0.28, Math.min(1.6, pinch.startZoom * (dist / pinch.startDist)));
      onViewportChange({
        zoom: nextZoom,
        x: midX - pinch.worldMidX * nextZoom,
        y: midY - pinch.worldMidY * nextZoom,
      });
      return;
    }

    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      const dx = (e.clientX - drag.startClientX) / viewportRef.current.zoom;
      const dy = (e.clientY - drag.startClientY) / viewportRef.current.zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        drag.moved = true;
      }
      const nextX = Math.round(drag.originX + dx);
      const nextY = Math.round(drag.originY + dy);
      drag.lastX = nextX;
      drag.lastY = nextY;
      onNodeDragMove(drag.nodeId, nextX, nextY);
      return;
    }

    if (panStateRef.current) {
      const pan = panStateRef.current;
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      onViewportChange((prev) => ({
        ...prev,
        x: pan.originX + dx,
        y: pan.originY + dy,
      }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);

    if (pinchRef.current && activePointersRef.current.size < 2) {
      pinchRef.current = null;
      if (activePointersRef.current.size === 1) {
        const remaining = Array.from(activePointersRef.current.values())[0];
        panStateRef.current = {
          startX: remaining.x,
          startY: remaining.y,
          originX: viewportRef.current.x,
          originY: viewportRef.current.y,
        };
      }
    }

    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      nodeDragRef.current = null;
      if (drag.moved) {
        onNodeDragEnd(drag.nodeId, drag.lastX, drag.lastY);
      }
      try {
        containerRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    if (activePointersRef.current.size === 0 && panStateRef.current) {
      panStateRef.current = null;
      setIsPanning(false);
    }

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }
  };

  const handleStartNodeDrag = useCallback(
    (nodeId: string, e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const node = nodeMap.get(nodeId);
      if (!node) return;
      nodeDragRef.current = {
        nodeId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: node.x,
        originY: node.y,
        lastX: node.x,
        lastY: node.y,
        moved: false,
      };
      try {
        containerRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    },
    [nodeMap],
  );

  const zoomBy = (factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cx = rect ? rect.width / 2 : 500;
    const cy = rect ? rect.height / 2 : 350;
    onViewportChange((prev) => {
      const nextZoom = Math.max(0.28, Math.min(1.6, prev.zoom * factor));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  };

  const edges = useMemo(() => {
    return nodes
      .filter((child) => child.parentId && nodeMap.has(child.parentId))
      .map((child) => {
        const parent = nodeMap.get(child.parentId)!;
        const vertical = isVerticalContinuation(parent, child);
        const isExcerpt = child.branchType === 'excerpt';
        const palette = isExcerpt ? excerptPaletteByNodeId.get(child.id) : undefined;
        const parentMetric = cardMetrics[parent.id];
        const parentHeight = parentMetric?.height ?? estimateNodeHeight(parent);

        let startX: number;
        let startY: number;
        let endX: number;
        let endY: number;
        let path: string;

        if (vertical) {
          startX = parent.x + NODE_WIDTH / 2;
          startY = parent.y + parentHeight;
          endX = child.x + NODE_WIDTH / 2;
          endY = child.y;
          const dy = Math.max(24, Math.abs(endY - startY) * 0.5);
          path = `M ${startX} ${startY} C ${startX} ${startY + dy}, ${endX} ${endY - dy}, ${endX} ${endY}`;
        } else {
          const markOffsetY = isExcerpt ? parentMetric?.markOffsets[child.id] : undefined;
          const anchorOffsetY =
            typeof markOffsetY === 'number'
              ? markOffsetY
              : isExcerpt
                ? Math.min(parentHeight - 54, 136)
                : 56;
          const isChildToLeft = child.x + NODE_WIDTH / 2 < parent.x + NODE_WIDTH / 2;
          startX = isChildToLeft ? parent.x : parent.x + NODE_WIDTH;
          startY = parent.y + anchorOffsetY;
          endX = isChildToLeft ? child.x + NODE_WIDTH : child.x;
          endY = child.y + 56;
          const dx = Math.max(58, Math.abs(endX - startX) * 0.45);
          const dir = isChildToLeft ? -1 : 1;
          path = `M ${startX} ${startY} C ${startX + dx * dir} ${startY}, ${endX - dx * dir} ${endY}, ${endX} ${endY}`;
        }

        const inLineage = activeLineageIds.has(parent.id) && activeLineageIds.has(child.id);
        const isHovered = hoveredBranchId === child.id;
        return {
          id: `${parent.id}_${child.id}`,
          child,
          palette,
          vertical,
          isExcerpt,
          startX,
          startY,
          path,
          inLineage,
          isHovered,
        };
      });
  }, [nodes, nodeMap, excerptPaletteByNodeId, cardMetrics, activeLineageIds, hoveredBranchId]);

  // Minimap bounds
  const minimapData = useMemo(() => {
    if (nodes.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      const h = estimateNodeHeight(n);
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + h);
    }
    const pad = 160;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;
    const worldW = Math.max(800, maxX - minX);
    const worldH = Math.max(500, maxY - minY);
    const mapW = 196;
    const mapH = 122;
    const scale = Math.min(mapW / worldW, mapH / worldH);
    return { minX, minY, mapW, mapH, scale };
  }, [nodes]);

  const handleEmptySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = emptyPrompt.trim();
    if (!trimmed) return;
    if (answerMode === 'paste') {
      onAskRoot(trimmed, emptyPastedAnswer.trim() || undefined, 'paste');
      setEmptyPrompt('');
      setEmptyPastedAnswer('');
    } else {
      onAskRoot(trimmed, undefined, 'api');
      setEmptyPrompt('');
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={nodes.length > 0 ? handleCanvasPointerDown : undefined}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      onPointerCancel={handleCanvasPointerUp}
      className={`relative flex-1 h-full overflow-hidden canvas-dot-grid select-none ${
        nodes.length > 0 ? `touch-none ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}` : ''
      }`}
    >
      {/* Empty Canvas Welcome State */}
      {nodes.length === 0 ? (
        <div className="absolute inset-0 flex items-start sm:items-center justify-center p-4 sm:p-6 overflow-y-auto subtle-scroll">
          <div className="w-full max-w-2xl bg-white dark:bg-[#181B21] border border-[#E2E2DA] dark:border-[#2A2F3A] rounded-2xl p-5 sm:p-9 space-y-5 my-auto">
            <div className="space-y-2">
              <h1 className="font-display text-xl sm:text-3xl font-semibold tracking-tight text-[#14171C] dark:text-[#F4F6F9] [text-wrap:balance]">
                Map your thinking as a living tree
              </h1>
              <p className="text-xs sm:text-sm text-[#5A606D] dark:text-[#9BA3B0] leading-relaxed max-w-xl">
                {answerMode === 'paste'
                  ? 'Paste a question and reply from your Gemini Pro chat, then highlight any word or sentence to copy a focused follow-up prompt and grow branches.'
                  : 'Ask any question to begin. Branch follow-ups from an entire answer, or highlight any word or sentence inside a response to spin off a focused thread.'}
              </p>
            </div>

            {/* Answer source mode toggle */}
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F4F4EF] dark:bg-[#12151B]">
              <button
                type="button"
                onClick={() => onChangeAnswerMode('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  answerMode === 'paste'
                    ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                    : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
                }`}
              >
                Paste from Gemini Chat
              </button>
              <button
                type="button"
                onClick={() => onChangeAnswerMode('api')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  answerMode === 'api'
                    ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                    : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
                }`}
              >
                Built-in AI
              </button>
            </div>

            <form onSubmit={handleEmptySubmit} className="space-y-3">
              {answerMode === 'paste' ? (
                <>
                  <input
                    type="text"
                    value={emptyPrompt}
                    onChange={(e) => setEmptyPrompt(e.target.value)}
                    placeholder="Question you asked in Gemini..."
                    maxLength={4000}
                    autoFocus
                    className="w-full px-4 py-2.5 text-sm rounded-xl bg-[#F7F7F4] dark:bg-[#12151B] border border-[#DCDCD3] dark:border-[#2D3340] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#848B98] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400"
                  />
                  <textarea
                    value={emptyPastedAnswer}
                    onChange={(e) => setEmptyPastedAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleEmptySubmit(e);
                      }
                    }}
                    rows={4}
                    maxLength={25000}
                    placeholder="Paste Gemini's answer here (Markdown supported) — or leave blank to copy your prompt first..."
                    className="w-full px-4 py-3 text-sm rounded-xl bg-[#F7F7F4] dark:bg-[#12151B] border border-[#DCDCD3] dark:border-[#2D3340] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#848B98] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 resize-y leading-relaxed"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#7A808D] dark:text-[#828B9A]">
                      Ctrl/Cmd + Enter to add
                    </span>
                    <button
                      type="submit"
                      disabled={!emptyPrompt.trim()}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-xl transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {emptyPastedAnswer.trim() ? 'Add to canvas' : 'Copy prompt & start'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={emptyPrompt}
                    onChange={(e) => setEmptyPrompt(e.target.value)}
                    placeholder="Ask your first question..."
                    maxLength={4000}
                    autoFocus
                    className="flex-1 min-w-0 px-4 py-3 text-sm rounded-xl bg-[#F7F7F4] dark:bg-[#12151B] border border-[#DCDCD3] dark:border-[#2D3340] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#848B98] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400"
                  />
                  <button
                    type="submit"
                    disabled={!emptyPrompt.trim()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-xl transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Start thread
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </form>

            <div className="pt-4 border-t border-[#EFEFE9] dark:border-[#242934] space-y-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-medium text-[#646A78] dark:text-[#8D96A6]">
                  Or try a sample map
                </span>
                <button
                  type="button"
                  onClick={onLoadExample}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  Explore example map
                </button>
              </div>

              {answerMode === 'api' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onAskRoot(prompt, undefined, 'api')}
                      className="text-left p-3 rounded-xl bg-[#F8F8F5] dark:bg-[#14171D] border border-[#E7E7E0] dark:border-[#262B36] hover:border-[#0F766E]/60 dark:hover:border-teal-500/60 text-xs text-[#2F343E] dark:text-[#CDD4E0] leading-relaxed transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Transformed World Plane */}
          <div
            style={{
              transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
              transformOrigin: '0 0',
            }}
            className="absolute inset-0 pointer-events-none"
          >
            {/* SVG Bezier Connections Layer */}
            <svg
              className="absolute top-0 left-0 overflow-visible pointer-events-none"
              width="1"
              height="1"
            >
              {edges.map(({ id, palette, vertical, isExcerpt, startX, startY, path, inLineage, isHovered }) => {
                const hasSelection = Boolean(selectedNodeId);
                const strokeColor = isExcerpt
                  ? darkMode
                    ? (palette?.strokeDark ?? '#FBBF24')
                    : (palette?.stroke ?? '#D97706')
                  : inLineage || isHovered
                    ? darkMode
                      ? '#2DD4BF'
                      : '#0F766E'
                    : vertical
                      ? darkMode
                        ? '#526075'
                        : '#64748B'
                      : darkMode
                        ? '#475569'
                        : '#94A3B8';

                const opacity = isHovered
                  ? 1
                  : hasSelection
                    ? inLineage
                      ? 0.96
                      : 0.24
                    : isExcerpt
                      ? 0.88
                      : vertical
                        ? 0.72
                        : 0.58;

                const strokeWidth = isHovered ? 2.75 : inLineage ? 2.4 : isExcerpt ? 2.1 : 1.85;

                return (
                  <g key={id}>
                    <path
                      d={path}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                      strokeOpacity={opacity}
                      strokeLinecap="round"
                    />
                    {isExcerpt && (
                      <>
                        {(isHovered || inLineage) && (
                          <circle
                            cx={startX}
                            cy={startY}
                            r={8.5}
                            fill={strokeColor}
                            fillOpacity={0.22}
                          />
                        )}
                        <circle
                          cx={startX}
                          cy={startY}
                          r={isHovered || inLineage ? 5 : 4.2}
                          fill={strokeColor}
                          fillOpacity={opacity}
                          stroke={darkMode ? '#181B21' : '#FFFFFF'}
                          strokeWidth={2}
                        />
                      </>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Thought Cards Layer */}
            <div className="pointer-events-auto">
              {nodes.map((node) => {
                const children = childrenByParent.get(node.id) ?? [];
                const parentNode = node.parentId ? nodeMap.get(node.parentId) : undefined;
                const isVerticalChild = parentNode ? isVerticalContinuation(parentNode, node) : false;
                const hasVerticalChild = children.some((c) => isVerticalContinuation(node, c));
                const hasSideChild = children.some(
                  (c) => c.branchType !== 'excerpt' && !isVerticalContinuation(node, c),
                );
                const excerptBranches: ExcerptBranchRef[] = children
                  .filter((c) => c.branchType === 'excerpt' && c.quoteText)
                  .sort((a, b) => a.createdAtMs - b.createdAtMs)
                  .map((c) => ({
                    id: c.id,
                    quoteText: c.quoteText,
                    question: c.question,
                    palette: excerptPaletteByNodeId.get(c.id),
                  }));

                const isSelected = selectedNodeId === node.id;
                const isInLineage = activeLineageIds.has(node.id);
                const isDimmed = Boolean(selectedNodeId) && !isInLineage && hoveredBranchId !== node.id;

                return (
                  <ThoughtCard
                    key={node.id}
                    node={node}
                    isSelected={isSelected}
                    isInLineage={isInLineage}
                    isDimmed={isDimmed}
                    isHoveredEdgeTarget={hoveredBranchId === node.id}
                    childCount={children.length}
                    excerptBranches={excerptBranches}
                    accentPalette={excerptPaletteByNodeId.get(node.id)}
                    isVerticalChild={isVerticalChild}
                    hasVerticalChild={hasVerticalChild}
                    hasSideChild={hasSideChild}
                    hoveredBranchId={hoveredBranchId}
                    onSelect={onSelectNode}
                    onStartDrag={handleStartNodeDrag}
                    onOpenFollowUp={(id) => onOpenFollowUp(id, 'below')}
                    onOpenSideBranch={(id) => onOpenFollowUp(id, 'side')}
                    onTextSelect={onTextSelect}
                    onFocusBranch={onFocusNode}
                    onHoverBranch={setHoveredBranchId}
                    onToggleCollapse={onToggleCollapse}
                    onOpenReader={onOpenReader}
                    onRegenerate={onRegenerate}
                    onStopStream={onStopStream}
                    onDelete={onDeleteNode}
                    onSavePastedAnswer={onSavePastedAnswer}
                    onCopyNodePrompt={onCopyNodePrompt}
                    onOpenLinkModal={onOpenLinkModal}
                    onOpenWikilink={onOpenWikilink}
                    onJumpToParent={onFocusNode}
                    onAnswerScroll={handleAnswerScroll}
                  />
                );
              })}
            </div>
          </div>

          {/* Floating Thinking Trail Breadcrumb (when a node is selected) */}
          {activeLineage.length > 0 && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-3 sm:top-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] sm:max-w-[min(92%,760px)] flex items-center gap-1 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-white/95 dark:bg-[#181B21]/95 backdrop-blur-sm border border-[#E2E2DA] dark:border-[#2A2F3A] shadow-sm overflow-x-auto subtle-scroll"
            >
              {activeLineage.map((item, idx) => {
                const isLast = idx === activeLineage.length - 1;
                const itemPalette = excerptPaletteByNodeId.get(item.id);
                const label =
                  item.branchType === 'excerpt' && item.quoteText
                    ? `"${item.quoteText}"`
                    : item.question;
                return (
                  <React.Fragment key={item.id}>
                    {idx > 0 && (
                      <ChevronRight className="w-3.5 h-3.5 text-[#9AA0AC] shrink-0" />
                    )}
                    <button
                      type="button"
                      onClick={() => onFocusNode(item.id)}
                      className={`inline-flex items-center gap-1 max-w-[140px] sm:max-w-[180px] truncate text-xs rounded-md px-1.5 py-0.5 transition-colors cursor-pointer shrink-0 ${
                        isLast
                          ? 'font-semibold text-[#16181D] dark:text-white'
                          : 'text-[#646A78] dark:text-[#96A0B0] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934]'
                      }`}
                      title={item.question}
                    >
                      {item.branchType === 'excerpt' && (
                        <CornerDownRight
                          className={`w-3 h-3 shrink-0 ${
                            itemPalette?.labelClass ?? 'text-amber-600 dark:text-amber-400'
                          }`}
                        />
                      )}
                      <span className="truncate">{label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}

          {/* Bottom-Center Quick Action Bar (hidden when inline composer dock is open) */}
          {!hideBottomQuickBar && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 sm:gap-1.5 p-1.5 rounded-xl bg-white/95 dark:bg-[#181B21]/95 backdrop-blur-sm border border-[#E2E2DA] dark:border-[#2A2F3A] shadow-md max-w-[calc(100%-1.5rem)]"
            >
              {selectedNodeId && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenFollowUp(selectedNodeId, 'below')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                    <span>Follow-up</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFollowUp(selectedNodeId, 'side')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#3A404D] dark:text-[#CBD2DF] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span>Branch</span>
                  </button>
                  <div className="w-px h-4 bg-[#E5E5DF] dark:bg-[#2A2F3A] mx-0.5" />
                </>
              )}
              <button
                type="button"
                onClick={onOpenNewRootModal}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  selectedNodeId
                    ? 'text-[#3A404D] dark:text-[#CBD2DF] hover:bg-[#F3F3EE] dark:hover:bg-[#242934]'
                    : 'text-white bg-[#0F766E] hover:bg-[#115E59] font-semibold'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
                <span className="hidden sm:inline">question</span>
              </button>
            </div>
          )}

          {/* Bottom-Right Minimap & Canvas Controls (sits cleanly above bottom action bar on phones) */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute right-3 md:bottom-5 md:right-5 z-20 flex-col items-end gap-2.5 ${
              hideBottomQuickBar ? 'hidden md:flex' : 'bottom-[68px] flex'
            }`}
          >
            {showMinimap && minimapData && (
              <div className="hidden md:block rounded-xl bg-white/95 dark:bg-[#181B21]/95 backdrop-blur-sm border border-[#E2E2DA] dark:border-[#2A2F3A] p-2 shadow-sm">
                <svg
                  width={minimapData.mapW}
                  height={minimapData.mapH}
                  className="block rounded-md bg-[#F6F6F3] dark:bg-[#12151B]"
                >
                  {nodes.map((n) => {
                    const x = (n.x - minimapData.minX) * minimapData.scale;
                    const y = (n.y - minimapData.minY) * minimapData.scale;
                    const w = Math.max(8, NODE_WIDTH * minimapData.scale);
                    const h = Math.max(6, estimateNodeHeight(n) * minimapData.scale);
                    const isSel = n.id === selectedNodeId;
                    const palette = excerptPaletteByNodeId.get(n.id);
                    const fill = isSel
                      ? '#0F766E'
                      : n.branchType === 'excerpt'
                        ? (palette?.stroke ?? '#D97706')
                        : '#94A3B8';
                    return (
                      <rect
                        key={n.id}
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        rx={2}
                        fill={fill}
                        fillOpacity={isSel ? 0.95 : 0.65}
                        className="cursor-pointer"
                        onClick={() => onFocusNode(n.id)}
                      />
                    );
                  })}
                </svg>
              </div>
            )}

            <div className="flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl bg-white/95 dark:bg-[#181B21]/95 backdrop-blur-sm border border-[#E2E2DA] dark:border-[#2A2F3A] shadow-sm">
              <button
                type="button"
                onClick={() => zoomBy(0.85)}
                title="Zoom out"
                aria-label="Zoom out"
                className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="hidden sm:inline px-1.5 text-xs font-mono tabular-nums text-[#4B5260] dark:text-[#B4BCCB] min-w-[44px] text-center">
                {Math.round(viewport.zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => zoomBy(1.18)}
                title="Zoom in"
                aria-label="Zoom in"
                className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-[#E5E5DF] dark:bg-[#2A2F3A] mx-0.5" />
              <button
                type="button"
                onClick={onFitView}
                title="Fit entire map in view"
                aria-label="Fit map in view"
                className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                <Maximize className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onAutoLayout}
                title="Auto-arrange tree"
                aria-label="Auto-arrange tree"
                className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowMinimap((prev) => !prev)}
                title="Toggle minimap"
                aria-label="Toggle minimap"
                className={`hidden md:inline-flex p-2 rounded-lg transition-colors cursor-pointer ${
                  showMinimap
                    ? 'text-[#0F766E] dark:text-teal-400 bg-[#0F766E]/10 dark:bg-teal-400/15'
                    : 'text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#242934]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

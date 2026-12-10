import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CornerDownRight,
  GitBranch,
  GripHorizontal,
  Link2,
  Maximize2,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import type { BranchAccentPalette } from '../lib/branchColors';
import { NODE_WIDTH } from '../lib/layout';
import type { TextSelectionDraft, ThoughtNode } from '../types';
import { MarkdownAnswer, type ExcerptBranchRef } from './MarkdownAnswer';

interface ThoughtCardProps {
  node: ThoughtNode;
  isSelected: boolean;
  isInLineage: boolean;
  isDimmed: boolean;
  isHoveredEdgeTarget: boolean;
  childCount: number;
  excerptBranches: ExcerptBranchRef[];
  accentPalette?: BranchAccentPalette;
  isVerticalChild?: boolean;
  hasVerticalChild?: boolean;
  hasSideChild?: boolean;
  hoveredBranchId: string | null;
  onSelect: (nodeId: string) => void;
  onStartDrag: (nodeId: string, e: React.PointerEvent) => void;
  onOpenFollowUp: (nodeId: string) => void;
  onOpenSideBranch: (nodeId: string) => void;
  onTextSelect: (draft: TextSelectionDraft) => void;
  onFocusBranch: (branchId: string) => void;
  onHoverBranch: (branchId: string | null) => void;
  onToggleCollapse: (nodeId: string) => void;
  onOpenReader: (nodeId: string) => void;
  onRegenerate: (nodeId: string) => void;
  onStopStream: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onSavePastedAnswer: (nodeId: string, answer: string) => void;
  onCopyNodePrompt: (nodeId: string) => Promise<boolean>;
  onOpenLinkModal: (nodeId: string) => void;
  onOpenWikilink: (targetTitle: string) => void;
  onJumpToParent?: (parentId: string) => void;
  onAnswerScroll?: () => void;
}

export function ThoughtCard({
  node,
  isSelected,
  isInLineage,
  isDimmed,
  isHoveredEdgeTarget,
  childCount,
  excerptBranches,
  accentPalette,
  isVerticalChild = false,
  hasVerticalChild = false,
  hasSideChild = false,
  hoveredBranchId,
  onSelect,
  onStartDrag,
  onOpenFollowUp,
  onOpenSideBranch,
  onTextSelect,
  onFocusBranch,
  onHoverBranch,
  onToggleCollapse,
  onOpenReader,
  onRegenerate,
  onStopStream,
  onDelete,
  onSavePastedAnswer,
  onCopyNodePrompt,
  onOpenLinkModal,
  onOpenWikilink,
  onJumpToParent,
  onAnswerScroll,
}: ThoughtCardProps) {
  const isWaitingForPaste = !node.isStreaming && !node.answer && !node.error;
  const [isEditingAnswer, setIsEditingAnswer] = useState(false);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (node.isStreaming) {
      setIsEditingAnswer(false);
    }
  }, [node.isStreaming]);

  const showPasteEditor = isWaitingForPaste || isEditingAnswer;

  const openEditor = () => {
    setDraftAnswer(node.answer);
    setClipboardHint(null);
    setIsEditingAnswer(true);
  };

  const handleSaveDraft = () => {
    const trimmed = draftAnswer.trim();
    if (!trimmed) return;
    onSavePastedAnswer(node.id, trimmed);
    setDraftAnswer('');
    setClipboardHint(null);
    setIsEditingAnswer(false);
  };

  const handleQuickPasteFromClipboard = async () => {
    setClipboardHint(null);
    try {
      const clipText = await navigator.clipboard.readText();
      const trimmed = clipText.trim();
      if (!trimmed) {
        setClipboardHint('Clipboard is empty — copy Gemini’s reply first');
        textareaRef.current?.focus();
        return;
      }
      if (!isEditingAnswer) {
        onSavePastedAnswer(node.id, trimmed);
        setDraftAnswer('');
        return;
      }
      setDraftAnswer(trimmed);
      textareaRef.current?.focus();
    } catch {
      setClipboardHint('Press Ctrl+V / Cmd+V in the box below');
      textareaRef.current?.focus();
    }
  };

  const handleCopyPromptClick = async () => {
    const ok = await onCopyNodePrompt(node.id);
    if (ok) {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  const kindLabel =
    node.branchType === 'root'
      ? 'Root'
      : node.branchType === 'excerpt'
        ? 'Excerpt branch'
        : isVerticalChild
          ? 'Follow-up'
          : 'Side branch';

  const borderClasses = isSelected
    ? node.branchType === 'excerpt'
      ? (accentPalette?.selectedBorderClass ??
          'border-amber-600 dark:border-amber-400 ring-2 ring-amber-500/20')
      : 'border-[#0F766E] dark:border-teal-400 ring-2 ring-[#0F766E]/20'
    : isHoveredEdgeTarget
      ? node.branchType === 'excerpt'
        ? (accentPalette?.hoverBorderClass ??
            'border-amber-500 dark:border-amber-400 ring-2 ring-amber-500/15')
        : 'border-[#0F766E] dark:border-teal-400 ring-2 ring-[#0F766E]/15'
      : isInLineage
        ? 'border-[#0F766E]/55 dark:border-teal-500/50'
        : 'border-[#E2E2DA] dark:border-[#2A2F3A] hover:border-[#C8C8BE] dark:hover:border-[#3A4150]';

  return (
    <article
      data-node-id={node.id}
      style={{
        transform: `translate3d(${node.x}px, ${node.y}px, 0)`,
        width: `${NODE_WIDTH}px`,
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect(node.id);
      }}
      className={`absolute top-0 left-0 rounded-xl bg-white dark:bg-[#181B21] border transition-[border-color,opacity,box-shadow] duration-150 ${borderClasses} ${
        isDimmed ? 'opacity-45 hover:opacity-90' : 'opacity-100'
      }`}
    >
      {/* Incoming anchor port (top-center for vertical follow-ups, left edge for side/excerpt branches) */}
      {node.parentId &&
        (isVerticalChild ? (
          <span
            aria-hidden="true"
            className="absolute -top-[5px] left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#181B21] bg-[#0F766E] dark:bg-teal-400"
          />
        ) : (
          <span
            aria-hidden="true"
            className={`absolute -left-[5px] top-[52px] w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#181B21] ${
              node.branchType === 'excerpt'
                ? (accentPalette?.dotClass ?? 'bg-amber-600 dark:bg-amber-400')
                : 'bg-[#0F766E] dark:bg-teal-400'
            }`}
          />
        ))}

      {/* Outgoing vertical anchor port (bottom-center for linear follow-ups) */}
      {hasVerticalChild && (
        <span
          aria-hidden="true"
          className="absolute -bottom-[5px] left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#181B21] bg-[#0F766E] dark:bg-teal-400"
        />
      )}

      {/* Outgoing side anchor port (right edge for non-excerpt side branches) */}
      {hasSideChild && (
        <span
          aria-hidden="true"
          className="absolute -right-[5px] top-[52px] w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#181B21] bg-[#0F766E] dark:bg-teal-400"
        />
      )}

      {/* Drag handle header */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect(node.id);
          onStartDrag(node.id, e);
        }}
        className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[#EFEFE9] dark:border-[#242934] cursor-grab active:cursor-grabbing select-none touch-none rounded-t-xl"
      >
        <div className="flex items-center gap-2 min-w-0 text-xs text-[#646A78] dark:text-[#9099A8]">
          <GripHorizontal className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <span
            className={`font-medium whitespace-nowrap ${
              node.branchType === 'excerpt'
                ? (accentPalette?.labelClass ?? 'text-amber-700 dark:text-amber-400')
                : node.branchType === 'root'
                  ? 'text-[#0F766E] dark:text-teal-400'
                  : 'text-[#4B5260] dark:text-[#B4BCCB]'
            }`}
          >
            {kindLabel}
          </span>
          {childCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums whitespace-nowrap">
                {childCount} {childCount === 1 ? 'child' : 'children'}
              </span>
            </>
          )}
        </div>

        <div
          className="flex items-center gap-0.5 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onOpenLinkModal(node.id)}
            title="Link to another chat ([[wikilink]])"
            aria-label="Link to another chat"
            className="p-1.5 rounded-md text-[#646A78] dark:text-[#9099A8] hover:text-violet-700 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/30 transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>
          {node.answer && !node.isStreaming && (
            <button
              type="button"
              onClick={openEditor}
              title="Edit or paste answer from Gemini"
              aria-label="Edit or paste answer"
              className="p-1.5 rounded-md text-[#646A78] dark:text-[#9099A8] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenReader(node.id)}
            title="Expand reading view"
            aria-label="Expand reading view"
            className="p-1.5 rounded-md text-[#646A78] dark:text-[#9099A8] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleCollapse(node.id)}
            title={node.collapsed ? 'Expand card' : 'Collapse card'}
            aria-label={node.collapsed ? 'Expand card' : 'Collapse card'}
            className="p-1.5 rounded-md text-[#646A78] dark:text-[#9099A8] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
          >
            {node.collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDelete(node.id)}
            title="Delete node and its branches"
            aria-label="Delete node"
            className="p-1.5 rounded-md text-[#646A78] dark:text-[#9099A8] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-3.5 space-y-3">
        {/* Excerpt anchor quote (when branched from a word/sentence) */}
        {node.branchType === 'excerpt' && node.quoteText && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (node.parentId && onJumpToParent) {
                onJumpToParent(node.parentId);
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            title="Jump to parent answer"
            className={`w-full text-left flex items-start gap-2 px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
              accentPalette?.quoteBoxClass ??
              'border-amber-300/70 dark:border-amber-500/30 bg-amber-50/75 dark:bg-amber-950/30 hover:bg-amber-100/75 dark:hover:bg-amber-950/45'
            }`}
          >
            <CornerDownRight
              className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                accentPalette?.quoteIconClass ?? 'text-amber-700 dark:text-amber-400'
              }`}
            />
            <span
              className={`text-xs line-clamp-2 leading-relaxed ${
                accentPalette?.quoteTextClass ?? 'text-amber-950 dark:text-amber-200'
              }`}
            >
              &ldquo;{node.quoteText}&rdquo;
            </span>
          </button>
        )}

        {/* User question */}
        <h3 className="font-display text-[15px] font-semibold leading-snug text-[#14171C] dark:text-[#F4F6F9] break-words">
          {node.question}
        </h3>

        {/* AI answer or Paste Answer Composer */}
        {!node.collapsed && (
          <div className="pt-2.5 border-t border-[#F0F0EA] dark:border-[#242934]">
            {showPasteEditor ? (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#5A606D] dark:text-[#98A1B0] truncate">
                    {isEditingAnswer ? 'Edit or paste reply' : 'Waiting for Gemini reply'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyPromptClick}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#EFEFE9] dark:hover:bg-[#242934] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="w-3 h-3 text-[#0F766E]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy prompt
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleQuickPasteFromClipboard}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      {isEditingAnswer ? 'Paste' : 'Paste & save'}
                    </button>
                  </div>
                </div>

                {clipboardHint && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                    {clipboardHint}
                  </p>
                )}

                <textarea
                  ref={textareaRef}
                  value={draftAnswer}
                  onChange={(e) => setDraftAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveDraft();
                    }
                    if (e.key === 'Escape' && isEditingAnswer) {
                      setIsEditingAnswer(false);
                    }
                  }}
                  rows={4}
                  maxLength={25000}
                  autoFocus
                  placeholder="Or press Ctrl+V / Cmd+V to paste Gemini’s answer here (Markdown supported)..."
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F7F4] dark:bg-[#12151B] border border-[#DCDCD3] dark:border-[#2E3442] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 resize-y leading-relaxed select-text"
                />

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingAnswer(false);
                      onRegenerate(node.id);
                    }}
                    className="text-[11px] font-medium text-[#646A78] dark:text-[#8E97A7] hover:text-[#16181D] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Use built-in AI
                  </button>

                  <div className="flex items-center gap-1.5">
                    {isEditingAnswer && (
                      <button
                        type="button"
                        onClick={() => setIsEditingAnswer(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#5A606D] dark:text-[#9CA5B4] hover:bg-[#F3F3EE] dark:hover:bg-[#242934] rounded-md transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      disabled={!draftAnswer.trim()}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      Save answer
                    </button>
                  </div>
                </div>
              </div>
            ) : node.error ? (
              <div className="flex flex-col gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/25">
                <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{node.error}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={openEditor}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    Paste from Gemini
                  </button>
                  <button
                    type="button"
                    onClick={() => onRegenerate(node.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-200 bg-white dark:bg-[#1E222B] border border-red-200 dark:border-red-800/70 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    Retry
                  </button>
                </div>
              </div>
            ) : (
              <div
                onScroll={onAnswerScroll}
                className="max-h-[340px] overflow-y-auto subtle-scroll pr-1 touch-pan-y"
              >
                {node.answer ? (
                  <MarkdownAnswer
                    nodeId={node.id}
                    content={node.answer}
                    excerptBranches={excerptBranches}
                    hoveredBranchId={hoveredBranchId}
                    onTextSelect={node.isStreaming ? undefined : onTextSelect}
                    onFocusBranch={onFocusBranch}
                    onHoverBranch={onHoverBranch}
                    onOpenWikilink={onOpenWikilink}
                  />
                ) : (
                  <div className="space-y-2 py-1">
                    <div className="h-3 w-11/12 rounded bg-[#EFEFE9] dark:bg-[#242934] animate-pulse" />
                    <div className="h-3 w-4/5 rounded bg-[#EFEFE9] dark:bg-[#242934] animate-pulse" />
                    <div className="h-3 w-3/5 rounded bg-[#EFEFE9] dark:bg-[#242934] animate-pulse" />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Card footer actions */}
      {!node.collapsed && !showPasteEditor && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-[#EFEFE9] dark:border-[#242934] bg-[#FAF9F6] dark:bg-[#15181E] rounded-b-xl"
        >
          {node.isStreaming ? (
            <button
              type="button"
              onClick={() => onStopStream(node.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#16181D] dark:text-[#F1F3F5] bg-white dark:bg-[#21252E] border border-[#DCDCD4] dark:border-[#323846] rounded-md hover:bg-[#F3F3EE] dark:hover:bg-[#2A303C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop generating
            </button>
          ) : (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onOpenFollowUp(node.id)}
                disabled={!node.answer && !node.error}
                title="Add follow-up block directly underneath"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E]/10 dark:hover:bg-teal-400/15 rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                Follow-up
              </button>
              <button
                type="button"
                onClick={() => onOpenSideBranch(node.id)}
                disabled={!node.answer && !node.error}
                title="Spin off a side branch without highlighting"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B4BCCB] hover:text-[#0F766E] dark:hover:text-teal-300 hover:bg-[#EFEFE9] dark:hover:bg-[#242934] rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Branch
              </button>
              {node.answer && (
                <button
                  type="button"
                  onClick={() => onOpenReader(node.id)}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B4BCCB] hover:text-[#16181D] dark:hover:text-white hover:bg-[#EFEFE9] dark:hover:bg-[#242934] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Read
                </button>
              )}
            </div>
          )}

          {!node.isStreaming && node.answer && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyPromptClick}
                title="Copy prompt for Gemini Chat"
                aria-label="Copy prompt"
                className="p-1.5 rounded-md text-[#7A808D] dark:text-[#868F9E] hover:text-[#16181D] dark:hover:text-white hover:bg-[#EFEFE9] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                {copiedPrompt ? (
                  <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onRegenerate(node.id)}
                title="Regenerate with built-in AI"
                aria-label="Regenerate answer"
                className="p-1.5 rounded-md text-[#7A808D] dark:text-[#868F9E] hover:text-[#16181D] dark:hover:text-white hover:bg-[#EFEFE9] dark:hover:bg-[#242934] transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

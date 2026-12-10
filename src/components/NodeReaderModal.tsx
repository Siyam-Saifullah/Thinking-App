import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardPaste,
  Copy,
  CornerDownRight,
  GitBranch,
  Link2,
  MapPin,
  X,
} from 'lucide-react';
import type { BranchAccentPalette } from '../lib/branchColors';
import type { ChildPlacement } from '../lib/layout';
import type { TextSelectionDraft, ThoughtNode } from '../types';
import { MarkdownAnswer, type ExcerptBranchRef } from './MarkdownAnswer';

interface NodeReaderModalProps {
  node: ThoughtNode;
  parentNode: ThoughtNode | null;
  childNodes: ThoughtNode[];
  lineage: ThoughtNode[];
  excerptBranches: ExcerptBranchRef[];
  accentPalette?: BranchAccentPalette;
  hoveredBranchId: string | null;
  onClose: () => void;
  onNavigateNode: (nodeId: string) => void;
  onTextSelect: (draft: TextSelectionDraft) => void;
  onOpenFollowUp: (nodeId: string, placement?: ChildPlacement) => void;
  onFocusBranch: (branchId: string) => void;
  onHoverBranch: (branchId: string | null) => void;
  onOpenWikilink?: (targetTitle: string) => void;
  onSavePastedAnswer: (nodeId: string, answer: string) => void;
  onCopyNodePrompt: (nodeId: string) => Promise<boolean>;
  onOpenLinkModal: (nodeId: string) => void;
}

export function NodeReaderModal({
  node,
  parentNode,
  childNodes,
  lineage,
  excerptBranches,
  accentPalette,
  hoveredBranchId,
  onClose,
  onNavigateNode,
  onTextSelect,
  onOpenFollowUp,
  onFocusBranch,
  onHoverBranch,
  onOpenWikilink,
  onSavePastedAnswer,
  onCopyNodePrompt,
  onOpenLinkModal,
}: NodeReaderModalProps) {
  const isWaitingForPaste = !node.isStreaming && !node.answer && !node.error;
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setIsEditing(false);
    setDraftAnswer('');
    setClipboardHint(null);
  }, [node.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditing) {
          setIsEditing(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, isEditing]);

  const showPasteEditor = isWaitingForPaste || isEditing;

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(`# ${node.question}\n\n${node.answer}`);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyPromptClick = async () => {
    const ok = await onCopyNodePrompt(node.id);
    if (ok) {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  const handleSaveDraft = () => {
    const trimmed = draftAnswer.trim();
    if (!trimmed) return;
    onSavePastedAnswer(node.id, trimmed);
    setDraftAnswer('');
    setClipboardHint(null);
    setIsEditing(false);
  };

  const handleQuickPaste = async () => {
    setClipboardHint(null);
    try {
      const clipText = await navigator.clipboard.readText();
      const trimmed = clipText.trim();
      if (!trimmed) {
        setClipboardHint('Clipboard is empty — copy Gemini’s reply first');
        textareaRef.current?.focus();
        return;
      }
      if (!isEditing) {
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

  return (
    <div
      onMouseDown={onClose}
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/40 dark:bg-black/65 backdrop-blur-[3px] p-0 sm:p-6"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-[92dvh] sm:h-auto sm:max-h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#161920] border border-[#E2E2DA] dark:border-[#2A303E] shadow-2xl overflow-hidden"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5 border-b border-[#EFEFE9] dark:border-[#232834] shrink-0 bg-[#FCFCFA] dark:bg-[#14171D]">
          <div className="flex items-center gap-2 text-xs text-[#646A78] dark:text-[#8F98A8] min-w-0 truncate">
            <span
              className={`font-medium ${
                node.branchType === 'excerpt'
                  ? (accentPalette?.labelClass ?? 'text-amber-700 dark:text-amber-400')
                  : node.branchType === 'root'
                    ? 'text-[#0F766E] dark:text-teal-400'
                    : 'text-[#4B5260] dark:text-[#B4BCCB]'
              }`}
            >
              {node.branchType === 'root'
                ? 'Root question'
                : node.branchType === 'excerpt'
                  ? 'Excerpt branch'
                  : 'Follow-up'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Depth {lineage.length}</span>
            {childNodes.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {childNodes.length} {childNodes.length === 1 ? 'branch' : 'branches'}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onFocusBranch(node.id);
              }}
              title="Locate on canvas"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B8C0CF] hover:bg-[#F3F3EE] dark:hover:bg-[#232834] rounded-lg transition-colors cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Canvas</span>
            </button>

            {node.answer && !showPasteEditor && (
              <button
                type="button"
                onClick={() => {
                  setDraftAnswer(node.answer);
                  setClipboardHint(null);
                  setIsEditing(true);
                }}
                title="Paste or edit Gemini reply"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B8C0CF] hover:bg-[#F3F3EE] dark:hover:bg-[#232834] rounded-lg transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Paste / Edit</span>
              </button>
            )}

            {node.answer && (
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B8C0CF] hover:bg-[#F3F3EE] dark:hover:bg-[#232834] rounded-lg transition-colors cursor-pointer"
              >
                {copiedMd ? (
                  <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{copiedMd ? 'Copied' : 'Copy'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close reader"
              className="p-1.5 rounded-lg text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#232834] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Reading & Review Surface */}
        <div className="flex-1 overflow-y-auto subtle-scroll px-4 sm:px-9 py-5 sm:py-6 space-y-5">
          {/* Parent navigation breadcrumb */}
          {parentNode && (
            <button
              type="button"
              onClick={() => onNavigateNode(parentNode.id)}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#646A78] dark:text-[#9099A8] hover:text-[#0F766E] dark:hover:text-teal-300 transition-colors cursor-pointer max-w-full"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Parent: {parentNode.question}</span>
            </button>
          )}

          {/* Excerpt anchor */}
          {node.branchType === 'excerpt' && node.quoteText && (
            <div
              className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border ${
                accentPalette?.quoteBoxClass ??
                'border-amber-300/70 dark:border-amber-500/30 bg-amber-50/75 dark:bg-amber-950/30'
              }`}
            >
              <CornerDownRight
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  accentPalette?.quoteIconClass ?? 'text-amber-700 dark:text-amber-400'
                }`}
              />
              <p
                className={`text-sm leading-relaxed ${
                  accentPalette?.quoteTextClass ?? 'text-amber-950 dark:text-amber-200'
                }`}
              >
                &ldquo;{node.quoteText}&rdquo;
              </p>
            </div>
          )}

          {/* Question headline */}
          <h2 className="font-display text-lg sm:text-2xl font-semibold text-[#14171C] dark:text-[#F4F6F9] leading-snug tracking-tight">
            {node.question}
          </h2>

          {/* Answer or Paste Workspace */}
          <div className="pt-4 border-t border-[#EFEFE9] dark:border-[#232834]">
            {showPasteEditor ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#5A606D] dark:text-[#98A1B0]">
                    {isEditing
                      ? 'Update or replace this answer from Gemini Chat'
                      : 'Copy Gemini’s answer, then paste it here to read and branch'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPromptClick}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#C0C8D6] bg-[#F4F4EF] dark:bg-[#21252E] hover:bg-[#EAEAE3] dark:hover:bg-[#2A303D] rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                          Prompt copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy prompt
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleQuickPaste}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      {isEditing ? 'Paste clipboard' : 'Paste & save'}
                    </button>
                  </div>
                </div>

                {clipboardHint && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">{clipboardHint}</p>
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
                  }}
                  rows={10}
                  maxLength={25000}
                  autoFocus
                  placeholder="Paste the answer from Gemini Chat here (Markdown headings, lists, tables, and [[wikilinks]] are rendered cleanly)..."
                  className="w-full px-4 py-3 text-sm rounded-xl bg-[#F7F7F4] dark:bg-[#11141A] border border-[#DCDCD3] dark:border-[#2C3342] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 resize-y leading-relaxed"
                />

                <div className="flex items-center justify-end gap-2">
                  {isEditing && (
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="px-3 py-1.5 text-xs font-medium text-[#5A606D] dark:text-[#9CA5B4] hover:bg-[#F3F3EE] dark:hover:bg-[#232834] rounded-lg transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={!draftAnswer.trim()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Save answer
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-[15.5px] leading-7">
                <MarkdownAnswer
                  nodeId={node.id}
                  content={node.answer}
                  excerptBranches={excerptBranches}
                  hoveredBranchId={hoveredBranchId}
                  onTextSelect={onTextSelect}
                  onFocusBranch={(branchId) => onNavigateNode(branchId)}
                  onHoverBranch={onHoverBranch}
                  onOpenWikilink={(title) => {
                    onClose();
                    onOpenWikilink?.(title);
                  }}
                />
              </div>
            )}
          </div>

          {/* Child Branches Strip for effortless tree review */}
          {childNodes.length > 0 && (
            <div className="pt-5 border-t border-[#EFEFE9] dark:border-[#232834] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-[#646A78] dark:text-[#8F98A8]">
                <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>
                  Branches from this answer ({childNodes.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {childNodes.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => onNavigateNode(child.id)}
                    className="group text-left p-3.5 rounded-xl border border-[#E5E5DD] dark:border-[#262C38] bg-[#FAF9F6] dark:bg-[#12151B] hover:border-[#0F766E]/60 dark:hover:border-teal-400/50 transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-medium ${
                          child.branchType === 'excerpt'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#0F766E] dark:text-teal-400'
                        }`}
                      >
                        {child.branchType === 'excerpt' ? 'Excerpt branch' : 'Follow-up'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#8A909E] group-hover:text-[#0F766E] dark:group-hover:text-teal-300 transition-colors shrink-0" />
                    </div>
                    {child.branchType === 'excerpt' && child.quoteText && (
                      <p className="text-[11px] text-amber-800 dark:text-amber-300/90 line-clamp-1">
                        &ldquo;{child.quoteText}&rdquo;
                      </p>
                    )}
                    <p className="text-xs font-semibold text-[#16181D] dark:text-[#F1F3F5] line-clamp-2 leading-snug">
                      {child.question}
                    </p>
                    {!child.answer && (
                      <p className="text-[11px] text-[#7A808D] dark:text-[#7E8796]">
                        Waiting for Gemini reply
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-[#EFEFE9] dark:border-[#232834] bg-[#FAF9F6] dark:bg-[#13161C] shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFollowUp(node.id, 'below');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              Follow-up
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFollowUp(node.id, 'side');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5260] dark:text-[#C0C8D6] bg-white dark:bg-[#1D212A] border border-[#DFDFD6] dark:border-[#2E3442] hover:bg-[#F3F3EE] dark:hover:bg-[#252B37] rounded-lg transition-colors cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
              Branch
            </button>
            <button
              type="button"
              onClick={() => onOpenLinkModal(node.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5260] dark:text-[#C0C8D6] bg-white dark:bg-[#1D212A] border border-[#DFDFD6] dark:border-[#2E3442] hover:bg-[#F3F3EE] dark:hover:bg-[#252B37] rounded-lg transition-colors cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              Link
            </button>
            <button
              type="button"
              onClick={handleCopyPromptClick}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5260] dark:text-[#C0C8D6] hover:bg-[#EFEFE9] dark:hover:bg-[#232834] rounded-lg transition-colors cursor-pointer"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Prompt
                </>
              )}
            </button>
          </div>

          <span className="hidden sm:inline text-xs text-[#7A808D] dark:text-[#868F9E]">
            Highlight any text to branch · Esc to close
          </span>
        </div>
      </div>
    </div>
  );
}

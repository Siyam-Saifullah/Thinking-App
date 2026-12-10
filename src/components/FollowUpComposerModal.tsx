import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  GitBranch,
  X,
} from 'lucide-react';
import type { ChildPlacement } from '../lib/layout';
import type { AnswerSourceMode, ThoughtNode } from '../types';

interface FollowUpComposerModalProps {
  parentNode: ThoughtNode | null;
  placement: ChildPlacement;
  onChangePlacement?: (placement: ChildPlacement) => void;
  answerMode: AnswerSourceMode;
  onSubmit: (question: string, pastedAnswer?: string, modeOverride?: AnswerSourceMode) => void;
  onClose: () => void;
}

export function FollowUpComposerModal({
  parentNode,
  placement,
  onChangePlacement,
  answerMode,
  onSubmit,
  onClose,
}: FollowUpComposerModalProps) {
  const [question, setQuestion] = useState('');
  const [pastedAnswer, setPastedAnswer] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [localMode, setLocalMode] = useState<AnswerSourceMode>(answerMode);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    questionRef.current?.focus();
  }, [parentNode?.id, placement]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmedQ = question.trim();
    if (!trimmedQ) return;
    if (localMode === 'paste') {
      onSubmit(trimmedQ, pastedAnswer.trim() || undefined, 'paste');
    } else {
      onSubmit(trimmedQ, undefined, 'api');
    }
    setQuestion('');
    setPastedAnswer('');
    setShowPasteBox(false);
  };

  const isSideBranch = Boolean(parentNode) && placement === 'side';

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed bottom-3 inset-x-3 sm:bottom-5 sm:left-1/2 sm:-translate-x-1/2 sm:inset-x-auto sm:w-[min(580px,calc(100vw-2rem))] z-40 rounded-2xl bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-[#DCDCD3] dark:border-[#2C3342] shadow-2xl shadow-black/15 dark:shadow-black/50 overflow-hidden"
    >
      {/* Compact Context & Placement Strip */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#EFEFE9] dark:border-[#232834] bg-[#FAF9F6]/90 dark:bg-[#13161D]/90">
        <div className="flex items-center gap-1.5 min-w-0 text-xs">
          {parentNode ? (
            <>
              {onChangePlacement ? (
                <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#EFEFE9] dark:bg-[#1D222D] shrink-0">
                  <button
                    type="button"
                    onClick={() => onChangePlacement('below')}
                    title="Continue underneath as next follow-up block"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      placement === 'below'
                        ? 'bg-white dark:bg-[#2A3140] text-[#0F766E] dark:text-teal-300 shadow-xs'
                        : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
                    }`}
                  >
                    <ArrowDown className="w-3 h-3" />
                    <span>Follow-up</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangePlacement('side')}
                    title="Create a new side branch without highlighting"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      placement === 'side'
                        ? 'bg-white dark:bg-[#2A3140] text-[#0F766E] dark:text-teal-300 shadow-xs'
                        : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
                    }`}
                  >
                    <GitBranch className="w-3 h-3" />
                    <span>Branch</span>
                  </button>
                </div>
              ) : (
                <span className="text-[#646A78] dark:text-[#8E97A7] shrink-0">
                  {isSideBranch ? 'Side branch:' : 'Follow-up:'}
                </span>
              )}
              <span className="font-medium text-[#16181D] dark:text-[#ECEFF4] truncate">
                {parentNode.question}
              </span>
            </>
          ) : (
            <>
              <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <span className="font-medium text-[#16181D] dark:text-[#ECEFF4] truncate">
                New question
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#EFEFE9] dark:bg-[#1D222D]">
            <button
              type="button"
              onClick={() => setLocalMode('paste')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                localMode === 'paste'
                  ? 'bg-white dark:bg-[#2A3140] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              Gemini
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalMode('api');
                setShowPasteBox(false);
              }}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                localMode === 'api'
                  ? 'bg-white dark:bg-[#2A3140] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              AI
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="p-1 rounded-md text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#EFEFE9] dark:hover:bg-[#242934] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Slim Non-Blocking Input Form */}
      <form onSubmit={handleSubmit} className="p-2.5 sm:p-3 space-y-2">
        <div className="flex items-end gap-2">
          <textarea
            ref={questionRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder={
              parentNode
                ? isSideBranch
                  ? 'Spin off a new side branch from this answer...'
                  : 'Ask the next follow-up question underneath...'
                : 'Type a new question...'
            }
            className="flex-1 min-w-0 max-h-24 px-3 py-2 text-sm rounded-xl bg-[#F6F6F2] dark:bg-[#11141A] border border-[#E2E2DA] dark:border-[#2A303E] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 resize-none leading-snug"
          />

          <button
            type="submit"
            disabled={!question.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-xl transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0 h-[38px]"
          >
            {localMode === 'paste' ? (
              pastedAnswer.trim() ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Add
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isSideBranch ? 'Copy & branch' : 'Copy & add'}
                  </span>
                  <span className="sm:hidden">{isSideBranch ? 'Branch' : 'Add'}</span>
                </>
              )
            ) : (
              <>
                <span>Send</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>

        {/* Optional expandable reply box (collapsed by default so canvas stays wide open) */}
        {localMode === 'paste' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <button
                type="button"
                onClick={() => setShowPasteBox((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5A606D] dark:text-[#96A0B0] hover:text-[#0F766E] dark:hover:text-teal-300 transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>{showPasteBox ? 'Hide reply box' : 'Already have Gemini’s reply? Paste now'}</span>
                {showPasteBox ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
              <span className="hidden sm:inline text-[11px] text-[#868C99]">
                {isSideBranch ? 'Places to the right' : 'Places directly below'} · Esc to close
              </span>
            </div>

            {showPasteBox && (
              <textarea
                value={pastedAnswer}
                onChange={(e) => setPastedAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                rows={4}
                maxLength={25000}
                placeholder="Paste Gemini's answer here (Markdown supported)..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F6F2] dark:bg-[#11141A] border border-[#E2E2DA] dark:border-[#2A303E] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 resize-y leading-relaxed"
              />
            )}
          </div>
        )}
      </form>
    </div>
  );
}

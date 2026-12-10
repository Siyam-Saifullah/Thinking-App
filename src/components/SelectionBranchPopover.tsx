import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, CornerDownRight, X } from 'lucide-react';
import type { AnswerSourceMode, TextSelectionDraft } from '../types';

interface SelectionBranchPopoverProps {
  selection: TextSelectionDraft;
  answerMode: AnswerSourceMode;
  onSubmit: (nodeId: string, quoteText: string, question: string) => void;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  { label: 'Explain this', prompt: 'Explain this clearly in simple terms.' },
  { label: 'Give example', prompt: 'Give a concrete real-world example of this.' },
  { label: 'Why does it matter?', prompt: 'Why is this important in the broader context?' },
];

export function SelectionBranchPopover({
  selection,
  answerMode,
  onSubmit,
  onClose,
}: SelectionBranchPopoverProps) {
  const [question, setQuestion] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const isCompactScreen = typeof window !== 'undefined' && window.innerWidth < 640;

  useEffect(() => {
    // Avoid hijacking mobile keyboard immediately while user adjusts selection handles
    if (!isCompactScreen) {
      inputRef.current?.focus();
    }
  }, [selection, isCompactScreen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', handlePointerDown);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose]);

  const width = Math.min(380, (typeof window !== 'undefined' ? window.innerWidth : 400) - 24);
  const padding = 12;
  const clampedLeft = Math.max(
    padding,
    Math.min(
      (typeof window !== 'undefined' ? window.innerWidth : 400) - width - padding,
      selection.anchorX - width / 2,
    ),
  );
  const showBelow = selection.anchorY < 220;
  const clampedTop = showBelow
    ? Math.min((typeof window !== 'undefined' ? window.innerHeight : 700) - 220, selection.anchorY + 28)
    : Math.max(padding, selection.anchorY - 190);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    onSubmit(selection.nodeId, selection.quoteText, trimmed);
    window.getSelection()?.removeAllRanges();
  };

  return (
    <div
      ref={popoverRef}
      style={
        isCompactScreen
          ? undefined
          : {
              left: `${clampedLeft}px`,
              top: `${clampedTop}px`,
              width: `${width}px`,
            }
      }
      onPointerDown={(e) => e.stopPropagation()}
      className={`fixed z-50 rounded-2xl bg-white dark:bg-[#1B1F27] border border-amber-400/80 dark:border-amber-500/45 shadow-2xl shadow-black/15 dark:shadow-black/55 p-3.5 space-y-2.5 ${
        isCompactScreen ? 'bottom-3 left-3 right-3' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <CornerDownRight className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <p className="text-xs text-amber-950 dark:text-amber-200 line-clamp-2 leading-relaxed">
            &ldquo;{selection.quoteText}&rdquo;
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close excerpt prompt"
          className="p-1.5 rounded-md text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#272C37] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
      </div>

      {/* Quick one-click starters */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {QUICK_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              onSubmit(selection.nodeId, selection.quoteText, item.prompt);
              window.getSelection()?.removeAllRanges();
            }}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#F4F4EF] dark:bg-[#242934] text-[#2F343E] dark:text-[#D5DBE6] hover:bg-amber-100 dark:hover:bg-amber-500/25 hover:text-amber-950 dark:hover:text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Custom question input */}
      <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about this selection..."
          maxLength={4000}
          className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg bg-[#F7F7F4] dark:bg-[#13161C] border border-[#DFDFD7] dark:border-[#2E3442] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-amber-600 dark:focus:border-amber-400"
        />
        <button
          type="submit"
          disabled={!question.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 rounded-lg transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          {answerMode === 'paste' ? (
            <>
              <Copy className="w-3.5 h-3.5" />
              Branch
            </>
          ) : (
            <>
              Branch
              <ArrowUpRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </form>

      {answerMode === 'paste' && (
        <p className="text-[11px] text-[#7A808D] dark:text-[#8891A1] hidden sm:block">
          Copies a context prompt for Gemini Chat and creates a linked branch card for pasting the reply.
        </p>
      )}
    </div>
  );
}

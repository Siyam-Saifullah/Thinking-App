import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Link2, Plus, Search, X } from 'lucide-react';
import type { ThinkingCanvas } from '../types';

interface LinkChatModalProps {
  sourceLabel: string;
  canvases: ThinkingCanvas[];
  excludeCanvasId?: string | null;
  onSelectLink: (targetTitle: string, createIfMissing: boolean) => void;
  onClose: () => void;
}

export function LinkChatModal({
  sourceLabel,
  canvases,
  excludeCanvasId,
  onSelectLink,
  onClose,
}: LinkChatModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return canvases.filter((c) => {
      if (excludeCanvasId && c.id === excludeCanvasId) return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
    });
  }, [canvases, excludeCanvasId, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = canvases.some(
    (c) => c.title.trim().toLowerCase() === trimmedQuery.toLowerCase(),
  );

  return (
    <div
      onMouseDown={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#181B21] border border-[#E2E2DA] dark:border-[#2C3240] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EFEFE9] dark:border-[#242934]">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h2 className="font-display text-base font-semibold text-[#16181D] dark:text-[#F1F3F5] truncate">
              Link to another chat
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-[#646A78] dark:text-[#8E97A7] truncate">
            Adding <span className="font-mono text-[#0F766E] dark:text-teal-400">[[wikilink]]</span> to:{' '}
            <span className="font-medium text-[#16181D] dark:text-[#E5E9F0]">{sourceLabel}</span>
          </p>

          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#868C99]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && trimmedQuery) {
                  e.preventDefault();
                  if (filtered.length > 0 && hasExactMatch) {
                    onSelectLink(filtered[0].title, false);
                  } else if (filtered.length === 1) {
                    onSelectLink(filtered[0].title, false);
                  } else {
                    onSelectLink(trimmedQuery, !hasExactMatch);
                  }
                }
              }}
              placeholder="Search existing chats or type a new topic..."
              maxLength={140}
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl bg-[#F7F7F4] dark:bg-[#12151B] border border-[#DFDFD7] dark:border-[#2E3442] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400"
            />
          </div>

          <div className="max-h-60 overflow-y-auto subtle-scroll space-y-1">
            {filtered.map((canvas) => (
              <button
                key={canvas.id}
                type="button"
                onClick={() => onSelectLink(canvas.title, false)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-left hover:bg-[#F4F4EF] dark:hover:bg-[#232833] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#16181D] dark:text-[#F1F3F5] truncate">
                    {canvas.title}
                  </p>
                  {canvas.description && (
                    <p className="text-xs text-[#646A78] dark:text-[#8891A1] truncate">
                      {canvas.description}
                    </p>
                  )}
                </div>
                <ArrowUpRight className="w-4 h-4 text-[#868C99] shrink-0" />
              </button>
            ))}

            {trimmedQuery && !hasExactMatch && (
              <button
                type="button"
                onClick={() => onSelectLink(trimmedQuery, true)}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-left bg-[#0F766E]/8 dark:bg-teal-400/12 hover:bg-[#0F766E]/15 text-[#0F766E] dark:text-teal-300 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="text-sm font-medium truncate">
                  Create &amp; link [[{trimmedQuery}]]
                </span>
              </button>
            )}

            {filtered.length === 0 && !trimmedQuery && (
              <p className="text-xs text-[#7A808D] dark:text-[#868F9E] text-center py-6">
                Type a topic name to create and link a new chat canvas.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

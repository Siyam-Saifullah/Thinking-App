import React, { useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  CornerDownRight,
  GitBranch,
  Link2,
  LogIn,
  LogOut,
  Network,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  Workflow,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ModelId } from '../lib/ai';
import type { CanvasBacklink } from '../lib/links';
import type { AnswerSourceMode, ThinkingCanvas, ThoughtNode } from '../types';

interface SidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  activeView: 'canvas' | 'graph';
  onChangeView: (view: 'canvas' | 'graph') => void;
  user: User | null;
  authReady: boolean;
  localUnsyncedCount: number;
  isSyncingLocal: boolean;
  answerMode: AnswerSourceMode;
  onChangeAnswerMode: (mode: AnswerSourceMode) => void;
  selectedModel: ModelId;
  onSelectModel: (model: ModelId) => void;
  canvases: ThinkingCanvas[];
  activeCanvasId: string | null;
  nodes: ThoughtNode[];
  selectedNodeId: string | null;
  outgoingLinks: Array<{ targetTitle: string; targetCanvas: ThinkingCanvas | null }>;
  backlinks: CanvasBacklink[];
  canvasTags: string[];
  onSelectCanvas: (canvasId: string) => void;
  onCreateCanvas: () => void;
  onRenameCanvas: (canvasId: string, newTitle: string) => void;
  onDeleteCanvas: (canvasId: string) => void;
  onFocusNode: (nodeId: string) => void;
  onOpenWikilink: (targetTitle: string) => void;
  onOpenBacklink: (canvasId: string, nodeId?: string) => void;
  onOpenCanvasLinkModal: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncLocalToCloud: () => void;
}

export function Sidebar({
  isOpen,
  onCloseMobile,
  activeView,
  onChangeView,
  user,
  authReady,
  localUnsyncedCount,
  isSyncingLocal,
  answerMode,
  onChangeAnswerMode,
  selectedModel,
  onSelectModel,
  canvases,
  activeCanvasId,
  nodes,
  selectedNodeId,
  outgoingLinks,
  backlinks,
  canvasTags,
  onSelectCanvas,
  onCreateCanvas,
  onRenameCanvas,
  onDeleteCanvas,
  onFocusNode,
  onOpenWikilink,
  onOpenBacklink,
  onOpenCanvasLinkModal,
  onSignIn,
  onSignOut,
  onSyncLocalToCloud,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCanvasId, setEditingCanvasId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const treeItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const childrenMap = new Map<string, ThoughtNode[]>();

    for (const n of nodes) {
      if (n.parentId && byId.has(n.parentId)) {
        const list = childrenMap.get(n.parentId) ?? [];
        list.push(n);
        childrenMap.set(n.parentId, list);
      }
    }
    for (const list of childrenMap.values()) {
      list.sort((a, b) => a.createdAtMs - b.createdAtMs);
    }

    const roots = nodes
      .filter((n) => !n.parentId || !byId.has(n.parentId))
      .sort((a, b) => a.createdAtMs - b.createdAtMs);

    const flattened: Array<{ node: ThoughtNode; depth: number }> = [];
    const visited = new Set<string>();

    function walk(node: ThoughtNode, depth: number) {
      if (visited.has(node.id)) return;
      visited.add(node.id);
      flattened.push({ node, depth });
      for (const child of childrenMap.get(node.id) ?? []) {
        walk(child, depth + 1);
      }
    }

    for (const r of roots) walk(r, 0);

    if (!q) return flattened;
    return flattened.filter(
      ({ node }) =>
        node.question.toLowerCase().includes(q) ||
        node.answer.toLowerCase().includes(q) ||
        node.quoteText.toLowerCase().includes(q),
    );
  }, [nodes, searchQuery]);

  if (!isOpen) return null;

  const commitRename = (canvasId: string) => {
    const trimmed = editTitle.trim();
    if (trimmed) {
      onRenameCanvas(canvasId, trimmed);
    }
    setEditingCanvasId(null);
  };

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      <div
        onClick={onCloseMobile}
        aria-hidden="true"
        className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] md:hidden"
      />

      <aside className="fixed inset-y-0 left-0 z-40 md:static md:z-auto w-[min(86vw,300px)] md:w-[272px] shrink-0 h-full flex flex-col bg-white dark:bg-[#16191F] border-r border-[#E5E5DF] dark:border-[#262B36] shadow-2xl md:shadow-none select-none">
        {/* Mobile Drawer Header */}
        <div className="md:hidden flex items-center justify-between px-3.5 py-3 border-b border-[#EFEFE9] dark:border-[#232833]">
          <span className="font-display text-sm font-bold tracking-tight text-[#14171C] dark:text-white">
            Canopy
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="p-1.5 rounded-lg text-[#5A606D] dark:text-[#98A1B0] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#232833] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Workspace View Switcher: Spatial Canvas vs Knowledge Graph */}
        <div className="p-3 border-b border-[#EFEFE9] dark:border-[#232833]">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F4EF] dark:bg-[#12151B]">
            <button
              type="button"
              onClick={() => {
                onChangeView('canvas');
                onCloseMobile();
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeView === 'canvas'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              <Workflow className="w-3.5 h-3.5" />
              Canvas
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeView('graph');
                onCloseMobile();
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeView === 'graph'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              Graph
            </button>
          </div>
        </div>

      {/* Canvases list */}
      <div className="p-3.5 border-b border-[#EFEFE9] dark:border-[#232833] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#5A606D] dark:text-[#8E97A7]">
            Canvases
          </h2>
          <button
            type="button"
            onClick={onCreateCanvas}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#0F766E] dark:text-teal-400 hover:bg-[#0F766E]/10 dark:hover:bg-teal-400/15 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="max-h-[188px] overflow-y-auto subtle-scroll space-y-0.5 pr-0.5">
          {canvases.map((canvas) => {
            const isActive = canvas.id === activeCanvasId;
            const isEditing = editingCanvasId === canvas.id;

            return (
              <div
                key={canvas.id}
                className={`group flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-[#EFEFE9] dark:bg-[#232833] text-[#14171C] dark:text-white font-medium'
                    : 'text-[#4B5260] dark:text-[#A4AEBE] hover:bg-[#F6F6F2] dark:hover:bg-[#1E222B]'
                }`}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitRename(canvas.id);
                    }}
                    className="flex-1 flex items-center gap-1 min-w-0"
                  >
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      autoFocus
                      maxLength={140}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingCanvasId(null);
                      }}
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-xs rounded bg-white dark:bg-[#12151B] border border-[#0F766E] focus:outline-none text-[#16181D] dark:text-white"
                    />
                    <button
                      type="submit"
                      aria-label="Save title"
                      className="p-1 text-[#0F766E] hover:bg-white/60 rounded cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCanvasId(null)}
                      aria-label="Cancel rename"
                      className="p-1 text-[#646A78] hover:bg-white/60 rounded cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectCanvas(canvas.id)}
                      className="flex-1 text-left truncate text-xs cursor-pointer"
                      title={canvas.title}
                    >
                      {canvas.title}
                    </button>
                    <div className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCanvasId(canvas.id);
                          setEditTitle(canvas.title);
                        }}
                        aria-label="Rename canvas"
                        title="Rename"
                        className="p-1 rounded text-[#646A78] hover:text-[#16181D] dark:hover:text-white cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      {canvases.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteCanvas(canvas.id)}
                          aria-label="Delete canvas"
                          title="Delete canvas"
                          className="p-1 rounded text-[#646A78] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Tree Outline & Search */}
      <div className="flex-1 min-h-0 flex flex-col p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#5A606D] dark:text-[#8E97A7]">
            Thread outline
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#7A808D] dark:text-[#7E8796]">
            {nodes.length}
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#868C99]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter thoughts..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#F6F6F2] dark:bg-[#12151B] border border-[#E5E5DF] dark:border-[#262B36] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400"
          />
        </div>

        <div className="flex-1 overflow-y-auto subtle-scroll space-y-0.5 pr-0.5">
          {treeItems.length === 0 ? (
            <p className="text-xs text-[#7A808D] dark:text-[#7E8796] py-6 text-center leading-relaxed">
              {nodes.length === 0
                ? 'Ask a question on the canvas to build your thinking tree.'
                : 'No matching thoughts.'}
            </p>
          ) : (
            treeItems.map(({ node, depth }) => {
              const isSelected = node.id === selectedNodeId;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onFocusNode(node.id)}
                  style={{ paddingLeft: `${10 + Math.min(depth, 5) * 14}px` }}
                  className={`w-full text-left pr-2.5 py-2 rounded-lg transition-colors cursor-pointer space-y-0.5 ${
                    isSelected
                      ? 'bg-[#0F766E]/10 dark:bg-teal-400/15 text-[#14171C] dark:text-white'
                      : 'text-[#444A57] dark:text-[#A4AEBE] hover:bg-[#F6F6F2] dark:hover:bg-[#1E222B]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {node.branchType === 'excerpt' ? (
                      <CornerDownRight className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <GitBranch className="w-3 h-3 shrink-0 text-[#0F766E] dark:text-teal-400" />
                    )}
                    <span className="text-xs font-medium truncate">{node.question}</span>
                  </div>
                  {node.branchType === 'excerpt' && node.quoteText && (
                    <p className="text-[11px] text-amber-800/80 dark:text-amber-300/75 truncate pl-4.5">
                      &ldquo;{node.quoteText}&rdquo;
                    </p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Obsidian-style Links & Backlinks */}
      <div className="px-3.5 py-3 border-t border-[#EFEFE9] dark:border-[#232833] space-y-2 max-h-[156px] overflow-y-auto subtle-scroll">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#5A606D] dark:text-[#8E97A7]">
            Links &amp; backlinks
          </h2>
          <button
            type="button"
            onClick={onOpenCanvasLinkModal}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3 h-3" />
            Link chat
          </button>
        </div>

        {outgoingLinks.length === 0 && backlinks.length === 0 && canvasTags.length === 0 ? (
          <p className="text-[11px] text-[#7A808D] dark:text-[#7E8796] leading-relaxed">
            Type <span className="font-mono">[[Chat Name]]</span> or click Link chat to connect ideas across chats.
          </p>
        ) : (
          <div className="space-y-1.5">
            {outgoingLinks.map((item) => (
              <button
                key={`out_${item.targetTitle}`}
                type="button"
                onClick={() => onOpenWikilink(item.targetTitle)}
                className="w-full flex items-center justify-between gap-1.5 text-left text-xs text-violet-700 dark:text-violet-400 hover:underline cursor-pointer truncate"
                title={item.targetCanvas ? `Open ${item.targetTitle}` : `Create ${item.targetTitle}`}
              >
                <span className="truncate">→ [[{item.targetTitle}]]</span>
                {!item.targetCanvas && (
                  <span className="text-[10px] text-[#868C99] shrink-0">new</span>
                )}
              </button>
            ))}

            {backlinks.map((bl, idx) => (
              <button
                key={`bl_${bl.sourceCanvasId}_${bl.sourceNodeId ?? idx}`}
                type="button"
                onClick={() => onOpenBacklink(bl.sourceCanvasId, bl.sourceNodeId)}
                className="w-full text-left text-xs text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer truncate"
                title={`Referenced in ${bl.sourceCanvasTitle}`}
              >
                ← {bl.sourceCanvasTitle}
              </button>
            ))}

            {canvasTags.length > 0 && (
              <p className="text-[11px] text-[#646A78] dark:text-[#8E97A7] truncate pt-0.5">
                {canvasTags.map((t) => `#${t}`).join(' · ')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Answer Source & Model Mode */}
      <div className="px-3.5 py-3 border-t border-[#EFEFE9] dark:border-[#232833] space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#5A606D] dark:text-[#8E97A7]">
            <span className="font-semibold">Answer source</span>
            <span className="text-[11px] text-[#7A808D] dark:text-[#7E8796]">
              {answerMode === 'paste' ? 'No API limits' : 'Auto stream'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F4EF] dark:bg-[#12151B]">
            <button
              type="button"
              onClick={() => onChangeAnswerMode('paste')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                answerMode === 'paste'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              Paste Gemini
            </button>
            <button
              type="button"
              onClick={() => onChangeAnswerMode('api')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                answerMode === 'api'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              Built-in AI
            </button>
          </div>
        </div>

        {answerMode === 'api' && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F4EF] dark:bg-[#12151B]">
            <button
              type="button"
              onClick={() => onSelectModel('gemini-3.5-flash-lite')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                selectedModel === 'gemini-3.5-flash-lite'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              Fast
            </button>
            <button
              type="button"
              onClick={() => onSelectModel('gemini-4-hydrogen')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                selectedModel === 'gemini-4-hydrogen'
                  ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                  : 'text-[#646A78] dark:text-[#8D96A6] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              Balanced
            </button>
          </div>
        )}
      </div>

      {/* Account & Cloud Sync Footer */}
      <div className="p-3.5 border-t border-[#EFEFE9] dark:border-[#232833] space-y-2.5">
        {user ? (
          <>
            {localUnsyncedCount > 0 && (
              <button
                type="button"
                onClick={onSyncLocalToCloud}
                disabled={isSyncingLocal}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F766E] dark:text-teal-300 bg-[#0F766E]/10 dark:bg-teal-400/15 hover:bg-[#0F766E]/15 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {isSyncingLocal
                  ? 'Importing local maps...'
                  : `Import ${localUnsyncedCount} local ${localUnsyncedCount === 1 ? 'map' : 'maps'}`}
              </button>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#16181D] dark:text-[#F1F3F5] truncate">
                  {user.displayName || 'Signed in'}
                </p>
                <p className="text-[11px] text-[#646A78] dark:text-[#868F9E] flex items-center gap-1">
                  <Cloud className="w-3 h-3 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  Synced to cloud
                </p>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-lg text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] text-[#646A78] dark:text-[#8891A1] leading-relaxed">
              Saved locally in this browser. Sign in with Google to sync your thinking maps across sessions.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              disabled={!authReady}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#16181D] dark:text-[#F1F3F5] bg-[#F3F3EE] dark:bg-[#232833] hover:bg-[#E8E8E0] dark:hover:bg-[#2C3240] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in with Google
            </button>
          </div>
        )}
      </div>
      </aside>
    </>
  );
}

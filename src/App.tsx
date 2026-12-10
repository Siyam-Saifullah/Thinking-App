import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Download,
  Moon,
  Network,
  PanelLeft,
  Plus,
  Sun,
  Workflow,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import { getExcerptPaletteByIndex } from './lib/branchColors';
import {
  autoLayoutTree,
  computeChildPosition,
  computeNewRootPosition,
  estimateNodeHeight,
  exportCanvasToMarkdown,
  getDescendantIds,
  getLineagePath,
  NODE_WIDTH,
  type ChildPlacement,
} from './lib/layout';
import { streamBranchAnswer, type ModelId } from './lib/ai';
import { buildExternalChatPrompt, copyTextToClipboard } from './lib/promptBuilder';
import {
  appendWikilinkToText,
  computeCanvasLinksAndBacklinks,
  exportToObsidianCanvas,
  findCanvasByTitle,
} from './lib/links';
import {
  batchUpdateCloudNodePositions,
  buildExampleThinkingMap,
  createCloudCanvas,
  createCloudExampleMap,
  createCloudNode,
  deleteCloudCanvas,
  deleteCloudNodes,
  deleteLocalCanvasData,
  fetchCloudCanvasNodes,
  loadLocalCanvases,
  loadLocalNodes,
  renameCloudCanvas,
  saveLocalCanvases,
  saveLocalNodes,
  subscribeCanvasNodes,
  subscribeUserCanvases,
  syncLocalCanvasesToCloud,
  updateCloudNodeAnswer,
  updateCloudNodeCollapsed,
  updateCloudNodePosition,
} from './lib/storage';
import {
  clampCoord,
  createNodeId,
  sanitizeText,
  SCHEMA_LIMITS,
  type AnswerSourceMode,
  type BranchType,
  type CanvasViewport,
  type TextSelectionDraft,
  type ThinkingCanvas as ThinkingCanvasModel,
  type ThoughtNode,
} from './types';
import { Sidebar } from './components/Sidebar';
import { ThinkingCanvas } from './components/ThinkingCanvas';
import { GraphView } from './components/GraphView';
import { SelectionBranchPopover } from './components/SelectionBranchPopover';
import { FollowUpComposerModal } from './components/FollowUpComposerModal';
import { NodeReaderModal } from './components/NodeReaderModal';
import { LinkChatModal } from './components/LinkChatModal';

const THEME_STORAGE_KEY = 'canopy_theme_v1';
const MODE_STORAGE_KEY = 'canopy_answer_mode_v1';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return false;
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const closeSidebarOnMobile = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, []);
  const [activeView, setActiveView] = useState<'canvas' | 'graph'>('canvas');
  const [canvases, setCanvases] = useState<ThinkingCanvasModel[]>([]);
  const [activeCanvasId, setActiveCanvasId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<ThoughtNode[]>([]);
  const [workspaceNodesByCanvas, setWorkspaceNodesByCanvas] = useState<
    Record<string, ThoughtNode[]>
  >({});
  const [isLoadingGraph, setIsLoadingGraph] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<CanvasViewport>({ x: 40, y: 20, zoom: 1 });

  const [selectionDraft, setSelectionDraft] = useState<TextSelectionDraft | null>(null);
  const [composerState, setComposerState] = useState<{
    open: boolean;
    parentId: string | null;
    placement: ChildPlacement;
  }>({
    open: false,
    parentId: null,
    placement: 'below',
  });
  const [linkModalState, setLinkModalState] = useState<{
    open: boolean;
    canvasId: string | null;
    nodeId: string | null;
  }>({ open: false, canvasId: null, nodeId: null });
  const [readerTarget, setReaderTarget] = useState<{
    canvasId: string;
    nodeId: string;
  } | null>(null);
  const [hoveredBranchId, setHoveredBranchId] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [localUnsyncedCount, setLocalUnsyncedCount] = useState(0);
  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [answerMode, setAnswerMode] = useState<AnswerSourceMode>(() => {
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'api' || saved === 'paste') return saved;
    } catch {
      // ignore
    }
    return 'paste';
  });
  const [selectedModel, setSelectedModel] = useState<ModelId>('gemini-3.5-flash-lite');

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const nodesRef = useRef<ThoughtNode[]>(nodes);
  nodesRef.current = nodes;

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, answerMode);
    } catch {
      // ignore
    }
  }, [answerMode]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setLocalUnsyncedCount(loadLocalCanvases().length);
    });
    return unsubscribe;
  }, []);

  // Load canvases (Cloud Firestore when signed in, localStorage when guest)
  useEffect(() => {
    if (!authReady) return;

    if (user) {
      let initialized = false;
      const unsubscribe = subscribeUserCanvases(user.uid, async (cloudCanvases) => {
        if (cloudCanvases.length === 0 && !initialized) {
          initialized = true;
          const created = await createCloudCanvas(user.uid, 'Untitled canvas');
          setActiveCanvasId(created.id);
          return;
        }
        initialized = true;
        setCanvases(cloudCanvases);
        setActiveCanvasId((prev) =>
          prev && cloudCanvases.some((c) => c.id === prev) ? prev : cloudCanvases[0]?.id ?? null,
        );
      });
      return unsubscribe;
    }

    // Guest local mode
    let localList = loadLocalCanvases();
    if (localList.length === 0) {
      const now = Date.now();
      const first: ThinkingCanvasModel = {
        id: createNodeId('canvas'),
        ownerId: 'local',
        title: 'Untitled canvas',
        description: '',
        createdAtMs: now,
        updatedAtMs: now,
      };
      localList = [first];
      saveLocalCanvases(localList);
    }
    setCanvases(localList);
    setActiveCanvasId((prev) =>
      prev && localList.some((c) => c.id === prev) ? prev : localList[0].id,
    );
  }, [authReady, user]);

  // Load nodes for active canvas
  useEffect(() => {
    if (!authReady || !activeCanvasId) {
      setNodes([]);
      return;
    }

    setSelectedNodeId(null);
    setSelectionDraft(null);

    if (user) {
      const unsubscribe = subscribeCanvasNodes(user.uid, activeCanvasId, (cloudNodes) => {
        setNodes((prev) => {
          // Preserve active streaming state for in-flight nodes so live chunks aren't clobbered
          const streamingById = new Map(
            prev.filter((n) => n.isStreaming).map((n) => [n.id, n]),
          );
          return cloudNodes.map((n) => {
            const live = streamingById.get(n.id);
            return live ? { ...n, answer: live.answer, isStreaming: true } : n;
          });
        });
      });
      return unsubscribe;
    }

    setNodes(loadLocalNodes(activeCanvasId));
  }, [authReady, user, activeCanvasId]);

  const activeCanvas = useMemo(
    () => canvases.find((c) => c.id === activeCanvasId) ?? null,
    [canvases, activeCanvasId],
  );

  // Keep workspace-wide node index synced for backlinks and Obsidian Graph View
  useEffect(() => {
    if (!authReady || canvases.length === 0) return;

    if (!user) {
      const next: Record<string, ThoughtNode[]> = {};
      for (const c of canvases) {
        next[c.id] = c.id === activeCanvasId ? nodes : loadLocalNodes(c.id);
      }
      setWorkspaceNodesByCanvas(next);
      return;
    }

    // Keep active canvas fresh immediately
    if (activeCanvasId) {
      setWorkspaceNodesByCanvas((prev) => ({ ...prev, [activeCanvasId]: nodes }));
    }
  }, [authReady, user, canvases, activeCanvasId, nodes]);

  // Fetch all other cloud canvases' nodes on demand for Graph View & backlinks
  useEffect(() => {
    if (!authReady || !user || canvases.length === 0) return;
    let cancelled = false;

    const loadMissing = async () => {
      const missing = canvases.filter(
        (c) => c.id !== activeCanvasId && (activeView === 'graph' || !workspaceNodesByCanvas[c.id]),
      );
      if (missing.length === 0) return;
      if (activeView === 'graph') setIsLoadingGraph(true);
      try {
        const fetchedEntries = await Promise.all(
          missing.slice(0, 25).map(async (c) => {
            const list = await fetchCloudCanvasNodes(user.uid, c.id);
            return [c.id, list] as const;
          }),
        );
        if (cancelled) return;
        setWorkspaceNodesByCanvas((prev) => {
          const updated = { ...prev };
          for (const [id, list] of fetchedEntries) {
            updated[id] = list;
          }
          return updated;
        });
      } finally {
        if (!cancelled) setIsLoadingGraph(false);
      }
    };

    loadMissing();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, canvases.length, activeView]);

  const { outgoing: outgoingLinks, backlinks, tags: canvasTags } = useMemo(
    () => computeCanvasLinksAndBacklinks(activeCanvas, canvases, workspaceNodesByCanvas),
    [activeCanvas, canvases, workspaceNodesByCanvas],
  );

  // Smooth pan to center a specific node
  const focusNode = useCallback((nodeId: string) => {
    const target = nodesRef.current.find((n) => n.id === nodeId);
    if (!target) return;
    setSelectedNodeId(nodeId);
    const estH = estimateNodeHeight(target);
    const isDesktopSidebar = sidebarOpen && window.innerWidth >= 768;
    const viewW = window.innerWidth - (isDesktopSidebar ? 272 : 0);
    const viewH = window.innerHeight - 56;
    setViewport((prev) => {
      const mobileFit = window.innerWidth < 640 ? Math.min(0.86, (viewW - 24) / NODE_WIDTH) : prev.zoom;
      const zoom = Math.max(0.45, Math.min(1.05, window.innerWidth < 640 ? mobileFit : Math.max(0.75, prev.zoom)));
      return {
        zoom,
        x: Math.round(viewW / 2 - (target.x + NODE_WIDTH / 2) * zoom),
        y: Math.round(viewH / 2 - (target.y + estH / 2) * zoom),
      };
    });
  }, [sidebarOpen]);

  const fitView = useCallback(() => {
    const list = nodesRef.current;
    if (list.length === 0) {
      setViewport({ x: 24, y: 20, zoom: 1 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of list) {
      const h = estimateNodeHeight(n);
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + h);
    }
    const contentW = Math.max(NODE_WIDTH, maxX - minX);
    const contentH = Math.max(240, maxY - minY);
    const isDesktopSidebar = sidebarOpen && window.innerWidth >= 768;
    const availW = window.innerWidth - (isDesktopSidebar ? 272 : 0);
    const padX = window.innerWidth < 640 ? 32 : 120;
    const padY = window.innerWidth < 640 ? 140 : 180;
    const viewW = Math.max(240, availW - padX);
    const viewH = Math.max(240, window.innerHeight - padY);
    const zoom = Math.max(0.28, Math.min(1, Math.min(viewW / contentW, viewH / contentH)));
    const offsetX = (availW - contentW * zoom) / 2 - minX * zoom;
    const offsetY = (window.innerHeight - 56 - contentH * zoom) / 2 - minY * zoom;
    setViewport({ x: Math.round(offsetX), y: Math.round(offsetY), zoom });
  }, [sidebarOpen]);

  // Helper to update nodes in local state + persist localStorage in guest mode
  const commitLocalNodes = useCallback(
    (updater: (prev: ThoughtNode[]) => ThoughtNode[]) => {
      setNodes((prev) => {
        const next = updater(prev);
        if (!user && activeCanvasId) {
          saveLocalNodes(activeCanvasId, next);
        }
        return next;
      });
    },
    [user, activeCanvasId],
  );

  // Core AI streaming runner for a node
  const runNodeGeneration = useCallback(
    async (
      targetNode: ThoughtNode,
      lineageWithoutTarget: ThoughtNode[],
      shouldAutoTitle: boolean,
    ) => {
      const controller = new AbortController();
      abortControllersRef.current.set(targetNode.id, controller);

      let latestAnswer = '';
      try {
        latestAnswer = await streamBranchAnswer({
          question: targetNode.question,
          branchType: targetNode.branchType,
          quoteText: targetNode.quoteText,
          lineage: lineageWithoutTarget,
          model: selectedModel,
          signal: controller.signal,
          onChunk: (accumulated) => {
            latestAnswer = accumulated;
            setNodes((prev) =>
              prev.map((n) =>
                n.id === targetNode.id
                  ? { ...n, answer: accumulated, isStreaming: true, error: undefined }
                  : n,
              ),
            );
          },
        });

        const finalAnswer = latestAnswer.slice(0, SCHEMA_LIMITS.ANSWER_MAX);
        commitLocalNodes((prev) =>
          prev.map((n) =>
            n.id === targetNode.id
              ? { ...n, answer: finalAnswer, isStreaming: false, error: undefined, updatedAtMs: Date.now() }
              : n,
          ),
        );

        if (user) {
          await updateCloudNodeAnswer(targetNode.canvasId, targetNode.id, finalAnswer);
        }

        if (shouldAutoTitle) {
          const clean = targetNode.question.replace(/\s+/g, ' ').replace(/[?!.]+$/, '').trim();
          const derivedTitle = clean.length > 52 ? `${clean.slice(0, 49).trimEnd()}...` : clean;
          if (derivedTitle) {
            if (user) {
              await renameCloudCanvas(targetNode.canvasId, derivedTitle);
            } else {
              setCanvases((prev) => {
                const updated = prev.map((c) =>
                  c.id === targetNode.canvasId
                    ? { ...c, title: derivedTitle, updatedAtMs: Date.now() }
                    : c,
                );
                saveLocalCanvases(updated);
                return updated;
              });
            }
          }
        }
      } catch (error) {
        const isAbort = error instanceof DOMException && error.name === 'AbortError';
        if (isAbort) {
          const partial = latestAnswer.slice(0, SCHEMA_LIMITS.ANSWER_MAX);
          commitLocalNodes((prev) =>
            prev.map((n) =>
              n.id === targetNode.id ? { ...n, answer: partial, isStreaming: false } : n,
            ),
          );
          if (user && partial) {
            await updateCloudNodeAnswer(targetNode.canvasId, targetNode.id, partial);
          }
        } else {
          const message =
            error instanceof Error ? error.message : 'Unable to generate answer right now.';
          commitLocalNodes((prev) =>
            prev.map((n) =>
              n.id === targetNode.id
                ? { ...n, isStreaming: false, error: message }
                : n,
            ),
          );
        }
      } finally {
        abortControllersRef.current.delete(targetNode.id);
      }
    },
    [user, commitLocalNodes, selectedModel],
  );

  // Helper to derive canvas title from first question
  const autoTitleCanvasIfNeeded = useCallback(
    async (canvasId: string, question: string) => {
      const clean = question.replace(/\s+/g, ' ').replace(/[?!.]+$/, '').trim();
      const derivedTitle = clean.length > 52 ? `${clean.slice(0, 49).trimEnd()}...` : clean;
      if (!derivedTitle) return;
      if (user) {
        await renameCloudCanvas(canvasId, derivedTitle);
      } else {
        setCanvases((prev) => {
          const updated = prev.map((c) =>
            c.id === canvasId ? { ...c, title: derivedTitle, updatedAtMs: Date.now() } : c,
          );
          saveLocalCanvases(updated);
          return updated;
        });
      }
    },
    [user],
  );

  // Create a Root, Follow-up, Side Branch, or Excerpt branch node (Paste from Gemini OR Built-in AI)
  const createBranchNode = useCallback(
    async (
      question: string,
      branchType: BranchType,
      parentId: string | null,
      quoteText = '',
      pastedAnswer?: string,
      modeOverride?: AnswerSourceMode,
      placement?: ChildPlacement,
      anchorOffsetY?: number,
    ) => {
      if (!activeCanvasId) return;
      const cleanQuestion = sanitizeText(question, SCHEMA_LIMITS.QUESTION_MAX);
      if (!cleanQuestion) return;

      const effectiveMode = modeOverride ?? answerMode;
      const cleanPasted = pastedAnswer ? pastedAnswer.trim().slice(0, SCHEMA_LIMITS.ANSWER_MAX) : '';
      const shouldStreamApi = effectiveMode === 'api' && !cleanPasted;

      const currentNodes = nodesRef.current;
      const parent = parentId ? currentNodes.find((n) => n.id === parentId) ?? null : null;
      const effectiveType: BranchType = parent ? branchType : 'root';
      const cleanQuote =
        effectiveType === 'excerpt' ? sanitizeText(quoteText, SCHEMA_LIMITS.QUOTE_MAX) : '';

      const effectivePlacement: ChildPlacement =
        placement ?? (effectiveType === 'excerpt' ? 'side' : 'below');

      const parentEl = parent
        ? (document.querySelector(`[data-node-id="${parent.id}"]`) as HTMLElement | null)
        : null;
      const measuredParentHeight = parentEl?.offsetHeight || undefined;

      const pos = parent
        ? computeChildPosition(
            parent,
            currentNodes,
            effectivePlacement,
            measuredParentHeight,
            anchorOffsetY,
          )
        : computeNewRootPosition(currentNodes);

      const now = Date.now();
      const newNode: ThoughtNode = {
        id: createNodeId('node'),
        ownerId: user?.uid ?? 'local',
        canvasId: activeCanvasId,
        parentId: parent ? parent.id : '',
        branchType: effectiveType,
        quoteText: cleanQuote,
        question: cleanQuestion,
        answer: cleanPasted,
        x: clampCoord(pos.x),
        y: clampCoord(pos.y),
        collapsed: false,
        createdAtMs: now,
        updatedAtMs: now,
        isStreaming: shouldStreamApi,
      };

      const isFirstNodeOfUntitled =
        currentNodes.length === 0 &&
        activeCanvas?.title.toLowerCase().startsWith('untitled');

      commitLocalNodes((prev) => [...prev, newNode]);
      setSelectedNodeId(newNode.id);
      setSelectionDraft(null);
      setComposerState({ open: false, parentId: null, placement: 'below' });

      // Pan viewport smoothly to reveal the new node
      window.requestAnimationFrame(() => {
        const isDesktopSidebar = sidebarOpen && window.innerWidth >= 768;
        const viewW = window.innerWidth - (isDesktopSidebar ? 272 : 0);
        const viewH = window.innerHeight - 56;
        setViewport((prev) => {
          const zoom =
            window.innerWidth < 640
              ? Math.min(0.86, Math.max(0.55, (viewW - 24) / NODE_WIDTH))
              : prev.zoom;
          return {
            zoom,
            x: Math.round(viewW * 0.5 - (newNode.x + NODE_WIDTH / 2) * zoom),
            y: Math.round(viewH * 0.42 - (newNode.y + 130) * zoom),
          };
        });
      });

      const lineage = parent ? getLineagePath(parent.id, currentNodes) : [];

      if (effectiveMode === 'paste' && !cleanPasted) {
        const promptForGemini = buildExternalChatPrompt(
          cleanQuestion,
          effectiveType,
          cleanQuote,
          lineage,
        );
        const copied = await copyTextToClipboard(promptForGemini);
        showToast(
          copied
            ? 'Prompt copied — paste into Gemini Chat, then paste the reply in the card'
            : 'Branch created — click Copy prompt on the card to send to Gemini Chat',
        );
      }

      if (user) {
        await createCloudNode(newNode);
      }

      if (shouldStreamApi) {
        await runNodeGeneration(newNode, lineage, Boolean(isFirstNodeOfUntitled));
      } else if (isFirstNodeOfUntitled) {
        await autoTitleCanvasIfNeeded(activeCanvasId, cleanQuestion);
      }
    },
    [
      activeCanvasId,
      activeCanvas,
      answerMode,
      user,
      commitLocalNodes,
      sidebarOpen,
      runNodeGeneration,
      autoTitleCanvasIfNeeded,
      showToast,
    ],
  );

  const handleSavePastedAnswer = useCallback(
    async (nodeId: string, pastedAnswer: string, canvasIdOverride?: string) => {
      const cleanAnswer = pastedAnswer.trim().slice(0, SCHEMA_LIMITS.ANSWER_MAX);
      if (!cleanAnswer) return;

      const targetCanvasId = canvasIdOverride ?? activeCanvasId;
      if (!targetCanvasId) return;

      if (targetCanvasId === activeCanvasId) {
        commitLocalNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? { ...n, answer: cleanAnswer, isStreaming: false, error: undefined, updatedAtMs: Date.now() }
              : n,
          ),
        );
      } else {
        const list = workspaceNodesByCanvas[targetCanvasId] ?? loadLocalNodes(targetCanvasId);
        const updatedList = list.map((n) =>
          n.id === nodeId
            ? { ...n, answer: cleanAnswer, isStreaming: false, error: undefined, updatedAtMs: Date.now() }
            : n,
        );
        if (!user) {
          saveLocalNodes(targetCanvasId, updatedList);
        }
        setWorkspaceNodesByCanvas((prev) => ({ ...prev, [targetCanvasId]: updatedList }));
      }

      if (user) {
        await updateCloudNodeAnswer(targetCanvasId, nodeId, cleanAnswer);
      }
      showToast('Saved Gemini reply');
    },
    [user, activeCanvasId, workspaceNodesByCanvas, commitLocalNodes, showToast],
  );

  const handleCopyNodePrompt = useCallback(
    async (nodeId: string, canvasIdOverride?: string): Promise<boolean> => {
      const targetCanvasId = canvasIdOverride ?? activeCanvasId;
      const list =
        !targetCanvasId || targetCanvasId === activeCanvasId
          ? nodesRef.current
          : workspaceNodesByCanvas[targetCanvasId] ?? loadLocalNodes(targetCanvasId);
      const target = list.find((n) => n.id === nodeId);
      if (!target) return false;
      const lineage = target.parentId ? getLineagePath(target.parentId, list) : [];
      const promptText = buildExternalChatPrompt(
        target.question,
        target.branchType,
        target.quoteText,
        lineage,
      );
      const copied = await copyTextToClipboard(promptText);
      if (copied) {
        showToast('Context prompt copied for Gemini Chat');
      }
      return copied;
    },
    [activeCanvasId, workspaceNodesByCanvas, showToast],
  );

  const handleStopStream = useCallback((nodeId: string) => {
    const controller = abortControllersRef.current.get(nodeId);
    if (controller) {
      controller.abort();
    }
  }, []);

  const handleRegenerate = useCallback(
    async (nodeId: string) => {
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;
      const lineage = target.parentId
        ? getLineagePath(target.parentId, nodesRef.current)
        : [];

      commitLocalNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, answer: '', isStreaming: true, error: undefined } : n,
        ),
      );
      await runNodeGeneration(target, lineage, false);
    },
    [commitLocalNodes, runNodeGeneration],
  );

  const handleNodeDragMove = useCallback((nodeId: string, x: number, y: number) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === nodeId ? { ...n, x: clampCoord(x), y: clampCoord(y) } : n)),
    );
  }, []);

  const handleNodeDragEnd = useCallback(
    async (nodeId: string, x: number, y: number) => {
      const cx = clampCoord(x);
      const cy = clampCoord(y);
      commitLocalNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, x: cx, y: cy, updatedAtMs: Date.now() } : n)),
      );
      if (user && activeCanvasId) {
        await updateCloudNodePosition(activeCanvasId, nodeId, cx, cy);
      }
    },
    [user, activeCanvasId, commitLocalNodes],
  );

  const handleToggleCollapse = useCallback(
    async (nodeId: string) => {
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;
      const nextCollapsed = !target.collapsed;
      commitLocalNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, collapsed: nextCollapsed } : n)),
      );
      if (user && activeCanvasId) {
        await updateCloudNodeCollapsed(activeCanvasId, nodeId, nextCollapsed);
      }
    },
    [user, activeCanvasId, commitLocalNodes],
  );

  const handleDeleteNode = useCallback(
    async (nodeId: string) => {
      const descendants = getDescendantIds(nodeId, nodesRef.current);
      const toRemove = [nodeId, ...descendants];
      const removeSet = new Set(toRemove);

      for (const id of toRemove) {
        abortControllersRef.current.get(id)?.abort();
      }

      commitLocalNodes((prev) => prev.filter((n) => !removeSet.has(n.id)));
      if (selectedNodeId && removeSet.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
      if (
        readerTarget &&
        readerTarget.canvasId === activeCanvasId &&
        removeSet.has(readerTarget.nodeId)
      ) {
        setReaderTarget(null);
      }
      if (user && activeCanvasId) {
        await deleteCloudNodes(activeCanvasId, toRemove);
      }
    },
    [user, activeCanvasId, commitLocalNodes, selectedNodeId, readerTarget],
  );

  const handleAutoLayout = useCallback(async () => {
    const positions = autoLayoutTree(nodesRef.current);
    const updates: Array<{ id: string; x: number; y: number }> = [];

    commitLocalNodes((prev) =>
      prev.map((n) => {
        const pos = positions.get(n.id);
        if (!pos) return n;
        updates.push({ id: n.id, x: pos.x, y: pos.y });
        return { ...n, x: pos.x, y: pos.y };
      }),
    );

    if (user && activeCanvasId && updates.length > 0) {
      await batchUpdateCloudNodePositions(activeCanvasId, updates);
    }
    window.requestAnimationFrame(() => fitView());
  }, [user, activeCanvasId, commitLocalNodes, fitView]);

  // Canvas CRUD
  const handleCreateCanvas = async () => {
    if (user) {
      const created = await createCloudCanvas(user.uid, 'Untitled canvas');
      setActiveCanvasId(created.id);
    } else {
      const now = Date.now();
      const created: ThinkingCanvasModel = {
        id: createNodeId('canvas'),
        ownerId: 'local',
        title: 'Untitled canvas',
        description: '',
        createdAtMs: now,
        updatedAtMs: now,
      };
      const next = [created, ...canvases];
      saveLocalCanvases(next);
      setCanvases(next);
      setActiveCanvasId(created.id);
    }
    setViewport({ x: 40, y: 20, zoom: 1 });
  };

  const handleRenameCanvas = async (canvasId: string, newTitle: string) => {
    const clean = sanitizeText(newTitle, SCHEMA_LIMITS.TITLE_MAX);
    if (!clean) return;
    if (user) {
      await renameCloudCanvas(canvasId, clean);
    } else {
      const next = canvases.map((c) =>
        c.id === canvasId ? { ...c, title: clean, updatedAtMs: Date.now() } : c,
      );
      saveLocalCanvases(next);
      setCanvases(next);
    }
  };

  const handleDeleteCanvas = async (canvasId: string) => {
    if (canvases.length <= 1) return;
    if (user) {
      await deleteCloudCanvas(user.uid, canvasId);
    } else {
      deleteLocalCanvasData(canvasId);
      const next = canvases.filter((c) => c.id !== canvasId);
      setCanvases(next);
      if (activeCanvasId === canvasId) {
        setActiveCanvasId(next[0]?.id ?? null);
      }
    }
  };

  const handleLoadExample = async () => {
    if (user) {
      const created = await createCloudExampleMap(user.uid);
      setActiveCanvasId(created.id);
      window.setTimeout(() => fitView(), 220);
      return;
    }
    const { canvas, nodes: exampleNodes } = buildExampleThinkingMap('local');
    const nextCanvases = [canvas, ...canvases];
    saveLocalCanvases(nextCanvases);
    saveLocalNodes(canvas.id, exampleNodes);
    setCanvases(nextCanvases);
    setActiveCanvasId(canvas.id);
    setNodes(exampleNodes);
    window.setTimeout(() => fitView(), 80);
  };

  const handleExportMarkdown = () => {
    if (!activeCanvas || nodes.length === 0) return;
    const md = exportCanvasToMarkdown(activeCanvas, nodes);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = activeCanvas.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'canopy-map';
    link.download = `${slug}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportMenuOpen(false);
    showToast('Exported thinking tree as Markdown');
  };

  const handleExportObsidianCanvas = () => {
    if (!activeCanvas || nodes.length === 0) return;
    const jsonCanvas = exportToObsidianCanvas(activeCanvas, nodes);
    const blob = new Blob([jsonCanvas], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = activeCanvas.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'canopy-map';
    link.download = `${slug}.canvas`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportMenuOpen(false);
    showToast('Exported Obsidian .canvas file');
  };

  const createNamedCanvas = useCallback(
    async (title: string): Promise<ThinkingCanvasModel> => {
      const clean = sanitizeText(title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled canvas';
      if (user) {
        return createCloudCanvas(user.uid, clean);
      }
      const now = Date.now();
      const created: ThinkingCanvasModel = {
        id: createNodeId('canvas'),
        ownerId: 'local',
        title: clean,
        description: '',
        createdAtMs: now,
        updatedAtMs: now,
      };
      const next = [created, ...canvases];
      saveLocalCanvases(next);
      setCanvases(next);
      return created;
    },
    [user, canvases],
  );

  const handleOpenWikilink = useCallback(
    async (targetTitle: string) => {
      const existing = findCanvasByTitle(targetTitle, canvases);
      if (existing) {
        setActiveCanvasId(existing.id);
        setActiveView('canvas');
        showToast(`Opened [[${existing.title}]]`);
        return;
      }
      const created = await createNamedCanvas(targetTitle);
      setActiveCanvasId(created.id);
      setActiveView('canvas');
      setViewport({ x: 40, y: 20, zoom: 1 });
      showToast(`Created linked chat [[${created.title}]]`);
    },
    [canvases, createNamedCanvas, showToast],
  );

  const handleOpenCanvasAndNode = useCallback(
    (canvasId: string, nodeId?: string) => {
      const sameCanvas = canvasId === activeCanvasId;
      setActiveCanvasId(canvasId);
      setActiveView('canvas');
      if (nodeId) {
        window.setTimeout(() => focusNode(nodeId), sameCanvas ? 40 : 240);
      }
    },
    [activeCanvasId, focusNode],
  );

  const handleApplyChatLink = useCallback(
    async (targetTitle: string, createIfMissing: boolean) => {
      const targetCanvasId = linkModalState.canvasId ?? activeCanvasId;
      const targetNodeId = linkModalState.nodeId;
      setLinkModalState({ open: false, canvasId: null, nodeId: null });

      if (!targetCanvasId) return;

      if (createIfMissing && !findCanvasByTitle(targetTitle, canvases)) {
        await createNamedCanvas(targetTitle);
      }

      if (targetNodeId) {
        const list =
          targetCanvasId === activeCanvasId
            ? nodesRef.current
            : workspaceNodesByCanvas[targetCanvasId] ?? loadLocalNodes(targetCanvasId);
        const targetNode = list.find((n) => n.id === targetNodeId);
        if (!targetNode) return;

        const nextAnswer = appendWikilinkToText(targetNode.answer, targetTitle).slice(
          0,
          SCHEMA_LIMITS.ANSWER_MAX,
        );

        if (targetCanvasId === activeCanvasId) {
          commitLocalNodes((prev) =>
            prev.map((n) =>
              n.id === targetNodeId ? { ...n, answer: nextAnswer, updatedAtMs: Date.now() } : n,
            ),
          );
        } else if (!user) {
          const updatedList = list.map((n) =>
            n.id === targetNodeId ? { ...n, answer: nextAnswer, updatedAtMs: Date.now() } : n,
          );
          saveLocalNodes(targetCanvasId, updatedList);
          setWorkspaceNodesByCanvas((prev) => ({ ...prev, [targetCanvasId]: updatedList }));
        }

        if (user) {
          await updateCloudNodeAnswer(targetCanvasId, targetNodeId, nextAnswer);
          setWorkspaceNodesByCanvas((prev) => ({
            ...prev,
            [targetCanvasId]: (prev[targetCanvasId] ?? []).map((n) =>
              n.id === targetNodeId ? { ...n, answer: nextAnswer } : n,
            ),
          }));
        }
        showToast(`Linked to [[${targetTitle}]]`);
        return;
      }

      // Canvas-level wikilink saved into canvas description
      const canvasObj = canvases.find((c) => c.id === targetCanvasId);
      if (!canvasObj) return;
      const nextDesc = appendWikilinkToText(canvasObj.description, targetTitle).slice(
        0,
        SCHEMA_LIMITS.DESCRIPTION_MAX,
      );
      if (user) {
        await renameCloudCanvas(canvasObj.id, canvasObj.title, nextDesc);
      } else {
        const nextList = canvases.map((c) =>
          c.id === canvasObj.id ? { ...c, description: nextDesc, updatedAtMs: Date.now() } : c,
        );
        saveLocalCanvases(nextList);
        setCanvases(nextList);
      }
      showToast(`Linked chat to [[${targetTitle}]]`);
    },
    [
      linkModalState,
      activeCanvasId,
      canvases,
      createNamedCanvas,
      workspaceNodesByCanvas,
      commitLocalNodes,
      user,
      showToast,
    ],
  );

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in with Google');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Signed out');
  };

  const handleSyncLocalToCloud = async () => {
    if (!user) return;
    setIsSyncingLocal(true);
    try {
      const count = await syncLocalCanvasesToCloud(user.uid);
      setLocalUnsyncedCount(0);
      showToast(`Imported ${count} local ${count === 1 ? 'map' : 'maps'} to cloud`);
    } finally {
      setIsSyncingLocal(false);
    }
  };

  const composerParent = useMemo(
    () => (composerState.parentId ? nodes.find((n) => n.id === composerState.parentId) ?? null : null),
    [composerState.parentId, nodes],
  );

  const readerCanvasNodes = useMemo(() => {
    if (!readerTarget) return [];
    return readerTarget.canvasId === activeCanvasId
      ? nodes
      : workspaceNodesByCanvas[readerTarget.canvasId] ?? [];
  }, [readerTarget, activeCanvasId, nodes, workspaceNodesByCanvas]);

  const readerNode = useMemo(
    () => (readerTarget ? readerCanvasNodes.find((n) => n.id === readerTarget.nodeId) ?? null : null),
    [readerTarget, readerCanvasNodes],
  );

  const readerParentNode = useMemo(
    () =>
      readerNode && readerNode.parentId
        ? readerCanvasNodes.find((n) => n.id === readerNode.parentId) ?? null
        : null,
    [readerNode, readerCanvasNodes],
  );

  const readerChildNodes = useMemo(() => {
    if (!readerNode) return [];
    return readerCanvasNodes
      .filter((n) => n.parentId === readerNode.id)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [readerNode, readerCanvasNodes]);

  const readerExcerptBranches = useMemo(() => {
    if (!readerNode) return [];
    return readerCanvasNodes
      .filter((n) => n.parentId === readerNode.id && n.branchType === 'excerpt' && n.quoteText)
      .sort((a, b) => a.createdAtMs - b.createdAtMs)
      .map((n, idx) => ({
        id: n.id,
        quoteText: n.quoteText,
        question: n.question,
        palette: getExcerptPaletteByIndex(idx),
      }));
  }, [readerNode, readerCanvasNodes]);

  const readerAccentPalette = useMemo(() => {
    if (!readerNode || readerNode.branchType !== 'excerpt' || !readerNode.parentId) {
      return undefined;
    }
    const siblingExcerpts = readerCanvasNodes
      .filter((n) => n.parentId === readerNode.parentId && n.branchType === 'excerpt')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    const idx = siblingExcerpts.findIndex((n) => n.id === readerNode.id);
    return idx >= 0 ? getExcerptPaletteByIndex(idx) : undefined;
  }, [readerNode, readerCanvasNodes]);

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#F6F6F3] dark:bg-[#111317] text-[#16181D] dark:text-[#F1F3F5] overflow-hidden">
      {/* Workspace Top Bar */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-2 sm:gap-6 px-3 sm:px-4 bg-white dark:bg-[#16191F] border-b border-[#E5E5DF] dark:border-[#262B36] z-30">
        {/* Left: Sidebar toggle + Brand wordmark + Active Canvas Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            className="p-2 rounded-lg text-[#5A606D] dark:text-[#98A1B0] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#232833] transition-colors cursor-pointer shrink-0"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <span className="font-display text-base font-bold tracking-tight text-[#14171C] dark:text-white whitespace-nowrap shrink-0">
            Canopy
          </span>

          {activeCanvas && (
            <>
              <span aria-hidden="true" className="hidden sm:inline text-[#C8C8BE] dark:text-[#3A4150] shrink-0">
                /
              </span>
              <span className="hidden sm:inline text-sm font-medium text-[#4B5260] dark:text-[#C0C8D6] truncate max-w-[200px] lg:max-w-[380px]">
                {activeCanvas.title}
              </span>
            </>
          )}
        </div>

        {/* Center (Mobile only): Instant 1-tap Canvas / Graph switcher */}
        <div className="flex md:hidden items-center gap-0.5 p-0.5 rounded-lg bg-[#F4F4EF] dark:bg-[#12151B] border border-[#E5E5DF] dark:border-[#262B36] shrink-0">
          <button
            type="button"
            onClick={() => setActiveView('canvas')}
            aria-label="Canvas view"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeView === 'canvas'
                ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                : 'text-[#646A78] dark:text-[#8D96A6]'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            <span>Canvas</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('graph')}
            aria-label="Graph view"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeView === 'graph'
                ? 'bg-white dark:bg-[#232833] text-[#14171C] dark:text-white shadow-xs'
                : 'text-[#646A78] dark:text-[#8D96A6]'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>
        </div>

        {/* Right: Utility actions + Primary CTA */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {nodes.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((prev) => !prev)}
                aria-label="Export canvas"
                className="inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-1.5 text-xs font-medium text-[#4B5260] dark:text-[#B4BCCB] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#232833] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">Export</span>
              </button>
              {exportMenuOpen && (
                <div
                  onMouseLeave={() => setExportMenuOpen(false)}
                  className="absolute right-0 top-10 z-50 w-52 rounded-xl bg-white dark:bg-[#1B1F27] border border-[#E2E2DA] dark:border-[#2C3240] shadow-xl p-1.5 space-y-0.5"
                >
                  <button
                    type="button"
                    onClick={handleExportObsidianCanvas}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-[#16181D] dark:text-[#F1F3F5] hover:bg-[#F4F4EF] dark:hover:bg-[#242934] rounded-lg transition-colors cursor-pointer"
                  >
                    Obsidian Canvas (.canvas)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-[#16181D] dark:text-[#F1F3F5] hover:bg-[#F4F4EF] dark:hover:bg-[#242934] rounded-lg transition-colors cursor-pointer"
                  >
                    Markdown outline (.md)
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg text-[#5A606D] dark:text-[#98A1B0] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#232833] transition-colors cursor-pointer shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('canvas');
              setComposerState({ open: true, parentId: null, placement: 'below' });
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New question</span>
            <span className="sm:hidden">Ask</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          onCloseMobile={closeSidebarOnMobile}
          activeView={activeView}
          onChangeView={setActiveView}
          user={user}
          authReady={authReady}
          localUnsyncedCount={localUnsyncedCount}
          isSyncingLocal={isSyncingLocal}
          answerMode={answerMode}
          onChangeAnswerMode={setAnswerMode}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          canvases={canvases}
          activeCanvasId={activeCanvasId}
          nodes={nodes}
          selectedNodeId={selectedNodeId}
          outgoingLinks={outgoingLinks}
          backlinks={backlinks}
          canvasTags={canvasTags}
          onSelectCanvas={(id) => {
            setActiveCanvasId(id);
            setActiveView('canvas');
            setViewport({ x: 24, y: 20, zoom: 1 });
            closeSidebarOnMobile();
          }}
          onCreateCanvas={() => {
            handleCreateCanvas();
            closeSidebarOnMobile();
          }}
          onRenameCanvas={handleRenameCanvas}
          onDeleteCanvas={handleDeleteCanvas}
          onFocusNode={(id) => {
            setActiveView('canvas');
            focusNode(id);
            closeSidebarOnMobile();
          }}
          onOpenWikilink={(title) => {
            handleOpenWikilink(title);
            closeSidebarOnMobile();
          }}
          onOpenBacklink={(cid, nid) => {
            handleOpenCanvasAndNode(cid, nid);
            closeSidebarOnMobile();
          }}
          onOpenCanvasLinkModal={() => {
            setLinkModalState({ open: true, canvasId: activeCanvasId, nodeId: null });
            closeSidebarOnMobile();
          }}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onSyncLocalToCloud={handleSyncLocalToCloud}
        />

        {activeView === 'graph' ? (
          <GraphView
            canvases={canvases}
            activeCanvasId={activeCanvasId}
            nodesByCanvas={workspaceNodesByCanvas}
            isLoadingAll={isLoadingGraph}
            darkMode={darkMode}
            onOpenCanvasNode={handleOpenCanvasAndNode}
            onReadNode={(canvasId, nodeId) => setReaderTarget({ canvasId, nodeId })}
            onCreateLinkedCanvas={handleOpenWikilink}
            onRequestLinkCanvas={(canvasId, nodeId) =>
              setLinkModalState({ open: true, canvasId, nodeId: nodeId ?? null })
            }
          />
        ) : (
          <ThinkingCanvas
            nodes={nodes}
            selectedNodeId={selectedNodeId}
            answerMode={answerMode}
            darkMode={darkMode}
            onChangeAnswerMode={setAnswerMode}
            viewport={viewport}
            onViewportChange={setViewport}
            onSelectNode={setSelectedNodeId}
            onNodeDragMove={handleNodeDragMove}
            onNodeDragEnd={handleNodeDragEnd}
            onAskRoot={(q, pasted, mode) => createBranchNode(q, 'root', null, '', pasted, mode)}
            onLoadExample={handleLoadExample}
            onOpenFollowUp={(nodeId, placement) => {
              setSelectedNodeId(nodeId);
              setComposerState({ open: true, parentId: nodeId, placement });
            }}
            onOpenNewRootModal={() =>
              setComposerState({ open: true, parentId: null, placement: 'below' })
            }
            onTextSelect={setSelectionDraft}
            onToggleCollapse={handleToggleCollapse}
            onOpenReader={(nodeId) => {
              if (activeCanvasId) {
                setReaderTarget({ canvasId: activeCanvasId, nodeId });
              }
            }}
            onRegenerate={handleRegenerate}
            onStopStream={handleStopStream}
            onDeleteNode={handleDeleteNode}
            onSavePastedAnswer={handleSavePastedAnswer}
            onCopyNodePrompt={handleCopyNodePrompt}
            onOpenLinkModal={(nodeId) =>
              setLinkModalState({ open: true, canvasId: activeCanvasId, nodeId })
            }
            onOpenWikilink={handleOpenWikilink}
            onAutoLayout={handleAutoLayout}
            onFocusNode={focusNode}
            onFitView={fitView}
            hideBottomQuickBar={composerState.open}
          />
        )}
      </div>

      {/* Inline Text-Selection Branch Popover */}
      {selectionDraft && (
        <SelectionBranchPopover
          selection={selectionDraft}
          answerMode={answerMode}
          onSubmit={(nodeId, quoteText, question) => {
            const targetCanvasId = readerTarget?.canvasId;
            // Measure vertical highlight anchor offset on the card so the branch aligns next to the highlight
            let anchorOffsetY: number | undefined;
            const parentEl = document.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null;
            if (parentEl && selectionDraft) {
              const parentRect = parentEl.getBoundingClientRect();
              const zoom = viewport.zoom || 1;
              const rawY = (selectionDraft.anchorY - parentRect.top) / zoom;
              if (Number.isFinite(rawY) && rawY > 40 && rawY < parentEl.offsetHeight) {
                anchorOffsetY = Math.round(rawY);
              }
            }

            setReaderTarget(null);
            if (targetCanvasId && targetCanvasId !== activeCanvasId) {
              setActiveCanvasId(targetCanvasId);
              setActiveView('canvas');
              window.setTimeout(() => {
                createBranchNode(question, 'excerpt', nodeId, quoteText, undefined, undefined, 'side');
              }, 220);
              return;
            }
            setActiveView('canvas');
            createBranchNode(
              question,
              'excerpt',
              nodeId,
              quoteText,
              undefined,
              undefined,
              'side',
              anchorOffsetY,
            );
          }}
          onClose={() => setSelectionDraft(null)}
        />
      )}

      {/* Full-Answer Follow-up / Side Branch / Root Question Composer */}
      {composerState.open && (
        <FollowUpComposerModal
          parentNode={composerParent}
          placement={composerState.placement}
          onChangePlacement={(placement) =>
            setComposerState((prev) => ({ ...prev, placement }))
          }
          answerMode={answerMode}
          onSubmit={(question, pastedAnswer, modeOverride) =>
            createBranchNode(
              question,
              composerParent ? 'followup' : 'root',
              composerParent?.id ?? null,
              '',
              pastedAnswer,
              modeOverride,
              composerParent ? composerState.placement : 'below',
            )
          }
          onClose={() => setComposerState({ open: false, parentId: null, placement: 'below' })}
        />
      )}

      {/* Obsidian-style Link Chat Picker */}
      {linkModalState.open && (
        <LinkChatModal
          sourceLabel={
            linkModalState.nodeId
              ? (
                  (linkModalState.canvasId === activeCanvasId
                    ? nodes
                    : workspaceNodesByCanvas[linkModalState.canvasId ?? ''] ?? []
                  ).find((n) => n.id === linkModalState.nodeId)?.question ?? 'Thought'
                )
              : canvases.find((c) => c.id === linkModalState.canvasId)?.title ?? 'Current chat'
          }
          canvases={canvases}
          excludeCanvasId={linkModalState.canvasId}
          onSelectLink={handleApplyChatLink}
          onClose={() => setLinkModalState({ open: false, canvasId: null, nodeId: null })}
        />
      )}

      {/* Calm Reading & Review Studio */}
      {readerNode && readerTarget && (
        <NodeReaderModal
          node={readerNode}
          parentNode={readerParentNode}
          childNodes={readerChildNodes}
          lineage={getLineagePath(readerNode.id, readerCanvasNodes)}
          excerptBranches={readerExcerptBranches}
          accentPalette={readerAccentPalette}
          hoveredBranchId={hoveredBranchId}
          onClose={() => setReaderTarget(null)}
          onNavigateNode={(nodeId) => {
            setReaderTarget({ canvasId: readerTarget.canvasId, nodeId });
            if (readerTarget.canvasId === activeCanvasId) {
              setSelectedNodeId(nodeId);
            }
          }}
          onTextSelect={setSelectionDraft}
          onOpenFollowUp={(nodeId, placement = 'below') => {
            const targetCanvasId = readerTarget.canvasId;
            setReaderTarget(null);
            if (targetCanvasId !== activeCanvasId) {
              setActiveCanvasId(targetCanvasId);
              setActiveView('canvas');
              window.setTimeout(() => {
                setComposerState({ open: true, parentId: nodeId, placement });
              }, 220);
              return;
            }
            setActiveView('canvas');
            setComposerState({ open: true, parentId: nodeId, placement });
          }}
          onFocusBranch={(nodeId) => handleOpenCanvasAndNode(readerTarget.canvasId, nodeId)}
          onHoverBranch={setHoveredBranchId}
          onOpenWikilink={handleOpenWikilink}
          onSavePastedAnswer={(nodeId, answer) =>
            handleSavePastedAnswer(nodeId, answer, readerTarget.canvasId)
          }
          onCopyNodePrompt={(nodeId) => handleCopyNodePrompt(nodeId, readerTarget.canvasId)}
          onOpenLinkModal={(nodeId) =>
            setLinkModalState({ open: true, canvasId: readerTarget.canvasId, nodeId })
          }
        />
      )}

      {/* Auth error banner or subtle toast */}
      {(authError || toastMessage) && (
        <div className="fixed bottom-20 sm:bottom-5 left-3 right-3 sm:left-5 sm:right-auto z-50 sm:max-w-sm px-4 py-2.5 rounded-xl bg-[#16181D] dark:bg-[#F1F3F5] text-white dark:text-[#16181D] text-xs font-medium shadow-lg text-center sm:text-left">
          {authError || toastMessage}
        </div>
      )}
    </div>
  );
}

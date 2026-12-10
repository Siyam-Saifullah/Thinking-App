import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Link2,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { extractTags, extractWikilinks, findCanvasByTitle } from '../lib/links';
import type { ThinkingCanvas, ThoughtNode } from '../types';

type GraphScope = 'global' | 'local' | 'chats';

interface SimNode {
  id: string;
  kind: 'canvas' | 'root' | 'followup' | 'excerpt' | 'tag' | 'ghost';
  label: string;
  fullText: string;
  canvasId?: string;
  canvasTitle?: string;
  thoughtId?: string;
  baseRadius: number;
  radius: number;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  highlightAlpha: number;
}

interface SimEdge {
  id: string;
  source: string;
  target: string;
  kind: 'branch-followup' | 'branch-excerpt' | 'wikilink' | 'tag';
}

interface GraphSettings {
  showArrows: boolean;
  showTags: boolean;
  showOrphans: boolean;
  nodeScale: number;
  linkThickness: number;
  repelForce: number;
  linkDistance: number;
  centerForce: number;
}

const DEFAULT_SETTINGS: GraphSettings = {
  showArrows: true,
  showTags: true,
  showOrphans: true,
  nodeScale: 1,
  linkThickness: 1.2,
  repelForce: 420,
  linkDistance: 120,
  centerForce: 0.018,
};

interface GraphViewProps {
  canvases: ThinkingCanvas[];
  activeCanvasId: string | null;
  nodesByCanvas: Record<string, ThoughtNode[]>;
  isLoadingAll: boolean;
  darkMode: boolean;
  onOpenCanvasNode: (canvasId: string, nodeId?: string) => void;
  onReadNode: (canvasId: string, nodeId: string) => void;
  onCreateLinkedCanvas: (title: string) => void;
  onRequestLinkCanvas: (canvasId: string, nodeId?: string) => void;
}

export function GraphView({
  canvases,
  activeCanvasId,
  nodesByCanvas,
  isLoadingAll,
  darkMode,
  onOpenCanvasNode,
  onReadNode,
  onCreateLinkedCanvas,
  onRequestLinkCanvas,
}: GraphViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasElRef = useRef<HTMLCanvasElement>(null);

  const [scope, setScope] = useState<GraphScope>('global');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<GraphSettings>(DEFAULT_SETTINGS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);

  // Mutable simulation + camera refs for butter-smooth 60fps canvas rendering
  const nodesRef = useRef<SimNode[]>([]);
  const edgesRef = useRef<SimEdge[]>([]);
  const cameraRef = useRef({ x: 0, y: 0, zoom: 1, targetZoom: 1 });
  const hoveredIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const searchQueryRef = useRef('');
  const settingsRef = useRef<GraphSettings>(settings);
  const darkModeRef = useRef(darkMode);
  const energyRef = useRef(1);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    worldMidX: number;
    worldMidY: number;
  } | null>(null);

  const dragRef = useRef<{
    type: 'node' | 'pan';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    originCamX: number;
    originCamY: number;
    moved: boolean;
  } | null>(null);

  selectedIdRef.current = selectedId;
  searchQueryRef.current = searchQuery.trim().toLowerCase();
  settingsRef.current = settings;
  darkModeRef.current = darkMode;

  // Build graph topology cleanly from canvases, thoughts, [[wikilinks]], and #tags
  const { topologyNodes, topologyEdges } = useMemo(() => {
    const rawNodes: SimNode[] = [];
    const rawEdges: SimEdge[] = [];
    const nodeMap = new Map<string, SimNode>();
    const edgeSet = new Set<string>();

    const addNode = (
      n: Omit<SimNode, 'radius' | 'degree' | 'x' | 'y' | 'vx' | 'vy' | 'highlightAlpha'>,
    ): SimNode => {
      const existing = nodeMap.get(n.id);
      if (existing) return existing;
      const full: SimNode = {
        ...n,
        radius: n.baseRadius,
        degree: 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        highlightAlpha: 1,
      };
      nodeMap.set(n.id, full);
      rawNodes.push(full);
      return full;
    };

    const addEdge = (source: string, target: string, kind: SimEdge['kind']) => {
      if (source === target) return;
      const key = `${source}->${target}:${kind}`;
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      rawEdges.push({ id: key, source, target, kind });
    };

    const ensureTagNode = (tag: string): string => {
      const id = `tag:${tag}`;
      addNode({
        id,
        kind: 'tag',
        label: `#${tag}`,
        fullText: `Topic tag #${tag}`,
        baseRadius: 5.5,
      });
      return id;
    };

    const ensureWikilinkTarget = (targetTitle: string): string => {
      const matched = findCanvasByTitle(targetTitle, canvases);
      if (matched) {
        if (scope === 'chats') {
          addNode({
            id: `canvas:${matched.id}`,
            kind: 'canvas',
            label: matched.title,
            fullText: matched.description || matched.title,
            canvasId: matched.id,
            canvasTitle: matched.title,
            baseRadius: 9.5,
          });
          return `canvas:${matched.id}`;
        }
        const matchedNodes = nodesByCanvas[matched.id] ?? [];
        const root = matchedNodes.find((n) => !n.parentId) ?? matchedNodes[0];
        if (root) {
          addNode({
            id: `node:${root.id}`,
            kind: root.branchType,
            label: root.question,
            fullText: root.answer || root.question,
            canvasId: matched.id,
            canvasTitle: matched.title,
            thoughtId: root.id,
            baseRadius: 9,
          });
          return `node:${root.id}`;
        }
        addNode({
          id: `canvas:${matched.id}`,
          kind: 'canvas',
          label: matched.title,
          fullText: matched.description || 'Empty chat canvas',
          canvasId: matched.id,
          canvasTitle: matched.title,
          baseRadius: 8.5,
        });
        return `canvas:${matched.id}`;
      }
      const ghostId = `ghost:${targetTitle.trim().toLowerCase()}`;
      addNode({
        id: ghostId,
        kind: 'ghost',
        label: targetTitle.trim(),
        fullText: 'Uncreated linked chat — double-click or click Create to start it.',
        baseRadius: 6.5,
      });
      return ghostId;
    };

    const targetCanvases =
      scope === 'local' && activeCanvasId
        ? canvases.filter((c) => c.id === activeCanvasId)
        : canvases;

    if (scope === 'chats') {
      for (const canvas of targetCanvases) {
        const list = nodesByCanvas[canvas.id] ?? [];
        addNode({
          id: `canvas:${canvas.id}`,
          kind: 'canvas',
          label: canvas.title,
          fullText:
            canvas.description ||
            `${list.length} ${list.length === 1 ? 'thought' : 'thoughts'} in this chat`,
          canvasId: canvas.id,
          canvasTitle: canvas.title,
          baseRadius: Math.min(14, 8 + Math.sqrt(list.length) * 1.6),
        });
      }

      for (const canvas of targetCanvases) {
        const srcId = `canvas:${canvas.id}`;
        const list = nodesByCanvas[canvas.id] ?? [];
        const combined = [
          canvas.description,
          ...list.map((n) => `${n.question}\n${n.answer}`),
        ].join('\n');

        for (const link of extractWikilinks(combined)) {
          const dstId = ensureWikilinkTarget(link.target);
          addEdge(srcId, dstId, 'wikilink');
        }
        if (settings.showTags) {
          for (const tag of extractTags(combined)) {
            const tagId = ensureTagNode(tag);
            addEdge(srcId, tagId, 'tag');
          }
        }
      }
    } else {
      for (const canvas of targetCanvases) {
        const list = nodesByCanvas[canvas.id] ?? [];
        if (list.length === 0) {
          addNode({
            id: `canvas:${canvas.id}`,
            kind: 'canvas',
            label: canvas.title,
            fullText: canvas.description || 'Empty chat canvas',
            canvasId: canvas.id,
            canvasTitle: canvas.title,
            baseRadius: 8.5,
          });
          continue;
        }

        const localIds = new Set(list.map((n) => n.id));
        for (const thought of list) {
          addNode({
            id: `node:${thought.id}`,
            kind: thought.branchType,
            label:
              thought.branchType === 'excerpt' && thought.quoteText
                ? `"${thought.quoteText}"`
                : thought.question,
            fullText: thought.answer || thought.question,
            canvasId: canvas.id,
            canvasTitle: canvas.title,
            thoughtId: thought.id,
            baseRadius:
              thought.branchType === 'root' ? 9.5 : thought.branchType === 'excerpt' ? 6.5 : 7.5,
          });
        }

        for (const thought of list) {
          const srcId = `node:${thought.id}`;
          if (thought.parentId && localIds.has(thought.parentId)) {
            addEdge(
              `node:${thought.parentId}`,
              srcId,
              thought.branchType === 'excerpt' ? 'branch-excerpt' : 'branch-followup',
            );
          }

          const combined = `${thought.question}\n${thought.answer}`;
          for (const link of extractWikilinks(combined)) {
            const dstId = ensureWikilinkTarget(link.target);
            addEdge(srcId, dstId, 'wikilink');
          }
          if (settings.showTags) {
            for (const tag of extractTags(combined)) {
              const tagId = ensureTagNode(tag);
              addEdge(srcId, tagId, 'tag');
            }
          }
        }

        const anchor = list.find((n) => !n.parentId) ?? list[0];
        if (anchor && canvas.description) {
          for (const link of extractWikilinks(canvas.description)) {
            const dstId = ensureWikilinkTarget(link.target);
            addEdge(`node:${anchor.id}`, dstId, 'wikilink');
          }
          if (settings.showTags) {
            for (const tag of extractTags(canvas.description)) {
              const tagId = ensureTagNode(tag);
              addEdge(`node:${anchor.id}`, tagId, 'tag');
            }
          }
        }
      }
    }

    // Compute degrees
    for (const e of rawEdges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (a) a.degree++;
      if (b) b.degree++;
    }

    // Filter orphans if toggled off
    const finalNodes = settings.showOrphans
      ? rawNodes
      : rawNodes.filter((n) => n.degree > 0);
    const keptIds = new Set(finalNodes.map((n) => n.id));
    const finalEdges = rawEdges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target));

    for (const n of finalNodes) {
      n.radius = n.baseRadius + Math.min(7, Math.sqrt(n.degree) * 1.7);
    }

    return { topologyNodes: finalNodes, topologyEdges: finalEdges };
  }, [canvases, activeCanvasId, nodesByCanvas, scope, settings.showTags, settings.showOrphans]);

  // Sync topology into simulation refs while preserving existing positions
  useEffect(() => {
    const prevById = new Map(nodesRef.current.map((n) => [n.id, n]));
    const count = Math.max(1, topologyNodes.length);

    nodesRef.current = topologyNodes.map((n, i) => {
      const prev = prevById.get(n.id);
      if (prev) {
        return {
          ...n,
          x: prev.x,
          y: prev.y,
          vx: prev.vx * 0.3,
          vy: prev.vy * 0.3,
          highlightAlpha: prev.highlightAlpha,
        };
      }
      const goldenAngle = i * 2.399963229728653;
      const dist = 36 + Math.sqrt(i + 1) * 46;
      return {
        ...n,
        x: Math.cos(goldenAngle) * dist,
        y: Math.sin(goldenAngle) * dist,
        vx: 0,
        vy: 0,
        highlightAlpha: 1,
      };
    });
    edgesRef.current = topologyEdges;
    energyRef.current = 1;
  }, [topologyNodes, topologyEdges]);

  // Re-energize gently whenever physics sliders move
  useEffect(() => {
    energyRef.current = Math.max(energyRef.current, 0.75);
  }, [settings.repelForce, settings.linkDistance, settings.centerForce]);

  const fitGraph = useCallback(() => {
    const container = containerRef.current;
    const list = nodesRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (list.length === 0) {
      cameraRef.current = { x: rect.width / 2, y: rect.height / 2, zoom: 1, targetZoom: 1 };
      setZoomPercent(100);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of list) {
      minX = Math.min(minX, n.x - 70);
      minY = Math.min(minY, n.y - 50);
      maxX = Math.max(maxX, n.x + 70);
      maxY = Math.max(maxY, n.y + 50);
    }
    const w = Math.max(240, maxX - minX);
    const h = Math.max(200, maxY - minY);
    const zoom = Math.max(
      0.35,
      Math.min(1.35, Math.min((rect.width - 140) / w, (rect.height - 160) / h)),
    );
    cameraRef.current = {
      zoom,
      targetZoom: zoom,
      x: rect.width / 2 - ((minX + maxX) / 2) * zoom,
      y: rect.height / 2 - ((minY + maxY) / 2) * zoom,
    };
    setZoomPercent(Math.round(zoom * 100));
  }, []);

  // Center camera on mount and resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    cameraRef.current = { x: rect.width / 2, y: rect.height / 2, zoom: 1, targetZoom: 1 };
  }, []);

  // Main 60fps High-DPI Canvas Render & Physics Loop
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasElRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const getPalette = (isDark: boolean) => ({
      bgCenter: isDark ? '#141720' : '#F8F8F5',
      bgEdge: isDark ? '#0B0D12' : '#ECECE6',
      gridDot: isDark ? 'rgba(255,255,255,0.045)' : 'rgba(20,23,28,0.065)',
      nodeRoot: isDark ? '#2DD4BF' : '#0F766E',
      nodeFollowup: isDark ? '#38BDF8' : '#0284C7',
      nodeExcerpt: isDark ? '#FBBF24' : '#D97706',
      nodeTag: isDark ? '#A78BFA' : '#7C3AED',
      nodeGhost: isDark ? '#94A3B8' : '#64748B',
      edgeBranch: isDark ? 'rgba(148,163,184,0.34)' : 'rgba(71,85,105,0.28)',
      edgeExcerpt: isDark ? 'rgba(251,191,36,0.52)' : 'rgba(217,119,6,0.45)',
      edgeWikilink: isDark ? 'rgba(192,132,252,0.78)' : 'rgba(124,58,237,0.68)',
      edgeTag: isDark ? 'rgba(129,140,248,0.32)' : 'rgba(99,102,241,0.28)',
      labelText: isDark ? '#E6EAF2' : '#1E222B',
      labelMuted: isDark ? 'rgba(226,232,240,0.68)' : 'rgba(30,34,43,0.68)',
      labelHalo: isDark ? 'rgba(11,13,18,0.82)' : 'rgba(248,248,245,0.88)',
    });

    const nodeColorFor = (kind: SimNode['kind'], p: ReturnType<typeof getPalette>) => {
      if (kind === 'canvas' || kind === 'root') return p.nodeRoot;
      if (kind === 'followup') return p.nodeFollowup;
      if (kind === 'excerpt') return p.nodeExcerpt;
      if (kind === 'tag') return p.nodeTag;
      return p.nodeGhost;
    };

    const drawFrame = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const cam = cameraRef.current;
      const cfg = settingsRef.current;
      const p = getPalette(darkModeRef.current);

      // 1. Physics step (continuous when dragging or energized)
      const isDraggingNode = dragRef.current?.type === 'node';
      if (energyRef.current > 0.008 || isDraggingNode) {
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const repel = cfg.repelForce * 11;
        const springDist = cfg.linkDistance;
        const centerK = cfg.centerForce;

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          a.vx += -a.x * centerK;
          a.vy += -a.y * centerK;

          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 4) {
              dx = (Math.random() - 0.5) * 4;
              dy = (Math.random() - 0.5) * 4;
              d2 = dx * dx + dy * dy;
            }
            const dist = Math.sqrt(d2);
            const force = Math.min(26, repel / (d2 + 120));
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }

        for (const e of edges) {
          const a = byId.get(e.source);
          const b = byId.get(e.target);
          if (!a || !b) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          const ideal =
            e.kind === 'wikilink'
              ? springDist * 1.25
              : e.kind === 'tag'
                ? springDist * 1.15
                : springDist;
          const delta = (dist - ideal) * 0.055;
          const fx = (dx / dist) * delta;
          const fy = (dy / dist) * delta;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }

        let motion = 0;
        for (const n of nodes) {
          if (dragRef.current?.type === 'node' && dragRef.current.nodeId === n.id) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          n.vx *= 0.84;
          n.vy *= 0.84;
          n.x += n.vx;
          n.y += n.vy;
          motion += Math.abs(n.vx) + Math.abs(n.vy);
        }

        if (!isDraggingNode) {
          energyRef.current = motion < 0.25 ? energyRef.current * 0.9 : Math.max(0.15, energyRef.current * 0.985);
        }
      }

      // 2. Compute active focus neighborhood (Obsidian smooth alpha fade)
      const focusId = hoveredIdRef.current ?? selectedIdRef.current;
      const query = searchQueryRef.current;
      const neighbors = new Set<string>();
      if (focusId) {
        neighbors.add(focusId);
        for (const e of edges) {
          if (e.source === focusId) neighbors.add(e.target);
          if (e.target === focusId) neighbors.add(e.source);
        }
      }

      const byId = new Map<string, SimNode>();
      for (const n of nodes) {
        byId.set(n.id, n);
        const matchesQuery =
          !query ||
          n.label.toLowerCase().includes(query) ||
          n.fullText.toLowerCase().includes(query);
        const targetAlpha = !matchesQuery
          ? 0.1
          : !focusId || neighbors.has(n.id)
            ? 1
            : 0.16;
        n.highlightAlpha += (targetAlpha - n.highlightAlpha) * 0.18;
      }

      // 3. Draw background radial depth
      ctx.save();
      ctx.scale(dpr, dpr);
      const grad = ctx.createRadialGradient(
        rect.width * 0.5,
        rect.height * 0.45,
        40,
        rect.width * 0.5,
        rect.height * 0.5,
        Math.max(rect.width, rect.height) * 0.78,
      );
      grad.addColorStop(0, p.bgCenter);
      grad.addColorStop(1, p.bgEdge);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, rect.width, rect.height);

      // Subtle drifting star/dot grid aligned to camera
      const spacing = 36 * cam.zoom;
      if (spacing >= 12) {
        ctx.fillStyle = p.gridDot;
        const offsetX = ((cam.x % spacing) + spacing) % spacing;
        const offsetY = ((cam.y % spacing) + spacing) % spacing;
        for (let gx = offsetX; gx < rect.width; gx += spacing) {
          for (let gy = offsetY; gy < rect.height; gy += spacing) {
            ctx.fillRect(gx, gy, 1.2, 1.2);
          }
        }
      }

      // Apply camera transform
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      // 4. Draw edges
      for (const e of edges) {
        const a = byId.get(e.source);
        const b = byId.get(e.target);
        if (!a || !b) continue;

        const isActiveEdge =
          Boolean(focusId) && (e.source === focusId || e.target === focusId);
        const edgeAlpha = Math.min(a.highlightAlpha, b.highlightAlpha);

        ctx.save();
        ctx.globalAlpha = isActiveEdge ? 0.96 : edgeAlpha * 0.78;
        ctx.lineWidth = (isActiveEdge ? cfg.linkThickness * 1.6 : cfg.linkThickness) / Math.max(0.65, Math.sqrt(cam.zoom));
        ctx.strokeStyle =
          e.kind === 'wikilink'
            ? p.edgeWikilink
            : e.kind === 'branch-excerpt'
              ? p.edgeExcerpt
              : e.kind === 'tag'
                ? p.edgeTag
                : p.edgeBranch;

        if (e.kind === 'wikilink') {
          ctx.setLineDash([5, 4]);
        }

        if (isActiveEdge && darkModeRef.current) {
          ctx.shadowColor = e.kind === 'wikilink' ? '#C084FC' : e.kind === 'branch-excerpt' ? '#FBBF24' : '#2DD4BF';
          ctx.shadowBlur = 10;
        }

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Directional arrowhead near target node
        if (cfg.showArrows && e.kind !== 'tag') {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const targetR = b.radius * cfg.nodeScale + 4;
          if (dist > targetR + 10) {
            const angle = Math.atan2(dy, dx);
            const tipX = b.x - Math.cos(angle) * targetR;
            const tipY = b.y - Math.sin(angle) * targetR;
            const arrowSize = isActiveEdge ? 6.5 : 5;
            ctx.setLineDash([]);
            ctx.fillStyle = ctx.strokeStyle;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(
              tipX - arrowSize * Math.cos(angle - Math.PI / 6),
              tipY - arrowSize * Math.sin(angle - Math.PI / 6),
            );
            ctx.lineTo(
              tipX - arrowSize * Math.cos(angle + Math.PI / 6),
              tipY - arrowSize * Math.sin(angle + Math.PI / 6),
            );
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 5. Draw nodes with Obsidian luminous glow
      for (const n of nodes) {
        const r = n.radius * cfg.nodeScale;
        const color = nodeColorFor(n.kind, p);
        const isHovered = hoveredIdRef.current === n.id;
        const isSelected = selectedIdRef.current === n.id;
        const isDirectFocus = isHovered || isSelected;

        ctx.save();
        ctx.globalAlpha = n.highlightAlpha;

        // Soft outer luminous halo on focused or high-degree nodes
        if (isDirectFocus || (darkModeRef.current && n.degree >= 2 && n.highlightAlpha > 0.7)) {
          const haloR = isDirectFocus ? r * 3.1 : r * 2.1;
          const halo = ctx.createRadialGradient(n.x, n.y, r * 0.4, n.x, n.y, haloR);
          halo.addColorStop(0, color);
          halo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.save();
          ctx.globalAlpha = isDirectFocus ? 0.34 : 0.14;
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(n.x, n.y, haloR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Selection ring
        if (isSelected || isHovered) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 4, 0, Math.PI * 2);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // Node circle
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        if (n.kind === 'ghost') {
          ctx.fillStyle = darkModeRef.current ? '#161A24' : '#FFFFFF';
          ctx.fill();
          ctx.setLineDash([3, 2]);
          ctx.strokeStyle = p.nodeTag;
          ctx.lineWidth = 1.8;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
          // Crisp inner highlight rim
          ctx.strokeStyle = darkModeRef.current ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. Draw zoom-adaptive labels (Obsidian crisp fade-in)
      const baseLabelAlpha = Math.max(0, Math.min(1, (cam.zoom - 0.52) / 0.38));
      const fontSize = Math.max(9.5, Math.min(13, 11.5 / Math.pow(cam.zoom, 0.25)));
      ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (const n of nodes) {
        const isDirectFocus = hoveredIdRef.current === n.id || selectedIdRef.current === n.id;
        const isNeighbor = Boolean(focusId) && neighbors.has(n.id);
        const labelAlpha = isDirectFocus
          ? 1
          : isNeighbor
            ? 0.92
            : n.kind === 'root' || n.kind === 'canvas'
              ? Math.max(0.45, baseLabelAlpha) * n.highlightAlpha
              : baseLabelAlpha * n.highlightAlpha * 0.85;

        if (labelAlpha < 0.08) continue;

        const r = n.radius * cfg.nodeScale;
        const maxChars = isDirectFocus ? 46 : 28;
        const text = n.label.length > maxChars ? `${n.label.slice(0, maxChars - 1)}…` : n.label;
        const ty = n.y + r + 6;

        ctx.save();
        ctx.globalAlpha = labelAlpha;

        // Soft pill-less halo behind label for instant contrast over edges
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = p.labelHalo;
        ctx.lineJoin = 'round';
        ctx.strokeText(text, n.x, ty);

        ctx.fillStyle = isDirectFocus ? p.labelText : p.labelMuted;
        ctx.fillText(text, n.x, ty);
        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Hit-test world coordinates (generous radius for finger touches)
  const findNodeAtClientPoint = useCallback(
    (clientX: number, clientY: number, isTouch = false): SimNode | null => {
      const container = containerRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      const cam = cameraRef.current;
      const wx = (clientX - rect.left - cam.x) / cam.zoom;
      const wy = (clientY - rect.top - cam.y) / cam.zoom;
      const scale = settingsRef.current.nodeScale;

      for (let i = nodesRef.current.length - 1; i >= 0; i--) {
        const n = nodesRef.current[i];
        const minHit = isTouch ? 24 / Math.max(0.6, cam.zoom) : 12;
        const pad = isTouch ? 12 : 5;
        const hitR = Math.max(minHit, n.radius * scale + pad);
        const dx = wx - n.x;
        const dy = wy - n.y;
        if (dx * dx + dy * dy <= hitR * hitR) {
          return n;
        }
      }
      return null;
    },
    [],
  );

  // Wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.09 : 0.91;
      const cam = cameraRef.current;
      const nextZoom = Math.max(0.3, Math.min(2.6, cam.zoom * factor));
      const ratio = nextZoom / cam.zoom;
      cam.x = px - (px - cam.x) * ratio;
      cam.y = py - (py - cam.y) * ratio;
      cam.zoom = nextZoom;
      setZoomPercent(Math.round(nextZoom * 100));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (activePointersRef.current.size === 2) {
      dragRef.current = null;
      const pts = Array.from(activePointersRef.current.values());
      const rect = containerRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;
      const midX = (pts[0].x + pts[1].x) / 2 - left;
      const midY = (pts[0].y + pts[1].y) / 2 - top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const cam = cameraRef.current;
      pinchRef.current = {
        startDist: Math.max(12, dist),
        startZoom: cam.zoom,
        worldMidX: (midX - cam.x) / cam.zoom,
        worldMidY: (midY - cam.y) / cam.zoom,
      };
      return;
    }

    const isTouch = e.pointerType === 'touch';
    const hit = findNodeAtClientPoint(e.clientX, e.clientY, isTouch);
    if (hit) {
      setSelectedId(hit.id);
      setSettingsOpen(false);
      dragRef.current = {
        type: 'node',
        nodeId: hit.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originCamX: cameraRef.current.x,
        originCamY: cameraRef.current.y,
        moved: false,
      };
      energyRef.current = 0.9;
    } else {
      setSelectedId(null);
      dragRef.current = {
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        originCamX: cameraRef.current.x,
        originCamY: cameraRef.current.y,
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const pinch = pinchRef.current;
      const nextZoom = Math.max(0.3, Math.min(2.6, pinch.startZoom * (dist / pinch.startDist)));
      const cam = cameraRef.current;
      cam.zoom = nextZoom;
      cam.x = midX - pinch.worldMidX * nextZoom;
      cam.y = midY - pinch.worldMidY * nextZoom;
      setZoomPercent(Math.round(nextZoom * 100));
      return;
    }

    if (dragRef.current) {
      const d = dragRef.current;
      if (Math.abs(e.clientX - d.startClientX) > 2 || Math.abs(e.clientY - d.startClientY) > 2) {
        d.moved = true;
      }
      if (d.type === 'node' && d.nodeId) {
        const target = nodesRef.current.find((n) => n.id === d.nodeId);
        if (target) {
          const cam = cameraRef.current;
          target.x = (e.clientX - rect.left - cam.x) / cam.zoom;
          target.y = (e.clientY - rect.top - cam.y) / cam.zoom;
          energyRef.current = 0.85;
        }
      } else if (d.type === 'pan') {
        cameraRef.current.x = d.originCamX + (e.clientX - d.startClientX);
        cameraRef.current.y = d.originCamY + (e.clientY - d.startClientY);
      }
      return;
    }

    if (e.pointerType !== 'touch') {
      const hit = findNodeAtClientPoint(e.clientX, e.clientY, false);
      hoveredIdRef.current = hit?.id ?? null;
      if (canvasElRef.current) {
        canvasElRef.current.style.cursor = hit ? 'pointer' : 'grab';
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    if (pinchRef.current && activePointersRef.current.size < 2) {
      pinchRef.current = null;
      if (activePointersRef.current.size === 1) {
        const remaining = Array.from(activePointersRef.current.values())[0];
        dragRef.current = {
          type: 'pan',
          startClientX: remaining.x,
          startClientY: remaining.y,
          originCamX: cameraRef.current.x,
          originCamY: cameraRef.current.y,
          moved: true,
        };
      }
    }
    if (activePointersRef.current.size === 0) {
      dragRef.current = null;
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const hit = findNodeAtClientPoint(e.clientX, e.clientY, false);
    if (!hit) return;
    if (hit.kind === 'ghost') {
      onCreateLinkedCanvas(hit.label);
    } else if (hit.canvasId) {
      onOpenCanvasNode(hit.canvasId, hit.thoughtId);
    }
  };

  const zoomStep = (factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const cam = cameraRef.current;
    const nextZoom = Math.max(0.3, Math.min(2.6, cam.zoom * factor));
    const ratio = nextZoom / cam.zoom;
    cam.x = cx - (cx - cam.x) * ratio;
    cam.y = cy - (cy - cam.y) * ratio;
    cam.zoom = nextZoom;
    setZoomPercent(Math.round(nextZoom * 100));
  };

  // Selected node details for Inspector Card
  const selectedNode = useMemo(
    () => topologyNodes.find((n) => n.id === selectedId) ?? null,
    [topologyNodes, selectedId],
  );

  const selectedLinks = useMemo(() => {
    if (!selectedNode) return { outgoing: [] as SimNode[], incoming: [] as SimNode[] };
    const map = new Map(topologyNodes.map((n) => [n.id, n]));
    const outgoing: SimNode[] = [];
    const incoming: SimNode[] = [];
    for (const e of topologyEdges) {
      if (e.source === selectedNode.id) {
        const t = map.get(e.target);
        if (t) outgoing.push(t);
      } else if (e.target === selectedNode.id) {
        const s = map.get(e.source);
        if (s) incoming.push(s);
      }
    }
    return { outgoing, incoming };
  }, [selectedNode, topologyNodes, topologyEdges]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className="relative flex-1 h-full overflow-hidden select-none touch-none"
    >
      <canvas ref={canvasElRef} className="block w-full h-full touch-none" />

      {/* Responsive Top HUD Bar (Zero Overlap on Mobile) */}
      <div className="absolute top-3 inset-x-3 sm:top-4 sm:inset-x-4 z-20 flex flex-col gap-2 pointer-events-none">
        <div className="flex items-center justify-between gap-2">
          {/* Left: Scope Switcher + Desktop Search */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-2 pointer-events-auto min-w-0"
          >
            <div className="flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl bg-white/90 dark:bg-[#141720]/90 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] shadow-sm">
              {(
                [
                  ['global', 'Global', 'Global'],
                  ['local', 'Chat', 'Current chat'],
                  ['chats', 'Map', 'Chat map'],
                ] as const
              ).map(([id, shortLabel, fullLabel]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScope(id)}
                  className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    scope === id
                      ? 'bg-[#0F766E] text-white'
                      : 'text-[#5A606D] dark:text-[#9CA5B4] hover:text-[#16181D] dark:hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:inline">{fullLabel}</span>
                </button>
              ))}
            </div>

            <div className="relative hidden sm:block">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#868C99]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter nodes..."
                className="w-44 md:w-52 pl-8 pr-3 py-2 text-xs rounded-xl bg-white/90 dark:bg-[#141720]/90 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 shadow-sm"
              />
            </div>
          </div>

          {/* Right: Stats + Mobile Search Button + Forces Button */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto shrink-0"
          >
            <span className="hidden lg:inline text-xs font-mono tabular-nums text-[#646A78] dark:text-[#8891A4] px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-[#141720]/80 backdrop-blur-md border border-[#E2E2DA]/80 dark:border-[#262B38]/80">
              {topologyNodes.length} nodes · {topologyEdges.length} links
            </span>

            <button
              type="button"
              onClick={() => setMobileSearchOpen((prev) => !prev)}
              aria-label="Filter graph nodes"
              className={`sm:hidden p-2 rounded-xl border backdrop-blur-md transition-colors cursor-pointer shadow-sm ${
                mobileSearchOpen || searchQuery
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white/90 dark:bg-[#141720]/90 border-[#E2E2DA] dark:border-[#262B38] text-[#4B5260] dark:text-[#CBD2DF]'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen((prev) => !prev);
                setSelectedId(null);
              }}
              title="Graph display & force settings"
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-xl border backdrop-blur-md transition-colors cursor-pointer shadow-sm whitespace-nowrap ${
                settingsOpen
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white/90 dark:bg-[#141720]/90 border-[#E2E2DA] dark:border-[#262B38] text-[#4B5260] dark:text-[#CBD2DF] hover:text-[#16181D] dark:hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Forces</span>
            </button>
          </div>
        </div>

        {/* Expandable Mobile Search Row */}
        {mobileSearchOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="sm:hidden relative pointer-events-auto"
          >
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#868C99]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
              placeholder="Filter nodes..."
              className="w-full pl-8 pr-8 py-2 text-sm rounded-xl bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] text-[#16181D] dark:text-[#F1F3F5] placeholder:text-[#868C99] focus:outline-none focus:border-[#0F766E] dark:focus:border-teal-400 shadow-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#868C99] hover:text-[#16181D] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Obsidian-style Graph Settings Drawer */}
      {settingsOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-16 right-3 left-3 sm:left-auto sm:right-4 sm:w-64 z-30 max-h-[65dvh] overflow-y-auto subtle-scroll rounded-2xl bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] shadow-2xl p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-xs font-semibold text-[#16181D] dark:text-white">
              Graph controls
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSettings(DEFAULT_SETTINGS)}
                title="Reset defaults"
                className="inline-flex items-center gap-1 text-[11px] text-[#646A78] hover:text-[#16181D] dark:hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close controls"
                className="p-1 rounded-md text-[#646A78] hover:text-[#16181D] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Display toggles */}
          <div className="space-y-2.5 text-xs text-[#4B5260] dark:text-[#C0C8D6]">
            <label className="flex items-center justify-between cursor-pointer py-0.5">
              <span>Directional arrows</span>
              <input
                type="checkbox"
                checked={settings.showArrows}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, showArrows: e.target.checked }))
                }
                className="accent-[#0F766E] w-4 h-4 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer py-0.5">
              <span>Show #tags</span>
              <input
                type="checkbox"
                checked={settings.showTags}
                onChange={(e) => setSettings((s) => ({ ...s, showTags: e.target.checked }))}
                className="accent-[#0F766E] w-4 h-4 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer py-0.5">
              <span>Show unlinked nodes</span>
              <input
                type="checkbox"
                checked={settings.showOrphans}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, showOrphans: e.target.checked }))
                }
                className="accent-[#0F766E] w-4 h-4 cursor-pointer"
              />
            </label>
          </div>

          {/* Live Physics Sliders */}
          <div className="pt-3 border-t border-[#EFEFE9] dark:border-[#242936] space-y-3 text-xs text-[#5A606D] dark:text-[#98A1B2]">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Repel force</span>
                <span className="font-mono tabular-nums">{settings.repelForce}</span>
              </div>
              <input
                type="range"
                min={150}
                max={900}
                step={20}
                value={settings.repelForce}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, repelForce: Number(e.target.value) }))
                }
                className="w-full accent-[#0F766E] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Link distance</span>
                <span className="font-mono tabular-nums">{settings.linkDistance}</span>
              </div>
              <input
                type="range"
                min={60}
                max={240}
                step={10}
                value={settings.linkDistance}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, linkDistance: Number(e.target.value) }))
                }
                className="w-full accent-[#0F766E] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Node size</span>
                <span className="font-mono tabular-nums">{settings.nodeScale.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={settings.nodeScale}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, nodeScale: Number(e.target.value) }))
                }
                className="w-full accent-[#0F766E] cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* Selected Node Inspector: Bottom Sheet on Mobile, Floating Right Card on Desktop */}
      {selectedNode && !settingsOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 inset-x-3 sm:bottom-auto sm:left-auto sm:top-16 sm:right-4 sm:w-80 z-30 rounded-2xl bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] shadow-2xl p-4 space-y-3 max-h-[55dvh] sm:max-h-[70vh] overflow-y-auto subtle-scroll"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-medium text-[#646A78] dark:text-[#8E97A7]">
                {selectedNode.kind === 'canvas'
                  ? 'Chat canvas'
                  : selectedNode.kind === 'ghost'
                    ? 'Uncreated wikilink'
                    : selectedNode.kind === 'tag'
                      ? 'Topic tag'
                      : `${selectedNode.kind[0].toUpperCase()}${selectedNode.kind.slice(1)} thought`}
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">
                  {selectedNode.degree} {selectedNode.degree === 1 ? 'link' : 'links'}
                </span>
              </p>
              <h3 className="font-display text-sm font-semibold text-[#14171C] dark:text-white leading-snug break-words">
                {selectedNode.label}
              </h3>
              {selectedNode.canvasTitle && selectedNode.kind !== 'canvas' && (
                <p className="text-[11px] text-[#7A808D] dark:text-[#7E8799] truncate">
                  in {selectedNode.canvasTitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Close inspector"
              className="p-1.5 rounded-md text-[#646A78] hover:text-[#16181D] dark:hover:text-white hover:bg-[#F3F3EE] dark:hover:bg-[#242934] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>

          {selectedNode.fullText && (
            <p className="text-xs text-[#5A606D] dark:text-[#A4AEBE] leading-relaxed line-clamp-3 sm:line-clamp-4">
              {selectedNode.fullText}
            </p>
          )}

          {(selectedLinks.outgoing.length > 0 || selectedLinks.incoming.length > 0) && (
            <div className="pt-2.5 border-t border-[#EFEFE9] dark:border-[#242936] space-y-2 max-h-28 sm:max-h-36 overflow-y-auto subtle-scroll">
              {selectedLinks.outgoing.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#7A808D] dark:text-[#868F9E]">
                    Links to ({selectedLinks.outgoing.length})
                  </p>
                  {selectedLinks.outgoing.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setSelectedId(n.id)}
                      className="block w-full text-left py-0.5 text-xs text-[#0F766E] dark:text-teal-400 hover:underline truncate cursor-pointer"
                    >
                      → {n.label}
                    </button>
                  ))}
                </div>
              )}
              {selectedLinks.incoming.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#7A808D] dark:text-[#868F9E]">
                    Backlinks ({selectedLinks.incoming.length})
                  </p>
                  {selectedLinks.incoming.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setSelectedId(n.id)}
                      className="block w-full text-left py-0.5 text-xs text-violet-700 dark:text-violet-400 hover:underline truncate cursor-pointer"
                    >
                      ← {n.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {selectedNode.kind === 'ghost' ? (
              <button
                type="button"
                onClick={() => onCreateLinkedCanvas(selectedNode.label)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer"
              >
                Create linked chat
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            ) : selectedNode.canvasId ? (
              <>
                {selectedNode.thoughtId && (
                  <button
                    type="button"
                    onClick={() => onReadNode(selectedNode.canvasId!, selectedNode.thoughtId!)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onOpenCanvasNode(selectedNode.canvasId!, selectedNode.thoughtId)
                  }
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    selectedNode.thoughtId
                      ? 'text-[#3A404D] dark:text-[#D5DBE6] bg-[#F3F3EE] dark:bg-[#222734] hover:bg-[#E7E7DF] dark:hover:bg-[#2C3242]'
                      : 'font-semibold text-white bg-[#0F766E] hover:bg-[#115E59]'
                  }`}
                >
                  Open canvas
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRequestLinkCanvas(selectedNode.canvasId!, selectedNode.thoughtId)
                  }
                  title="Link to another chat"
                  className="p-2.5 sm:p-2 text-[#4B5260] dark:text-[#C0C8D6] bg-[#F3F3EE] dark:bg-[#222734] hover:bg-[#E7E7DF] dark:hover:bg-[#2C3242] rounded-lg transition-colors cursor-pointer"
                >
                  <Link2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Loading Indicator */}
      {isLoadingAll && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg bg-white/90 dark:bg-[#141720]/90 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] text-xs text-[#5A606D] dark:text-[#9CA5B4] shadow-sm whitespace-nowrap">
          Indexing chats and links...
        </div>
      )}

      {/* Bottom-Left Quiet Legend */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-5 left-5 z-20 hidden md:flex items-center gap-4 px-3.5 py-2 rounded-xl bg-white/85 dark:bg-[#141720]/85 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] text-[11px] text-[#5A606D] dark:text-[#98A1B2]"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-teal-500" />
          Root / Chat
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
          Follow-up
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
          Excerpt
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-violet-400" />
          [[Wikilink]]
        </span>
        {settings.showTags && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
            #tag
          </span>
        )}
      </div>

      {/* Bottom-Right Zoom & Fit Controls (auto-hides on mobile when inspector sheet is open) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute bottom-4 right-3 sm:bottom-5 sm:right-5 z-20 items-center gap-0.5 sm:gap-1 p-1 rounded-xl bg-white/90 dark:bg-[#141720]/90 backdrop-blur-md border border-[#E2E2DA] dark:border-[#262B38] shadow-sm ${
          selectedNode && !settingsOpen ? 'hidden sm:flex' : 'flex'
        }`}
      >
        <button
          type="button"
          onClick={() => zoomStep(0.84)}
          aria-label="Zoom out"
          className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#222734] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="hidden sm:inline px-1.5 text-xs font-mono tabular-nums text-[#4B5260] dark:text-[#B4BCCB] min-w-[44px] text-center">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={() => zoomStep(1.18)}
          aria-label="Zoom in"
          className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#222734] transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-[#E5E5DF] dark:bg-[#262B38] mx-0.5" />
        <button
          type="button"
          onClick={fitGraph}
          title="Fit graph"
          aria-label="Fit graph"
          className="p-2 rounded-lg text-[#4B5260] dark:text-[#B4BCCB] hover:bg-[#F3F3EE] dark:hover:bg-[#222734] transition-colors cursor-pointer"
        >
          <Maximize className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

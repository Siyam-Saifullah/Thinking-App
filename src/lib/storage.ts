import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampCoord,
  createNodeId,
  sanitizeText,
  SCHEMA_LIMITS,
  type BranchType,
  type ThinkingCanvas,
  type ThoughtNode,
} from '../types';

const LOCAL_CANVASES_KEY = 'canopy_local_canvases_v1';
const LOCAL_NODES_PREFIX = 'canopy_local_nodes_v1_';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return Date.now();
}

// --- Local Storage Helpers (used before signing in with Google) ---

export function loadLocalCanvases(): ThinkingCanvas[] {
  try {
    const raw = localStorage.getItem(LOCAL_CANVASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ThinkingCanvas[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCanvases(canvases: ThinkingCanvas[]): void {
  try {
    localStorage.setItem(LOCAL_CANVASES_KEY, JSON.stringify(canvases));
  } catch {
    // Ignore storage quota errors in local mode
  }
}

export function loadLocalNodes(canvasId: string): ThoughtNode[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_NODES_PREFIX}${canvasId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ThoughtNode[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalNodes(canvasId: string, nodes: ThoughtNode[]): void {
  try {
    localStorage.setItem(`${LOCAL_NODES_PREFIX}${canvasId}`, JSON.stringify(nodes));
  } catch {
    // Ignore storage quota errors in local mode
  }
}

export function deleteLocalCanvasData(canvasId: string): void {
  const existing = loadLocalCanvases().filter((c) => c.id !== canvasId);
  saveLocalCanvases(existing);
  try {
    localStorage.removeItem(`${LOCAL_NODES_PREFIX}${canvasId}`);
  } catch {
    // Ignore
  }
}

// --- Firestore Operations (when signed in with Google) ---

export function subscribeUserCanvases(
  uid: string,
  onUpdate: (canvases: ThinkingCanvas[]) => void,
): Unsubscribe {
  const path = 'canvases';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ThinkingCanvas[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? uid),
          title: String(d.title ?? 'Untitled canvas'),
          description: String(d.description ?? ''),
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onUpdate(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeCanvasNodes(
  uid: string,
  canvasId: string,
  onUpdate: (nodes: ThoughtNode[]) => void,
): Unsubscribe {
  const path = `canvases/${canvasId}/nodes`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ThoughtNode[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const branchType: BranchType =
          d.branchType === 'followup' || d.branchType === 'excerpt' ? d.branchType : 'root';
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? uid),
          canvasId: String(d.canvasId ?? canvasId),
          parentId: String(d.parentId ?? ''),
          branchType,
          quoteText: String(d.quoteText ?? ''),
          question: String(d.question ?? ''),
          answer: String(d.answer ?? ''),
          x: typeof d.x === 'number' ? d.x : 0,
          y: typeof d.y === 'number' ? d.y : 0,
          collapsed: Boolean(d.collapsed),
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        };
      });
      items.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onUpdate(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function fetchCloudCanvasNodes(
  uid: string,
  canvasId: string,
): Promise<ThoughtNode[]> {
  const path = `canvases/${canvasId}/nodes`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(200)),
    );
    const items: ThoughtNode[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const branchType: BranchType =
        d.branchType === 'followup' || d.branchType === 'excerpt' ? d.branchType : 'root';
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId ?? uid),
        canvasId: String(d.canvasId ?? canvasId),
        parentId: String(d.parentId ?? ''),
        branchType,
        quoteText: String(d.quoteText ?? ''),
        question: String(d.question ?? ''),
        answer: String(d.answer ?? ''),
        x: typeof d.x === 'number' ? d.x : 0,
        y: typeof d.y === 'number' ? d.y : 0,
        collapsed: Boolean(d.collapsed),
        createdAtMs: toMillis(d.createdAt),
        updatedAtMs: toMillis(d.updatedAt),
      };
    });
    items.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCloudCanvas(
  uid: string,
  title: string,
  description = '',
  explicitId?: string,
): Promise<ThinkingCanvas> {
  const id = explicitId || createNodeId('canvas');
  const path = `canvases/${id}`;
  const cleanTitle = sanitizeText(title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled canvas';
  const cleanDesc = sanitizeText(description, SCHEMA_LIMITS.DESCRIPTION_MAX);

  try {
    await setDoc(doc(db, 'canvases', id), {
      ownerId: uid,
      title: cleanTitle,
      description: cleanDesc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const now = Date.now();
  return {
    id,
    ownerId: uid,
    title: cleanTitle,
    description: cleanDesc,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function renameCloudCanvas(
  canvasId: string,
  title: string,
  description?: string,
): Promise<void> {
  const path = `canvases/${canvasId}`;
  const cleanTitle = sanitizeText(title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled canvas';
  const payload: Record<string, unknown> = {
    title: cleanTitle,
    updatedAt: serverTimestamp(),
  };
  if (description !== undefined) {
    payload.description = sanitizeText(description, SCHEMA_LIMITS.DESCRIPTION_MAX);
  }

  try {
    await updateDoc(doc(db, 'canvases', canvasId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudCanvas(uid: string, canvasId: string): Promise<void> {
  const nodesPath = `canvases/${canvasId}/nodes`;
  const canvasPath = `canvases/${canvasId}`;
  try {
    const snap = await getDocs(query(collection(db, nodesPath), where('ownerId', '==', uid), limit(200)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'canvases', canvasId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, canvasPath);
  }
}

export async function createCloudNode(node: ThoughtNode): Promise<void> {
  const path = `canvases/${node.canvasId}/nodes/${node.id}`;
  const cleanQuote =
    node.branchType === 'excerpt' ? sanitizeText(node.quoteText, SCHEMA_LIMITS.QUOTE_MAX) : '';
  const cleanParent = node.branchType === 'root' ? '' : node.parentId;
  const cleanQuestion = sanitizeText(node.question, SCHEMA_LIMITS.QUESTION_MAX) || 'Question';
  const cleanAnswer = node.answer.slice(0, SCHEMA_LIMITS.ANSWER_MAX);

  try {
    await setDoc(doc(db, 'canvases', node.canvasId, 'nodes', node.id), {
      ownerId: node.ownerId,
      canvasId: node.canvasId,
      parentId: cleanParent,
      branchType: node.branchType,
      quoteText: cleanQuote,
      question: cleanQuestion,
      answer: cleanAnswer,
      x: clampCoord(node.x),
      y: clampCoord(node.y),
      collapsed: Boolean(node.collapsed),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudNodePosition(
  canvasId: string,
  nodeId: string,
  x: number,
  y: number,
): Promise<void> {
  const path = `canvases/${canvasId}/nodes/${nodeId}`;
  try {
    await updateDoc(doc(db, 'canvases', canvasId, 'nodes', nodeId), {
      x: clampCoord(x),
      y: clampCoord(y),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchUpdateCloudNodePositions(
  canvasId: string,
  updates: Array<{ id: string; x: number; y: number }>,
): Promise<void> {
  if (updates.length === 0) return;
  const path = `canvases/${canvasId}/nodes`;
  try {
    const batch = writeBatch(db);
    for (const item of updates) {
      batch.update(doc(db, 'canvases', canvasId, 'nodes', item.id), {
        x: clampCoord(item.x),
        y: clampCoord(item.y),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudNodeAnswer(
  canvasId: string,
  nodeId: string,
  answer: string,
  question?: string,
): Promise<void> {
  const path = `canvases/${canvasId}/nodes/${nodeId}`;
  const payload: Record<string, unknown> = {
    answer: answer.slice(0, SCHEMA_LIMITS.ANSWER_MAX),
    updatedAt: serverTimestamp(),
  };
  if (question !== undefined) {
    payload.question = sanitizeText(question, SCHEMA_LIMITS.QUESTION_MAX) || 'Question';
  }
  try {
    await updateDoc(doc(db, 'canvases', canvasId, 'nodes', nodeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudNodeCollapsed(
  canvasId: string,
  nodeId: string,
  collapsed: boolean,
): Promise<void> {
  const path = `canvases/${canvasId}/nodes/${nodeId}`;
  try {
    await updateDoc(doc(db, 'canvases', canvasId, 'nodes', nodeId), {
      collapsed: Boolean(collapsed),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudNodes(canvasId: string, nodeIds: string[]): Promise<void> {
  if (nodeIds.length === 0) return;
  const path = `canvases/${canvasId}/nodes`;
  try {
    if (nodeIds.length === 1) {
      await deleteDoc(doc(db, 'canvases', canvasId, 'nodes', nodeIds[0]));
      return;
    }
    const batch = writeBatch(db);
    for (const id of nodeIds) {
      batch.delete(doc(db, 'canvases', canvasId, 'nodes', id));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncLocalCanvasesToCloud(uid: string): Promise<number> {
  const localCanvases = loadLocalCanvases();
  if (localCanvases.length === 0) return 0;

  let syncedCount = 0;
  for (const canvas of localCanvases) {
    const nodes = loadLocalNodes(canvas.id);
    const newCanvasId = createNodeId('canvas');
    const idMap = new Map<string, string>();
    for (const n of nodes) {
      idMap.set(n.id, createNodeId('node'));
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'canvases', newCanvasId), {
      ownerId: uid,
      title: sanitizeText(canvas.title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled canvas',
      description: sanitizeText(canvas.description, SCHEMA_LIMITS.DESCRIPTION_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const n of nodes) {
      const mappedId = idMap.get(n.id)!;
      const mappedParent = n.parentId ? idMap.get(n.parentId) ?? '' : '';
      const branchType: BranchType =
        mappedParent === ''
          ? 'root'
          : n.branchType === 'excerpt' && n.quoteText.trim().length > 0
            ? 'excerpt'
            : 'followup';
      batch.set(doc(db, 'canvases', newCanvasId, 'nodes', mappedId), {
        ownerId: uid,
        canvasId: newCanvasId,
        parentId: branchType === 'root' ? '' : mappedParent,
        branchType,
        quoteText:
          branchType === 'excerpt' ? sanitizeText(n.quoteText, SCHEMA_LIMITS.QUOTE_MAX) : '',
        question: sanitizeText(n.question, SCHEMA_LIMITS.QUESTION_MAX) || 'Question',
        answer: n.answer.slice(0, SCHEMA_LIMITS.ANSWER_MAX),
        x: clampCoord(n.x),
        y: clampCoord(n.y),
        collapsed: Boolean(n.collapsed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      syncedCount++;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `canvases/${newCanvasId}`);
    }
  }

  for (const c of localCanvases) {
    deleteLocalCanvasData(c.id);
  }
  return syncedCount;
}

/**
 * Builds an example thinking map on explicit user action so users can immediately
 * inspect how full-answer follow-ups and highlighted word/sentence branches look.
 */
export function buildExampleThinkingMap(ownerId: string): {
  canvas: ThinkingCanvas;
  nodes: ThoughtNode[];
} {
  const now = Date.now();
  const canvasId = createNodeId('canvas');
  const rootId = createNodeId('node');
  const excerptId1 = createNodeId('node');
  const followupId = createNodeId('node');
  const excerptId2 = createNodeId('node');

  const canvas: ThinkingCanvas = {
    id: canvasId,
    ownerId,
    title: 'How Memory Consolidation Works',
    description: 'Exploring how short-term experiences become durable long-term memories. #neuroscience #memory Related: [[Sleep Architecture]]',
    createdAtMs: now,
    updatedAtMs: now,
  };

  const nodes: ThoughtNode[] = [
    {
      id: rootId,
      ownerId,
      canvasId,
      parentId: '',
      branchType: 'root',
      quoteText: '',
      question: 'How does the brain turn a short-term experience into a long-term memory?',
      answer: `Turning a fleeting moment into a lasting memory happens through **memory consolidation**, a two-stage handoff between brain regions.

1. **Fast encoding in the hippocampus**: When you learn something new, the hippocampus rapidly binds sensory details together into a temporary index.
2. **Sleep-driven replay**: During deep slow-wave sleep, the brain triggers **sharp-wave ripples** that replay recent neural firing patterns at compressed speed.
3. **Gradual cortical integration**: Over nights and weeks, repeated replay strengthens direct connections across the neocortex so the memory no longer depends heavily on the hippocampus.

Emotional salience or active retrieval accelerates this process via **synaptic plasticity**, reinforcing the most meaningful pathways while pruning background noise.

Related: [[Sleep Architecture]] · #neuroscience #memory`,
      x: 80,
      y: 220,
      collapsed: false,
      createdAtMs: now,
      updatedAtMs: now,
    },
    {
      id: excerptId1,
      ownerId,
      canvasId,
      parentId: rootId,
      branchType: 'excerpt',
      quoteText: 'sharp-wave ripples',
      question: 'What actually happens during sharp-wave ripples, and why are they compressed in speed?',
      answer: `**Sharp-wave ripples** are brief, high-frequency bursts of electrical activity (150–250 Hz) in the hippocampus lasting about 50–100 milliseconds.

- **Time compression (10x–20x faster)**: A sequence of neurons that fired over several seconds while you were awake gets replayed in a fraction of a second.
- **Why speed matters**: Firing neurons within tens of milliseconds of each other hits the exact timing window needed for **spike-timing-dependent plasticity**, the biological rule that wires co-active neurons together.
- **Cross-region coordination**: Ripples synchronize with cortical sleep spindles, opening a brief broadcast window so the hippocampus can transfer structured patterns to long-term storage.`,
      x: 600,
      y: 60,
      collapsed: false,
      createdAtMs: now + 1000,
      updatedAtMs: now + 1000,
    },
    {
      id: followupId,
      ownerId,
      canvasId,
      parentId: rootId,
      branchType: 'followup',
      quoteText: '',
      question: 'Based on this whole mechanism, what practical study habits actually improve consolidation?',
      answer: `Because consolidation depends on replay and synaptic strengthening, three habits align directly with the biology:

- **Spaced retrieval over rereading**: Testing yourself forces the brain to reconstruct the pathway, signaling that the trace is worth strengthening.
- **Protecting deep sleep after learning**: Studying within a few hours of a full night's sleep gives sharp-wave ripples fresh, interference-free traces to replay.
- **Short wakeful rest**: Taking 5–10 quiet minutes without scrolling immediately after dense learning allows early micro-replay before new inputs overwrite the buffer.`,
      x: 600,
      y: 440,
      collapsed: false,
      createdAtMs: now + 2000,
      updatedAtMs: now + 2000,
    },
    {
      id: excerptId2,
      ownerId,
      canvasId,
      parentId: excerptId1,
      branchType: 'excerpt',
      quoteText: 'spike-timing-dependent plasticity',
      question: 'Explain spike-timing-dependent plasticity with a simple intuition.',
      answer: `Think of **spike-timing-dependent plasticity (STDP)** as a strict timing rule for teamwork between two connected neurons:

- If **Neuron A fires just before Neuron B** (within ~20 milliseconds), Neuron A likely helped trigger B—so their connection grows stronger.
- If **Neuron B fires before Neuron A**, A arrived too late to cause B—so their connection weakens.

Compressing a real-world sequence during sleep brings cause-and-effect neurons inside that tiny 20ms window so the brain physically locks the sequence in place.`,
      x: 1120,
      y: 60,
      collapsed: false,
      createdAtMs: now + 3000,
      updatedAtMs: now + 3000,
    },
  ];

  return { canvas, nodes };
}

export async function createCloudExampleMap(uid: string): Promise<ThinkingCanvas> {
  const { canvas, nodes } = buildExampleThinkingMap(uid);
  const batch = writeBatch(db);

  batch.set(doc(db, 'canvases', canvas.id), {
    ownerId: uid,
    title: canvas.title,
    description: canvas.description,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const n of nodes) {
    batch.set(doc(db, 'canvases', canvas.id, 'nodes', n.id), {
      ownerId: uid,
      canvasId: canvas.id,
      parentId: n.parentId,
      branchType: n.branchType,
      quoteText: n.quoteText,
      question: n.question,
      answer: n.answer,
      x: clampCoord(n.x),
      y: clampCoord(n.y),
      collapsed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `canvases/${canvas.id}`);
  }
  return canvas;
}

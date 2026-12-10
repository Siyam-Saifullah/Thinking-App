/**
 * Security Rules Verification Suite (Phase 0 TDD Specification)
 * Verifies all "Dirty Dozen" adversarial payloads against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated list on canvases',
    operation: 'list',
    path: '/canvases',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity spoofing on canvas create',
    operation: 'create',
    path: '/canvases/canvas_spoof',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userB',
      title: 'Stolen',
      description: '',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email write on canvas create',
    operation: 'create',
    path: '/canvases/canvas_unverified',
    auth: { uid: 'userA', email_verified: false },
    payload: {
      ownerId: 'userA',
      title: 'Unverified',
      description: '',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection on canvas create',
    operation: 'create',
    path: '/canvases/canvas_shadow',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      title: 'Normal',
      description: '',
      isAdmin: true,
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Path variable ID poisoning',
    operation: 'create',
    path: '/canvases/invalid$id!with.dots',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      title: 'Poison',
      description: '',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-tenant read on another user node',
    operation: 'get',
    path: '/canvases/userA_canvas/nodes/node_1',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned node creation under nonexistent canvas',
    operation: 'create',
    path: '/canvases/nonexistent_canvas/nodes/node_orphan',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      canvasId: 'nonexistent_canvas',
      parentId: '',
      branchType: 'root',
      quoteText: '',
      question: 'Hello?',
      answer: 'World',
      x: 0,
      y: 0,
      collapsed: false,
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-tenant node injection into userA canvas',
    operation: 'create',
    path: '/canvases/userA_canvas/nodes/node_inject',
    auth: { uid: 'userB', email_verified: true },
    payload: {
      ownerId: 'userB',
      canvasId: 'userA_canvas',
      parentId: '',
      branchType: 'root',
      quoteText: '',
      question: 'Injected',
      answer: '',
      x: 0,
      y: 0,
      collapsed: false,
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client-forged timestamp on canvas create',
    operation: 'create',
    path: '/canvases/canvas_time',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      title: 'Forged Time',
      description: '',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable field tampering (ownerId) on node update',
    operation: 'update',
    path: '/canvases/userA_canvas/nodes/node_1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userB',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning on node update (oversized answer)',
    operation: 'update',
    path: '/canvases/userA_canvas/nodes/node_1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      answer: 'x'.repeat(30000),
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unscoped list query across all canvases',
    operation: 'list',
    path: '/canvases',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];

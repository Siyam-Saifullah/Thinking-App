# Canopy Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Canvas Ownership**: A `ThinkingCanvas` at `/canvases/{canvasId}` may only be read, listed, created, updated, or deleted by its verified `ownerId` (`request.auth.uid`, `email_verified == true` on writes).
2. **Master Gate Relational Sync**: A `ThoughtNode` at `/canvases/{canvasId}/nodes/{nodeId}` cannot exist without an existing parent canvas `/canvases/{canvasId}` owned by `request.auth.uid`, and `incoming().canvasId == canvasId`.
3. **Branch Integrity**:
   - `branchType == "root"` requires `parentId == ""` and `quoteText == ""`.
   - `branchType == "followup"` requires `isValidId(parentId)` and `quoteText == ""`.
   - `branchType == "excerpt"` requires `isValidId(parentId)` and `quoteText.size() >= 1 && quoteText.size() <= 1200`.
4. **Immutability & Temporal Integrity**: `ownerId`, `canvasId`, `parentId`, `branchType`, `quoteText`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Strict Schema & Bounds**: Zero extra/shadow keys allowed; strict `.size()` bounds on every string and coordinate bounds (`-50000 <= x,y <= 50000`); valid document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Malicious Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/List**: Anonymous user querying `/canvases` or `/canvases/{id}/nodes`.
2. **Identity Spoofing on Canvas Create**: User A creating `/canvases/c1` with `{ ownerId: "userB", ... }`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` creating a canvas.
4. **Shadow Field Injection (Canvas)**: Creating a canvas with extra field `isAdmin: true`.
5. **ID Poisoning**: Creating `/canvases/bad$id..with..spaces` or a 200-char document ID.
6. **Cross-Tenant Node Read**: User B calling `get` or `list` on `/canvases/{userACanvasId}/nodes`.
7. **Orphaned Node Creation**: User A creating `/canvases/nonexistent/nodes/n1`.
8. **Cross-Tenant Node Injection**: User B creating a node inside User A's canvas even if setting `ownerId: "userB"`.
9. **Timestamp Forgery**: Creating or updating a canvas/node with a client-supplied past timestamp instead of `request.time`.
10. **Immutable Field Tampering**: Updating a node to change `ownerId`, `canvasId`, `createdAt`, or `parentId`.
11. **Value Poisoning on Update**: Updating `x` to `"not-a-number"` or `answer` to a 30,000-character string.
12. **Blanket List Scraping**: Listing `/canvases` without filtering `where('ownerId', '==', uid)`.

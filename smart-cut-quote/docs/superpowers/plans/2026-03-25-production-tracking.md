# Order → Production Tracking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform accepted quotes into production orders with Kanban-style tracking, machine assignment, job scheduling, and completion reporting. This bridges the gap between quoting and manufacturing.

**Architecture:** New `production_orders` and `production_items` tables track manufacturing status. New "Production" page with Kanban board (columns: Pending → Scheduled → In Progress → QC → Complete). Each item links back to quote parts. Integrates with existing `productionStatus` fields on quotes table.

**Tech Stack:** MUI 7 (existing), react-beautiful-dnd or native DnD (new, for Kanban), Zustand (existing)

---

## File Structure

```
src/
├── services/
│   └── database/
│       └── productionRepository.ts          # NEW - Production orders & items CRUD
├── stores/
│   └── productionStore.ts                   # NEW - Zustand store for production state
├── types/
│   └── production.ts                        # NEW - Production type definitions
├── components/
│   └── Production/
│       ├── KanbanBoard.tsx                  # NEW - Kanban columns with drag-drop
│       ├── KanbanCard.tsx                   # NEW - Individual job card
│       ├── ProductionOrderDialog.tsx        # NEW - Create/view production order
│       ├── MachineAssignment.tsx            # NEW - Assign machine to job
│       ├── ProductionTimeline.tsx           # NEW - Timeline/Gantt view (simple)
│       └── CompletionDialog.tsx             # NEW - Mark complete with notes
├── pages/
│   └── Production.tsx                       # NEW - Main production page
│   └── Dashboard.tsx                        # MODIFY - Add production summary widget
├── i18n/locales/
│   ├── en.ts                                # MODIFY
│   └── vi.ts                                # MODIFY
src-tauri/
├── migrations/
│   └── 014_add_production_orders.sql        # NEW
```

---

### Task 1: Database Migration + Types

**Files:**
- Create: `src-tauri/migrations/014_add_production_orders.sql`
- Create: `src/types/production.ts`

- [ ] **Step 1: Create migration**

```sql
-- Production order tracking
CREATE TABLE IF NOT EXISTS production_orders (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL,
  quote_number TEXT NOT NULL,
  client_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  -- pending | scheduled | in_progress | quality_check | completed | cancelled
  priority TEXT NOT NULL DEFAULT 'normal',
  -- urgent | high | normal | low
  machine_id TEXT,               -- FK to machines
  scheduled_date TEXT,           -- When to start
  due_date TEXT,                 -- Customer deadline
  started_at TEXT,
  completed_at TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (quote_id) REFERENCES quotes(id),
  FOREIGN KEY (machine_id) REFERENCES machines(id)
);

CREATE TABLE IF NOT EXISTS production_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  part_name TEXT NOT NULL,
  material TEXT NOT NULL,         -- "Inox 304 3mm"
  quantity INTEGER NOT NULL,
  quantity_completed INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  -- pending | cutting | completed | rejected
  notes TEXT,
  FOREIGN KEY (order_id) REFERENCES production_orders(id)
);

CREATE INDEX IF NOT EXISTS idx_prod_orders_status ON production_orders(status);
CREATE INDEX IF NOT EXISTS idx_prod_orders_quote ON production_orders(quote_id);
CREATE INDEX IF NOT EXISTS idx_prod_items_order ON production_items(order_id);
```

- [ ] **Step 2: Create production types**

Create `src/types/production.ts`:

```typescript
/**
 * Production Tracking Types
 */

export type ProductionOrderStatus =
  'pending' | 'scheduled' | 'in_progress' | 'quality_check' | 'completed' | 'cancelled';

export type ProductionPriority = 'urgent' | 'high' | 'normal' | 'low';

export type ProductionItemStatus = 'pending' | 'cutting' | 'completed' | 'rejected';

export interface ProductionOrder {
  id: string;
  quoteId: string;
  quoteNumber: string;
  clientName: string;
  status: ProductionOrderStatus;
  priority: ProductionPriority;
  machineId?: string;
  machineName?: string;
  scheduledDate?: string;
  dueDate?: string;
  startedAt?: string;
  completedAt?: string;
  notes?: string;
  items: ProductionItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductionItem {
  id: string;
  orderId: string;
  partName: string;
  material: string;
  quantity: number;
  quantityCompleted: number;
  status: ProductionItemStatus;
  notes?: string;
}

export interface ProductionOrderInput {
  quoteId: string;
  quoteNumber: string;
  clientName: string;
  priority?: ProductionPriority;
  machineId?: string;
  scheduledDate?: string;
  dueDate?: string;
  notes?: string;
  items: Array<{
    partName: string;
    material: string;
    quantity: number;
  }>;
}

/** Kanban column definition */
export interface KanbanColumn {
  id: ProductionOrderStatus;
  title: string;
  color: string;
  orders: ProductionOrder[];
}

/** Production summary for dashboard */
export interface ProductionSummary {
  pending: number;
  scheduled: number;
  inProgress: number;
  qualityCheck: number;
  completedThisWeek: number;
  overdueCount: number;
}
```

- [ ] **Step 3: Commit**

```bash
git add src-tauri/migrations/014_add_production_orders.sql src/types/production.ts
git commit -m "feat(production): add production_orders/items migration and type definitions"
```

---

### Task 2: Production Repository

**Files:**
- Create: `src/services/database/productionRepository.ts`
- Modify: `src/services/database/index.ts`

- [ ] **Step 1: Create productionRepository.ts**

Key functions:
```typescript
// CRUD
getAllOrders(status?: ProductionOrderStatus): Promise<ProductionOrder[]>
getOrderById(id: string): Promise<ProductionOrder | null>
getOrderByQuoteId(quoteId: string): Promise<ProductionOrder | null>
createOrder(input: ProductionOrderInput): Promise<ProductionOrder>
updateOrderStatus(id: string, status: ProductionOrderStatus): Promise<void>
updateOrderPriority(id: string, priority: ProductionPriority): Promise<void>
assignMachine(orderId: string, machineId: string): Promise<void>
scheduleOrder(orderId: string, scheduledDate: string, dueDate?: string): Promise<void>

// Item progress
updateItemProgress(itemId: string, quantityCompleted: number): Promise<void>
updateItemStatus(itemId: string, status: ProductionItemStatus): Promise<void>

// Dashboard summary
getProductionSummary(): Promise<ProductionSummary>
getOverdueOrders(): Promise<ProductionOrder[]>

// Auto-create from quote
createOrderFromQuote(quoteId: string): Promise<ProductionOrder>
// This reads quote data JSON, extracts parts, creates order + items
```

- [ ] **Step 2: Add exports to database/index.ts**

- [ ] **Step 3: Commit**

```bash
git add src/services/database/productionRepository.ts src/services/database/index.ts
git commit -m "feat(production): add productionRepository with full CRUD and auto-creation"
```

---

### Task 3: Production Zustand Store

**Files:**
- Create: `src/stores/productionStore.ts`

- [ ] **Step 1: Create productionStore**

```typescript
/**
 * Production Store
 * Zustand store for production tracking state
 */

import { create } from 'zustand';
import type { ProductionOrder, ProductionOrderStatus, ProductionSummary } from '../types/production';
import {
  getAllOrders,
  getProductionSummary,
  updateOrderStatus as dbUpdateStatus,
  assignMachine as dbAssignMachine,
} from '../services/database';

interface ProductionState {
  orders: ProductionOrder[];
  summary: ProductionSummary | null;
  loading: boolean;
  error: string | null;

  // Actions
  loadOrders: () => Promise<void>;
  loadSummary: () => Promise<void>;
  moveOrder: (orderId: string, newStatus: ProductionOrderStatus) => Promise<void>;
  assignMachine: (orderId: string, machineId: string) => Promise<void>;
}

export const useProductionStore = create<ProductionState>((set, get) => ({
  orders: [],
  summary: null,
  loading: false,
  error: null,

  loadOrders: async () => {
    set({ loading: true });
    try {
      const orders = await getAllOrders();
      set({ orders, loading: false });
    } catch (err) {
      set({ error: String(err), loading: false });
    }
  },

  loadSummary: async () => {
    try {
      const summary = await getProductionSummary();
      set({ summary });
    } catch { /* ignore */ }
  },

  moveOrder: async (orderId, newStatus) => {
    await dbUpdateStatus(orderId, newStatus);
    // Optimistic update
    set(state => ({
      orders: state.orders.map(o =>
        o.id === orderId ? { ...o, status: newStatus } : o
      ),
    }));
  },

  assignMachine: async (orderId, machineId) => {
    await dbAssignMachine(orderId, machineId);
    await get().loadOrders();
  },
}));
```

- [ ] **Step 2: Commit**

```bash
git add src/stores/productionStore.ts
git commit -m "feat(production): add Zustand production store with drag-drop support"
```

---

### Task 4: Kanban UI Components

**Files:**
- Create: `src/components/Production/KanbanBoard.tsx`
- Create: `src/components/Production/KanbanCard.tsx`
- Create: `src/components/Production/ProductionOrderDialog.tsx`
- Create: `src/components/Production/MachineAssignment.tsx`
- Create: `src/components/Production/CompletionDialog.tsx`

- [ ] **Step 1: Create KanbanCard**

MUI Card showing: quote number, client name, priority chip (color-coded), machine assignment, progress bar (items completed / total), due date with overdue indicator, drag handle.

- [ ] **Step 2: Create KanbanBoard**

5 columns: Pending → Scheduled → In Progress → QC → Complete.
Each column shows count badge and has drop zone.
Use native HTML5 drag-and-drop (avoid adding react-beautiful-dnd dependency if possible).
Moving a card between columns calls `moveOrder()`.

Implementation approach for native DnD:
```typescript
const handleDragStart = (e: DragEvent, orderId: string) => {
  e.dataTransfer?.setData('orderId', orderId);
};
const handleDrop = (e: DragEvent, targetStatus: ProductionOrderStatus) => {
  const orderId = e.dataTransfer?.getData('orderId');
  if (orderId) moveOrder(orderId, targetStatus);
};
```

- [ ] **Step 3: Create ProductionOrderDialog**

View/edit dialog for a production order:
- Order details (quote link, client, dates)
- Items table with quantity completed per item
- Machine assignment dropdown
- Notes textarea
- Status change buttons (Next step / Cancel)

- [ ] **Step 4: Create MachineAssignment**

Dropdown component that loads machines from DB, shows availability (based on other orders assigned to same machine + date).

- [ ] **Step 5: Create CompletionDialog**

Dialog shown when moving order to "Completed":
- Confirm all items completed
- Add completion notes
- Option to record remnants (if applicable)
- Updates quote `productionStatus` to 'completed'

- [ ] **Step 6: Commit**

```bash
git add src/components/Production/
git commit -m "feat(production): add Kanban board, cards, order dialog, machine assignment, completion UI"
```

---

### Task 5: Production Page + Quote Integration

**Files:**
- Create: `src/pages/Production.tsx`
- Modify: `src/App.tsx`
- Modify: `src/components/Layout/Sidebar.tsx`
- Modify: `src/components/Dashboard/QuoteGrid.tsx`

- [ ] **Step 1: Create Production page**

```typescript
/**
 * Production Page - Kanban board for manufacturing tracking
 */
// Header: "Production" with filter (all/my machines)
// KanbanBoard component
// Footer: summary stats
```

- [ ] **Step 2: Add route and sidebar item**

In `src/App.tsx`:
```typescript
<Route path="/production" element={<Production />} />
```

In Sidebar: Add "Production" / "Sản xuất" with `PrecisionManufacturingIcon`.

- [ ] **Step 3: Add "Send to Production" button in QuoteGrid**

When a quote status is 'accepted' and has no production order yet:
- Show "Send to Production" action in quote context menu
- Clicking creates a ProductionOrder from the quote data
- Updates quote `productionStatus` to 'in_production'

- [ ] **Step 4: Commit**

```bash
git add src/pages/Production.tsx src/App.tsx src/components/Layout/Sidebar.tsx src/components/Dashboard/QuoteGrid.tsx
git commit -m "feat(production): add Production page, routing, and quote-to-production bridge"
```

---

### Task 6: Dashboard Production Widget + i18n

**Files:**
- Modify: `src/pages/Dashboard.tsx`
- Modify: `src/i18n/locales/en.ts`
- Modify: `src/i18n/locales/vi.ts`

- [ ] **Step 1: Add production summary widget to Dashboard**

Small card showing:
- Jobs in progress: X
- Scheduled: Y
- Overdue: Z (in red)
- Completed this week: W
- Click opens Production page

- [ ] **Step 2: Add i18n keys**

EN:
```typescript
production: {
  title: 'Production',
  kanban: 'Kanban Board',
  pending: 'Pending',
  scheduled: 'Scheduled',
  inProgress: 'In Progress',
  qualityCheck: 'Quality Check',
  completed: 'Completed',
  cancelled: 'Cancelled',
  priority: 'Priority',
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
  assignMachine: 'Assign Machine',
  scheduledDate: 'Scheduled Date',
  dueDate: 'Due Date',
  overdue: 'Overdue',
  sendToProduction: 'Send to Production',
  markComplete: 'Mark Complete',
  completionNotes: 'Completion Notes',
  itemsCompleted: 'Items Completed',
  noOrders: 'No production orders',
  createFromQuote: 'Create from accepted quote',
},
```

VI:
```typescript
production: {
  title: 'Sản xuất',
  kanban: 'Bảng Kanban',
  pending: 'Chờ xử lý',
  scheduled: 'Đã lên lịch',
  inProgress: 'Đang sản xuất',
  qualityCheck: 'Kiểm tra',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
  priority: 'Ưu tiên',
  urgent: 'Khẩn cấp',
  high: 'Cao',
  normal: 'Bình thường',
  low: 'Thấp',
  assignMachine: 'Gán máy',
  scheduledDate: 'Ngày lên lịch',
  dueDate: 'Hạn giao',
  overdue: 'Quá hạn',
  sendToProduction: 'Đưa vào sản xuất',
  markComplete: 'Hoàn thành',
  completionNotes: 'Ghi chú hoàn thành',
  itemsCompleted: 'Items đã xong',
  noOrders: 'Chưa có đơn sản xuất',
  createFromQuote: 'Tạo từ báo giá đã chốt',
},
```

- [ ] **Step 3: Build verification**

```bash
npx tsc --noEmit && npm run build
```

- [ ] **Step 4: Commit**

```bash
git add src/pages/Dashboard.tsx src/i18n/
git commit -m "feat(production): add Dashboard widget and i18n translations"
```

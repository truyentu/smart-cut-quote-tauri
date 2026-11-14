# Settings Tabs Consolidation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consolidate Materials, Machines, Operations into the Settings page as tabs, removing dead nav links and keeping the codebase clean.

**Architecture:** Extract content from existing pages into reusable components, import them as tab content in Settings page. Remove separate page files and nav links. No data logic changes — just restructuring UI.

**Tech Stack:** Next.js, React, shadcn/ui Tabs, existing Supabase + localStorage patterns.

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `src/components/settings/GeneralSettings.tsx` | Create | Extract current Settings page content (Pricing + Nesting) |
| `src/components/settings/MaterialsSettings.tsx` | Create | Extract from materials/page.tsx — remove page wrapper, export as component |
| `src/components/settings/MachinesSettings.tsx` | Create | Extract from machines/page.tsx — remove page wrapper, export as component |
| `src/components/settings/OperationsSettings.tsx` | Create | Extract from operations/page.tsx — remove page wrapper, export as component |
| `src/app/(workshop)/settings/page.tsx` | Rewrite | Tabs container: General \| Materials \| Machines \| Operations |
| `src/app/(workshop)/layout.tsx` | Modify lines 39-41 | Remove `/materials`, `/machines`, `/operations` nav links |
| `src/app/(workshop)/materials/page.tsx` | Delete | No longer needed |
| `src/app/(workshop)/machines/page.tsx` | Delete | No longer needed |
| `src/app/(workshop)/operations/page.tsx` | Delete | No longer needed |

---

### Task 1: Create GeneralSettings component

Extract current Settings page content into a reusable component.

**Files:**
- Create: `src/components/settings/GeneralSettings.tsx`
- Read: `src/app/(workshop)/settings/page.tsx`

- [ ] **Step 1: Create GeneralSettings.tsx**

Copy the current Settings page content (Pricing + Nesting cards) into a component. Remove the page title/header (that stays in the parent). Keep all state, effects, and save logic.

```typescript
// Key changes from original:
// - Export as named component, not default page
// - Remove outer <h1> and save button (parent will handle layout)
// - Keep Card sections for Pricing and Nesting
// - Keep all useState, useEffect, handleSave logic
```

- [ ] **Step 2: Verify component renders independently**

---

### Task 2: Create MaterialsSettings component

Extract from existing materials page into a reusable component.

**Files:**
- Create: `src/components/settings/MaterialsSettings.tsx`
- Read: `src/app/(workshop)/materials/page.tsx` (662 lines)

- [ ] **Step 1: Create MaterialsSettings.tsx**

Copy entire materials page content, but:
- Change from `export default function MaterialsPage()` to `export function MaterialsSettings()`
- Remove outer page wrapper div with title (keep the Card/Table/Dialog content)
- Keep all CRUD logic, dialogs, tabs-by-material-name

- [ ] **Step 2: Verify no import issues**

---

### Task 3: Create MachinesSettings component

**Files:**
- Create: `src/components/settings/MachinesSettings.tsx`
- Read: `src/app/(workshop)/machines/page.tsx` (452 lines)

- [ ] **Step 1: Create MachinesSettings.tsx**

Same pattern as Task 2 — extract content, rename export.

- [ ] **Step 2: Verify no import issues**

---

### Task 4: Create OperationsSettings component

**Files:**
- Create: `src/components/settings/OperationsSettings.tsx`
- Read: `src/app/(workshop)/operations/page.tsx` (466 lines)

- [ ] **Step 1: Create OperationsSettings.tsx**

Same pattern — extract content, rename export.

- [ ] **Step 2: Verify no import issues**

---

### Task 5: Rewrite Settings page with Tabs

**Files:**
- Rewrite: `src/app/(workshop)/settings/page.tsx`

- [ ] **Step 1: Rewrite Settings page**

```tsx
'use client';

import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useI18n } from '@/lib/i18n';
import { GeneralSettings } from '@/components/settings/GeneralSettings';
import { MaterialsSettings } from '@/components/settings/MaterialsSettings';
import { MachinesSettings } from '@/components/settings/MachinesSettings';
import { OperationsSettings } from '@/components/settings/OperationsSettings';
import { Settings, Layers, Cpu, Wrench } from 'lucide-react';

export default function SettingsPage() {
  const { t } = useI18n();

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">{t.nav.settings}</h1>

      <Tabs defaultValue="general" className="w-full">
        <TabsList>
          <TabsTrigger value="general" className="gap-2">
            <Settings className="h-4 w-4" /> General
          </TabsTrigger>
          <TabsTrigger value="materials" className="gap-2">
            <Layers className="h-4 w-4" /> {t.nav.materials}
          </TabsTrigger>
          <TabsTrigger value="machines" className="gap-2">
            <Cpu className="h-4 w-4" /> {t.nav.machines}
          </TabsTrigger>
          <TabsTrigger value="operations" className="gap-2">
            <Wrench className="h-4 w-4" /> {t.nav.operations}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <GeneralSettings />
        </TabsContent>
        <TabsContent value="materials">
          <MaterialsSettings />
        </TabsContent>
        <TabsContent value="machines">
          <MachinesSettings />
        </TabsContent>
        <TabsContent value="operations">
          <OperationsSettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}
```

- [ ] **Step 2: Verify tabs switch correctly**

---

### Task 6: Remove dead nav links and old pages

**Files:**
- Modify: `src/app/(workshop)/layout.tsx` lines 39-41
- Delete: `src/app/(workshop)/materials/page.tsx`
- Delete: `src/app/(workshop)/machines/page.tsx`
- Delete: `src/app/(workshop)/operations/page.tsx`

- [ ] **Step 1: Remove nav links from layout.tsx**

Remove lines 39-41:
```typescript
// REMOVE these 3 lines:
    { href: '/materials', label: t.nav.materials },
    { href: '/machines', label: t.nav.machines },
    { href: '/operations', label: t.nav.operations },
```

- [ ] **Step 2: Delete old page files**

```bash
rm src/app/(workshop)/materials/page.tsx
rm src/app/(workshop)/machines/page.tsx
rm src/app/(workshop)/operations/page.tsx
```

- [ ] **Step 3: Verify no broken imports or routes**

Run: `npm run build` to check for errors.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "refactor: consolidate Materials/Machines/Operations into Settings tabs

Move Materials, Machines, Operations pages into Settings page as horizontal
tabs (General | Materials | Machines | Operations). Remove dead nav links
and old separate page files. No logic changes — just UI restructuring."
```

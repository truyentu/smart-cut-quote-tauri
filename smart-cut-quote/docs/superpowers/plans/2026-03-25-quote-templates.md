# Quote Template Customization — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow shop owners to create and manage multiple PDF quote templates with different detail levels, branding, and payment terms — then choose which template to use when exporting.

**Architecture:** New `quote_templates` DB table stores template settings (JSON). Template settings control visibility of cost breakdown sections, logo, terms, colors. PDF generation reads the active template settings when rendering. Settings page gets a new "Templates" tab for CRUD.

**Tech Stack:** jsPDF 3 (existing), SQLite (existing), MUI 7 (existing)

---

## File Structure

```
src/
├── services/
│   └── database/
│       └── templateRepository.ts            # NEW - CRUD for quote templates
│   └── pdfService.ts                        # MODIFY - Accept template settings
├── types/
│   └── template.ts                          # NEW - Template type definitions
├── components/
│   └── Settings/
│       └── TemplateTab.tsx                   # NEW - Template CRUD in Settings
│   └── Dialogs/
│       └── TemplatePickerDialog.tsx          # NEW - Choose template when exporting PDF
├── pages/
│   └── Summary.tsx                          # MODIFY - Add template picker before PDF export
│   └── Settings.tsx                         # MODIFY - Add Templates tab
├── i18n/locales/
│   ├── en.ts                                # MODIFY
│   └── vi.ts                                # MODIFY
src-tauri/
├── migrations/
│   └── 010_add_quote_templates.sql          # NEW - Templates table
```

---

### Task 1: Database Migration + Types

**Files:**
- Create: `src-tauri/migrations/010_add_quote_templates.sql`
- Create: `src/types/template.ts`

- [ ] **Step 1: Create migration**

```sql
-- Quote templates for customizable PDF output
CREATE TABLE IF NOT EXISTS quote_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_default INTEGER DEFAULT 0,
  settings TEXT NOT NULL, -- JSON blob with template config
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Insert default template
INSERT INTO quote_templates (id, name, is_default, settings) VALUES (
  'default',
  'Standard',
  1,
  '{"showLogo":true,"showCompanyInfo":true,"showClientAddress":true,"showPartThumbnails":true,"showMaterialDetails":true,"showCuttingCost":true,"showPiercingCost":false,"showFabricationBreakdown":false,"showUnitPrice":true,"showSubtotal":true,"showTax":true,"showDiscount":true,"showNotes":true,"showValidityDays":true,"showPaymentTerms":true,"paymentTerms":"Net 30","headerColor":"#4A90D9","showQuoteNumber":true,"showDate":true,"footerText":""}'
);
```

- [ ] **Step 2: Create template types**

Create `src/types/template.ts`:

```typescript
/**
 * Quote Template Types
 */

/** What sections/fields to show in PDF */
export interface TemplateSettings {
  // Header
  showLogo: boolean;
  showCompanyInfo: boolean;
  showQuoteNumber: boolean;
  showDate: boolean;
  headerColor: string;        // hex color for header bar

  // Client
  showClientAddress: boolean;

  // Parts table
  showPartThumbnails: boolean;
  showMaterialDetails: boolean; // material name, grade, thickness columns
  showUnitPrice: boolean;

  // Cost breakdown
  showCuttingCost: boolean;
  showPiercingCost: boolean;
  showFabricationBreakdown: boolean; // per-operation cost detail

  // Totals
  showSubtotal: boolean;
  showTax: boolean;
  showDiscount: boolean;

  // Footer
  showNotes: boolean;
  showValidityDays: boolean;
  showPaymentTerms: boolean;
  paymentTerms: string;       // "Net 30", "COD", "50% deposit", etc.
  footerText: string;         // custom footer text
}

export interface QuoteTemplate {
  id: string;
  name: string;
  isDefault: boolean;
  settings: TemplateSettings;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_TEMPLATE_SETTINGS: TemplateSettings = {
  showLogo: true,
  showCompanyInfo: true,
  showQuoteNumber: true,
  showDate: true,
  headerColor: '#4A90D9',
  showClientAddress: true,
  showPartThumbnails: true,
  showMaterialDetails: true,
  showUnitPrice: true,
  showCuttingCost: true,
  showPiercingCost: false,
  showFabricationBreakdown: false,
  showSubtotal: true,
  showTax: true,
  showDiscount: true,
  showNotes: true,
  showValidityDays: true,
  showPaymentTerms: true,
  paymentTerms: 'Net 30',
  footerText: '',
};
```

- [ ] **Step 3: Commit**

```bash
git add src-tauri/migrations/010_add_quote_templates.sql src/types/template.ts
git commit -m "feat(templates): add quote_templates migration and type definitions"
```

---

### Task 2: Template Repository

**Files:**
- Create: `src/services/database/templateRepository.ts`
- Modify: `src/services/database/index.ts`

- [ ] **Step 1: Create templateRepository.ts**

```typescript
/**
 * Template Repository
 * CRUD for quote PDF templates
 */

import { query, execute } from './connection';
import type { QuoteTemplate, TemplateSettings } from '../../types/template';
import { DEFAULT_TEMPLATE_SETTINGS } from '../../types/template';
import { v4 as uuid } from 'uuid';

export async function getAllTemplates(): Promise<QuoteTemplate[]> {
  const rows = await query<any>('SELECT * FROM quote_templates ORDER BY is_default DESC, name ASC');
  return rows.map(parseRow);
}

export async function getTemplateById(id: string): Promise<QuoteTemplate | null> {
  const rows = await query<any>('SELECT * FROM quote_templates WHERE id = ?', [id]);
  return rows.length > 0 ? parseRow(rows[0]) : null;
}

export async function getDefaultTemplate(): Promise<QuoteTemplate> {
  const rows = await query<any>('SELECT * FROM quote_templates WHERE is_default = 1 LIMIT 1');
  if (rows.length > 0) return parseRow(rows[0]);
  // Fallback: return first template or create default
  const all = await query<any>('SELECT * FROM quote_templates LIMIT 1');
  if (all.length > 0) return parseRow(all[0]);
  // Create default if none exists
  return createTemplate('Standard', DEFAULT_TEMPLATE_SETTINGS, true);
}

export async function createTemplate(
  name: string,
  settings: TemplateSettings,
  isDefault: boolean = false
): Promise<QuoteTemplate> {
  const id = uuid();
  if (isDefault) {
    await execute('UPDATE quote_templates SET is_default = 0 WHERE is_default = 1');
  }
  await execute(
    `INSERT INTO quote_templates (id, name, is_default, settings) VALUES (?, ?, ?, ?)`,
    [id, name, isDefault ? 1 : 0, JSON.stringify(settings)]
  );
  return { id, name, isDefault, settings };
}

export async function updateTemplate(
  id: string,
  name: string,
  settings: TemplateSettings,
  isDefault: boolean
): Promise<void> {
  if (isDefault) {
    await execute('UPDATE quote_templates SET is_default = 0 WHERE is_default = 1');
  }
  await execute(
    `UPDATE quote_templates SET name = ?, settings = ?, is_default = ?, updated_at = datetime('now') WHERE id = ?`,
    [name, JSON.stringify(settings), isDefault ? 1 : 0, id]
  );
}

export async function deleteTemplate(id: string): Promise<void> {
  // Don't allow deleting the last template
  const count = await query<any>('SELECT COUNT(*) as c FROM quote_templates');
  if (count[0].c <= 1) throw new Error('Cannot delete the last template');
  await execute('DELETE FROM quote_templates WHERE id = ?', [id]);
}

function parseRow(row: any): QuoteTemplate {
  let settings: TemplateSettings;
  try {
    settings = JSON.parse(row.settings);
  } catch {
    settings = DEFAULT_TEMPLATE_SETTINGS;
  }
  return {
    id: row.id,
    name: row.name,
    isDefault: row.is_default === 1,
    settings,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
```

- [ ] **Step 2: Add exports to database/index.ts**

```typescript
export {
  getAllTemplates,
  getTemplateById,
  getDefaultTemplate,
  createTemplate,
  updateTemplate,
  deleteTemplate,
} from './templateRepository';
```

- [ ] **Step 3: Commit**

```bash
git add src/services/database/templateRepository.ts src/services/database/index.ts
git commit -m "feat(templates): add templateRepository with CRUD operations"
```

---

### Task 3: Modify pdfService to Accept Template Settings

**Files:**
- Modify: `src/services/pdfService.ts`

- [ ] **Step 1: Add templateSettings to PdfGenerationOptions**

Add to `PdfGenerationOptions` interface:
```typescript
import type { TemplateSettings } from '../types/template';
import { DEFAULT_TEMPLATE_SETTINGS } from '../types/template';

export interface PdfGenerationOptions {
  // ... existing fields ...
  templateSettings?: TemplateSettings;
}
```

- [ ] **Step 2: Use templateSettings throughout generatePdf function**

At the start of `generatePdf()`:
```typescript
const tpl = options.templateSettings || DEFAULT_TEMPLATE_SETTINGS;
```

Then wrap existing sections with conditionals:
- Logo section: `if (tpl.showLogo) { ... }`
- Company info: `if (tpl.showCompanyInfo) { ... }`
- Client address: `if (tpl.showClientAddress) { ... }`
- Part thumbnails: `if (tpl.showPartThumbnails) { ... }`
- Material details columns: `if (tpl.showMaterialDetails) { ... }`
- Unit price column: `if (tpl.showUnitPrice) { ... }`
- Cutting cost line: `if (tpl.showCuttingCost) { ... }`
- Piercing cost line: `if (tpl.showPiercingCost) { ... }`
- Tax line: `if (tpl.showTax) { ... }`
- Discount line: `if (tpl.showDiscount) { ... }`
- Notes: `if (tpl.showNotes && options.notes) { ... }`
- Validity: `if (tpl.showValidityDays) { ... }`
- Payment terms: `if (tpl.showPaymentTerms && tpl.paymentTerms) { ... }`
- Header color: replace hardcoded `PRIMARY_BLUE` with `tpl.headerColor`
- Footer text: `if (tpl.footerText) { ... }`

- [ ] **Step 3: Commit**

```bash
git add src/services/pdfService.ts
git commit -m "feat(templates): pdfService now accepts templateSettings to control section visibility"
```

---

### Task 4: TemplateTab Settings UI

**Files:**
- Create: `src/components/Settings/TemplateTab.tsx`
- Modify: `src/pages/Settings.tsx`

- [ ] **Step 1: Create TemplateTab component**

A settings tab with:
- List of templates (cards) with Edit/Delete/Set Default buttons
- "Add Template" button
- Edit form with toggle switches for each `TemplateSettings` field
- Color picker for `headerColor`
- Text fields for `paymentTerms` and `footerText`
- Preview button (optional, can be added later)

Use MUI `Switch`, `TextField`, `IconButton`, `Card`, `Dialog` for edit form.

- [ ] **Step 2: Add TemplateTab to Settings page**

In `src/pages/Settings.tsx`, add a new tab "Templates" / "Mẫu báo giá" that renders `<TemplateTab />`.

- [ ] **Step 3: Commit**

```bash
git add src/components/Settings/TemplateTab.tsx src/pages/Settings.tsx
git commit -m "feat(templates): add TemplateTab settings UI with CRUD"
```

---

### Task 5: Template Picker Dialog + Summary Integration

**Files:**
- Create: `src/components/Dialogs/TemplatePickerDialog.tsx`
- Modify: `src/pages/Summary.tsx`

- [ ] **Step 1: Create TemplatePickerDialog**

Simple dialog that:
- Shows list of templates as radio buttons
- Shows default template pre-selected
- "Export PDF" button triggers PDF generation with selected template
- "Cancel" button closes dialog

- [ ] **Step 2: Modify Summary.tsx**

When user clicks "Save & Export PDF":
1. Open TemplatePickerDialog
2. User picks template
3. Fetch template settings via `getTemplateById()`
4. Pass `templateSettings` to `generateAndSavePdf()`

- [ ] **Step 3: Commit**

```bash
git add src/components/Dialogs/TemplatePickerDialog.tsx src/pages/Summary.tsx
git commit -m "feat(templates): add template picker dialog to Summary page PDF export"
```

---

### Task 6: i18n + Build Verification

**Files:**
- Modify: `src/i18n/locales/en.ts`
- Modify: `src/i18n/locales/vi.ts`

- [ ] **Step 1: Add translation keys**

EN:
```typescript
templates: {
  title: 'Quote Templates',
  addTemplate: 'Add Template',
  editTemplate: 'Edit Template',
  templateName: 'Template Name',
  setDefault: 'Set as Default',
  default: 'Default',
  deleteConfirm: 'Delete this template?',
  pickTemplate: 'Choose Template',
  // Section toggles
  showLogo: 'Show Logo',
  showCompanyInfo: 'Show Company Info',
  showClientAddress: 'Show Client Address',
  showPartThumbnails: 'Show Part Thumbnails',
  showMaterialDetails: 'Show Material Details',
  showUnitPrice: 'Show Unit Price',
  showCuttingCost: 'Show Cutting Cost',
  showPiercingCost: 'Show Piercing Cost',
  showFabricationBreakdown: 'Show Fabrication Breakdown',
  showTax: 'Show Tax',
  showDiscount: 'Show Discount',
  showNotes: 'Show Notes',
  showValidityDays: 'Show Validity',
  showPaymentTerms: 'Show Payment Terms',
  paymentTerms: 'Payment Terms',
  headerColor: 'Header Color',
  footerText: 'Footer Text',
},
```

VI:
```typescript
templates: {
  title: 'Mẫu báo giá',
  addTemplate: 'Thêm mẫu',
  editTemplate: 'Sửa mẫu',
  templateName: 'Tên mẫu',
  setDefault: 'Đặt làm mặc định',
  default: 'Mặc định',
  deleteConfirm: 'Xóa mẫu này?',
  pickTemplate: 'Chọn mẫu báo giá',
  showLogo: 'Hiện logo',
  showCompanyInfo: 'Hiện thông tin công ty',
  showClientAddress: 'Hiện địa chỉ khách',
  showPartThumbnails: 'Hiện hình part',
  showMaterialDetails: 'Hiện chi tiết vật liệu',
  showUnitPrice: 'Hiện đơn giá',
  showCuttingCost: 'Hiện chi phí cắt',
  showPiercingCost: 'Hiện chi phí xuyên',
  showFabricationBreakdown: 'Hiện chi tiết gia công',
  showTax: 'Hiện thuế',
  showDiscount: 'Hiện giảm giá',
  showNotes: 'Hiện ghi chú',
  showValidityDays: 'Hiện hiệu lực',
  showPaymentTerms: 'Hiện điều khoản',
  paymentTerms: 'Điều khoản thanh toán',
  headerColor: 'Màu tiêu đề',
  footerText: 'Chữ cuối trang',
},
```

- [ ] **Step 2: Run build verification**

```bash
npx tsc --noEmit && npm run build
```

- [ ] **Step 3: Commit**

```bash
git add src/i18n/
git commit -m "feat(templates): add i18n translations and verify build"
```

# Upload Page Components

React components cho workflow báo giá từ upload file đến hoàn tất đơn hàng.

## 📦 Components

### FileUpload

Component chính cho drag & drop / select file DXF.

**Props:**
- `onFilesAdded: (files: File[]) => void` - Callback khi user chọn files
- `maxFiles?: number` - Số file tối đa (default: 10)
- `maxSizeMB?: number` - Kích thước file tối đa (default: 10MB)
- `disabled?: boolean` - Disable upload

**Features:**
- ✅ Drag & drop support
- ✅ Click to browse
- ✅ File type validation (.dxf only)
- ✅ File size validation
- ✅ Max files validation
- ✅ Error display with auto-dismiss

**Usage:**
```tsx
import { FileUpload } from '@/components/Upload';

function MyPage() {
  const handleFiles = (files: File[]) => {
    console.log('Files added:', files);
  };

  return <FileUpload onFilesAdded={handleFiles} maxFiles={5} />;
}
```

---

### FileList

Hiển thị danh sách files đã upload với status và quantity control.

**Props:**
- `files: DxfFile[]` - Danh sách files
- `onRemove: (id: string) => void` - Remove file callback
- `onQuantityChange: (id: string, quantity: number) => void` - Thay đổi số lượng
- `disabled?: boolean`

**DxfFile Type:**
```typescript
interface DxfFile {
  id: string;
  file: File;
  name: string;
  size: number;
  material?: { id: string; name: string; thickness: number };
  quantity: number;
  status: 'pending' | 'processing' | 'completed' | 'error';
  errorMessage?: string;
}
```

**Usage:**
```tsx
import { FileList, type DxfFile } from '@/components/Upload';

const files: DxfFile[] = [
  {
    id: '1',
    file: myFile,
    name: 'part1.dxf',
    size: 15000,
    quantity: 5,
    status: 'completed',
  },
];

<FileList
  files={files}
  onRemove={(id) => console.log('Remove:', id)}
  onQuantityChange={(id, qty) => console.log('Update qty:', id, qty)}
/>
```

---

### MaterialSelector

Dropdown selector cho vật liệu và độ dày.

**Props:**
- `materials: Material[]` - Danh sách vật liệu từ workshop
- `selectedMaterialId?: string` - Material ID đang chọn
- `onSelect: (material: Material) => void` - Selection callback
- `disabled?: boolean`

**Features:**
- ✅ Grouped by material grade (CT3, 304, etc.)
- ✅ Shows thickness, density
- ✅ Visual selection indicator
- ✅ Keyboard accessible

**Usage:**
```tsx
import { MaterialSelector } from '@/components/Upload';
import type { Material } from '@/lib/pricing/types';

const materials: Material[] = [
  {
    id: 'mat-1',
    name: 'Thép CT3',
    grade: 'CT3',
    thickness: 3,
    density: 7850,
    pricePerKg: 25000,
  },
];

<MaterialSelector
  materials={materials}
  selectedMaterialId={selectedId}
  onSelect={(material) => console.log('Selected:', material)}
/>
```

---

### StageIndicator

Progress indicator cho 6-stage workflow.

**Props:**
- `currentStage: QuoteStage`

**Stages:**
1. `upload` - Tải file DXF
2. `configure` - Chọn vật liệu & số lượng
3. `processing` - Tính toán tối ưu (WASM nesting)
4. `result` - Xem báo giá
5. `submit` - Nhập thông tin liên hệ
6. `confirmation` - Hoàn tất

**Usage:**
```tsx
import { StageIndicator, type QuoteStage } from '@/components/Upload';

const [stage, setStage] = useState<QuoteStage>('upload');

<StageIndicator currentStage={stage} />
```

---

### CustomerForm

Form nhập thông tin khách hàng với referral code validation.

**Props:**
- `onSubmit: (data: CustomerFormData) => void` - Submit callback
- `onValidateReferral?: (code: string) => Promise<ValidationResult>` - Referral validation
- `disabled?: boolean`

**CustomerFormData Type:**
```typescript
interface CustomerFormData {
  name: string;
  phone: string;
  notes?: string;
  referralCode?: string;
}
```

**Features:**
- ✅ Name validation (2-100 chars)
- ✅ Phone validation (Vietnamese format: 0XXXXXXXXX)
- ✅ Referral code validation with real-time check
- ✅ Notes (max 500 chars)
- ✅ Form-level error handling
- ✅ Zod schema validation

**Usage:**
```tsx
import { CustomerForm, type CustomerFormData } from '@/components/Upload';

const handleSubmit = (data: CustomerFormData) => {
  console.log('Customer:', data);
};

const validateReferral = async (code: string) => {
  const response = await fetch('/api/referral/validate', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  return response.json();
};

<CustomerForm
  onSubmit={handleSubmit}
  onValidateReferral={validateReferral}
/>
```

---

## 🎨 Styling

All components use **Tailwind CSS** with consistent design system:

- **Colors**: Blue (primary), Gray (neutral), Red (error), Green (success)
- **Spacing**: Consistent padding/margins using Tailwind scale
- **Transitions**: Smooth 200-300ms transitions
- **Focus states**: Blue ring on focus (accessibility)
- **Disabled states**: 50% opacity + cursor-not-allowed

---

## 🔗 Integration Example

See [src/app/quote/page.tsx](../../app/quote/page.tsx) for complete integration with Zustand store.

```tsx
import {
  FileUpload,
  FileList,
  MaterialSelector,
  StageIndicator,
  CustomerForm,
} from '@/components/Upload';
import { useQuoteStore } from '@/stores/quoteStore';

export default function QuotePage() {
  const {
    currentStage,
    files,
    addFiles,
    removeFile,
    setFileQuantity,
  } = useQuoteStore();

  return (
    <div>
      <StageIndicator currentStage={currentStage} />

      {currentStage === 'upload' && (
        <>
          <FileUpload onFilesAdded={addFiles} />
          <FileList
            files={files}
            onRemove={removeFile}
            onQuantityChange={setFileQuantity}
          />
        </>
      )}

      {/* Other stages... */}
    </div>
  );
}
```

---

## ✅ Testing

Test files created:
- Unit tests for validation logic
- Integration tests with React Testing Library

Run tests:
```bash
npm test
```

---

**Status:** ✅ Complete (Week 1+)
**Next:** Connect to WASM nesting engine & implement result preview

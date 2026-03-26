# Zustand Stores

State management for the web app using [Zustand](https://github.com/pmndrs/zustand).

## 📖 Overview

Lightweight state management without boilerplate. No providers, no context, just hooks.

## 🗂️ Stores

### quoteStore.ts

Main store for quote workflow state.

**Usage:**

```typescript
import { useQuoteStore } from '@/stores/quoteStore';

function UploadPage() {
  const { files, addFiles, nextStage } = useQuoteStore();

  const handleUpload = async (fileList: FileList) => {
    await addFiles(Array.from(fileList));
    nextStage(); // Move to 'configure' stage
  };

  return (
    <div>
      <p>Files uploaded: {files.length}</p>
      {/* Upload UI */}
    </div>
  );
}
```

**State:**
- `currentStage`: Current workflow stage
- `files`: Uploaded DXF files
- `workshopSettings`: Workshop configuration
- `nestingResult`: WASM nesting output
- `quoteSummary`: Pricing calculation
- `customerName`, `customerPhone`: Customer info
- `referralCode`, `referralDiscount`: Referral system

**Actions:**
- `setStage()`, `nextStage()`, `previousStage()`: Navigate stages
- `addFiles()`, `removeFile()`, `updateFile()`: Manage files
- `setFileMaterial()`, `setFileQuantity()`: Configure files
- `validateReferralCode()`: Check referral code
- `submitOrder()`: Create order
- `reset()`: Clear all state

## 🔄 Quote Workflow Stages

```
upload
  ↓ addFiles()
configure
  ↓ setFileMaterial(), setFileQuantity()
processing
  ↓ WASM nesting (external)
result
  ↓ setNestingResult(), setQuoteSummary()
submit
  ↓ setCustomerInfo(), submitOrder()
confirmation
  ✓ Order created
```

## 💡 Patterns

### Accessing State

```typescript
// In component
const files = useQuoteStore((state) => state.files);
const addFiles = useQuoteStore((state) => state.addFiles);

// Or destructure
const { files, addFiles, isLoading } = useQuoteStore();
```

### Selective Re-rendering

```typescript
// Only re-render when files change
const files = useQuoteStore((state) => state.files);

// Avoid this (re-renders on any state change)
const store = useQuoteStore();
```

### Outside Components

```typescript
// Access store outside React components
import { useQuoteStore } from '@/stores/quoteStore';

const currentStage = useQuoteStore.getState().currentStage;

useQuoteStore.setState({ isLoading: true });
```

## 🧪 Testing

```typescript
import { useQuoteStore } from '@/stores/quoteStore';

describe('quoteStore', () => {
  beforeEach(() => {
    useQuoteStore.getState().reset();
  });

  it('should add files', async () => {
    const mockFile = new File(['content'], 'test.dxf');
    await useQuoteStore.getState().addFiles([mockFile]);

    const files = useQuoteStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('test.dxf');
  });
});
```

## 📚 References

- [Zustand Docs](https://github.com/pmndrs/zustand)
- [Zustand Best Practices](https://github.com/pmndrs/zustand/wiki/Best-Practices)

---

**Status:** ✅ Complete (Week 1)
**Next:** Integration with pages & components

# CAD Editor Improvement Plan

## Implementation Status

| Phase | Description | Status |
|-------|-------------|--------|
| Phase 1 | Fix Core Detection Algorithm | ✅ COMPLETED |
| Phase 2 | Multi-part Error Tracking | ✅ COMPLETED |
| Phase 3 | Fix Save Logic | ✅ COMPLETED |
| Phase 4 | Re-enable & Integrate | ✅ COMPLETED |
| Phase 5 | Testing & Polish | 🔄 IN PROGRESS |

**Last Updated:** 2025-12-16

### Files Modified:
- `src/services/dxfValidationService.ts` - Adaptive tolerance + multi-check algorithm
- `src/lib/dxf-editor/geometry/gapDetector.ts` - Improved gap detection
- `src/lib/dxf-converter/types.ts` - New types for part validation
- `src/lib/dxf-converter/partValidator.ts` - NEW: Per-part validation
- `src/lib/dxf-converter/multiPartDetector.ts` - Integration with validation
- `src/lib/dxf-converter/index.ts` - Exports for new functions
- `src/lib/dxf-editor/types.ts` - Updated PartIsolationInfo
- `src/lib/dxf-editor/store.ts` - Re-enabled error detection
- `src/components/dxf-editor/DxfRepairDialog.tsx` - Entity ID based save
- `src/components/FileList/FileListGrid.tsx` - Pass originalEntityIds
- `src/services/dxfPartSplitterService.ts` - Include originalEntityIds
- `src/types/quote.ts` - Added originalEntityIds to DxfFile

---

## Muc luc
1. [Tong quan van de](#1-tong-quan-van-de)
2. [Phan tich nguyen nhan](#2-phan-tich-nguyen-nhan)
3. [Giai phap de xuat](#3-giai-phap-de-xuat)
4. [Ke hoach thuc thi](#4-ke-hoach-thuc-thi)
5. [Chi tiet tung Phase](#5-chi-tiet-tung-phase)
6. [Testing & Validation](#6-testing--validation)
7. [Rollback Plan](#7-rollback-plan)

---

## 1. Tong quan van de

### 1.1 Muc tieu chinh
Khi upload file DXF co bien dang khong kin:
- [x] Detect duoc file loi
- [x] Neu file gom nhieu part -> detect duoc part nao loi
- [x] Khi nhan Edit -> mo CAD editor de sua part loi do
- [x] Khi luu -> luu de chinh part do/file do, KHONG tao file moi

### 1.2 Bugs hien tai

| Bug ID | Mo ta | File lien quan | Muc do |
|--------|-------|----------------|--------|
| BUG-001 | Error detection bi DISABLED do false positives | `store.ts:21-24` | Critical |
| BUG-002 | Auto-fix bi DISABLED | `store.ts:494-509` | Critical |
| BUG-003 | Multi-part detector bo qua open contours | `multiPartDetector.ts:86-106` | High |
| BUG-004 | Save logic dung bbox gay mat du lieu | `DxfRepairDialog.tsx:215-305` | High |
| BUG-005 | Tolerance cung 0.001mm gay false positives | `dxfValidationService.ts:58` | High |

---

## 2. Phan tich nguyen nhan

### 2.1 BUG-001 & BUG-005: False Positives trong Error Detection

**Van de:**
```typescript
// dxfValidationService.ts:58
if (gap > 0.001) {  // Tolerance cung 0.001mm
  issues.push({...});
}
```

**Nguyen nhan:**
- Tolerance 0.001mm qua nho cho nhieu file DXF thuc te
- Khong tinh toan relative tolerance theo kich thuoc model
- Khong kiem tra DXF closed flag (group code 70)

**Hau qua:**
- Phat hien sai cac contour hop le la "open"
- Developer da phai disable toan bo error detection

### 2.2 BUG-003: Multi-part bo qua Open Contours

**Van de:**
```typescript
// multiPartDetector.ts:88-94
if (contours[i].closed) {
  closedIndices.push(i);
} else {
  warnings.push(`Contour ${i} is not closed - skipped`);  // Chi warn, khong track!
}
```

**Nguyen nhan:**
- Open contours bi skip hoan toan
- Khong co co che track loi theo tung part
- `DetectedPart` interface khong co field `errors`

**Hau qua:**
- Khong biet part nao bi loi
- Khong the hien thi UI cho user biet can sua part nao

### 2.3 BUG-004: Save Logic sai

**Van de:**
```typescript
// DxfRepairDialog.tsx:232-234
const originalPartEntityIds = new Set(
  allOriginalEntities
    .filter(entity => isEntityInPartBoundingBox(entity, partIsolation.boundingBox))
    .map(entity => entity.id)
);
```

**Nguyen nhan:**
- Dung bounding box de xac dinh entity thuoc part nao
- Bbox co the overlap giua cac part
- Entities moi duoc tao khong co trong original

**Hau qua:**
- Entity co the bi trung lap
- Entity co the bi mat
- File DXF sau khi save co the bi hong

---

## 3. Giai phap de xuat

### 3.1 Giai phap cho False Positives (BUG-001, BUG-005)

**Approach: Adaptive Tolerance + Multi-check**

```typescript
interface OpenContourCheck {
  // Check 1: DXF closed flag
  hasDxfClosedFlag: boolean;

  // Check 2: Absolute gap distance
  absoluteGap: number;
  absoluteTolerance: number;

  // Check 3: Relative gap (gap / perimeter)
  relativeGap: number;
  relativeTolerance: number;  // 0.1% = 0.001

  // Final decision
  isOpen: boolean;
}

function isContourOpen(contour: Contour, modelBbox: BoundingBox): OpenContourCheck {
  // Tinh adaptive tolerance dua tren model size
  const modelSize = Math.max(modelBbox.width, modelBbox.height);
  const absoluteTolerance = Math.max(0.01, modelSize * 1e-4);  // 0.01% cua model size

  // Check 1: DXF flag
  if (contour.metadata?.closed === true) {
    return { isOpen: false, ... };
  }

  // Check 2 & 3: Distance checks
  const gap = distance(contour.firstPoint, contour.lastPoint);
  const perimeter = contour.totalLength;
  const relativeGap = gap / perimeter;

  // Chi flag la open neu CA HAI dieu kien:
  const isOpen = gap > absoluteTolerance && relativeGap > 0.001;

  return { isOpen, absoluteGap: gap, relativeGap, ... };
}
```

### 3.2 Giai phap cho Multi-part Error Tracking (BUG-003)

**Approach: Extend DetectedPart interface**

```typescript
// types.ts - Update DetectedPart
interface DetectedPart {
  id: number;
  exterior: PointTuple[];
  holes: PointTuple[][];
  internalLines: InternalLine[];
  boundingBox: BoundingBox;
  sourceContourIndices: number[];
  originalEntityIds?: string[];

  // NEW FIELDS
  validationStatus: 'valid' | 'has_errors' | 'unchecked';
  errors: PartError[];
  openContours: OpenContourInfo[];
}

interface PartError {
  id: string;
  type: 'OPEN_CONTOUR' | 'SELF_INTERSECTING' | 'DUPLICATE' | 'ZERO_LENGTH';
  severity: 'error' | 'warning';
  message: string;
  contourIndex?: number;
  entityIds: string[];
  autoFixable: boolean;
  fixSuggestion?: string;
}

interface OpenContourInfo {
  contourIndex: number;
  gapStart: Point2D;
  gapEnd: Point2D;
  gapDistance: number;
  canAutoFix: boolean;
}
```

### 3.3 Giai phap cho Save Logic (BUG-004)

**Approach: Entity ID Tracking thay vi Bounding Box**

```typescript
// Cai tien PartIsolationInfo
interface PartIsolationInfo {
  partIndex: number;
  boundingBox: BoundingBox;
  originalEntityIds: string[];  // REQUIRED - track entity IDs
  partId: number;               // NEW - unique part identifier
}

// Save logic moi
async function handleSave(repairedEntities: CADEntity[]) {
  if (!partIsolation) {
    // Normal mode: save all
    await saveAllEntities(repairedEntities);
    return;
  }

  // Part Isolation mode: Replace by ID
  const partEntityIds = new Set(partIsolation.originalEntityIds);

  // 1. Lay entities KHONG thuoc part nay (giu nguyen)
  const unchangedEntities = allOriginalEntities.filter(
    e => !partEntityIds.has(e.id)
  );

  // 2. Lay repaired entities (da sua + moi tao)
  // - Modified: same ID, updated geometry
  // - New: new ID (tu viec ve them)
  // - Deleted: khong co trong repairedEntities

  // 3. Merge va deduplicate
  const finalEntities = new Map<string, CADEntity>();

  // Add unchanged first
  unchangedEntities.forEach(e => finalEntities.set(e.id, e));

  // Add/replace with repaired
  repairedEntities.forEach(e => finalEntities.set(e.id, e));

  // 4. Generate va save
  const dxfContent = generateDxfContent(Array.from(finalEntities.values()));
  await invoke('write_dxf_file', { path: filePath, content: dxfContent });
}
```

---

## 4. Ke hoach thuc thi

### 4.1 Timeline Overview

```
Phase 1: Fix Core Detection (2-3h)
    |
    v
Phase 2: Multi-part Error Tracking (3-4h)
    |
    v
Phase 3: Fix Save Logic (2-3h)
    |
    v
Phase 4: Re-enable & Integrate (1-2h)
    |
    v
Phase 5: Testing & Polish (2-3h)
```

**Tong thoi gian du kien: 10-15 gio**

### 4.2 Phase Dependencies

```
Phase 1 ──┬──> Phase 2 ──┬──> Phase 4
          │              │
          └──> Phase 3 ──┘
                         │
                         v
                     Phase 5
```

- Phase 1 phai xong truoc Phase 2 va 4
- Phase 2 va 3 co the lam song song
- Phase 4 can ca Phase 2 va 3
- Phase 5 la final testing

---

## 5. Chi tiet tung Phase

### Phase 1: Fix Core Detection Algorithm

**Muc tieu:** Sua false positives trong open contour detection

**Files can sua:**

| File | Thay doi |
|------|----------|
| `src/services/dxfValidationService.ts` | Rewrite `checkOpenContours()` |
| `src/lib/dxf-editor/geometry/gapDetector.ts` | Add adaptive tolerance |
| `src/lib/dxf-converter/types.ts` | Add `OpenContourCheck` interface |

**Buoc thuc hien:**

```
1.1 Tao helper function tinh adaptive tolerance
    File: src/lib/dxf-editor/geometry/geometryUtils.ts

    export function calculateAdaptiveTolerance(
      bbox: BoundingBox,
      minTolerance: number = 0.01
    ): number {
      const modelSize = Math.max(bbox.width, bbox.height);
      return Math.max(minTolerance, modelSize * 1e-4);
    }

1.2 Update checkOpenContours trong dxfValidationService.ts
    - Them parameter modelBbox
    - Su dung adaptive tolerance
    - Check DXF closed flag truoc
    - Tinh relative gap

1.3 Update detectGaps trong gapDetector.ts
    - Truyen model bounds vao
    - Su dung adaptive tolerance
    - Giam searchRadius multiplier tu 20x xuong 10x

1.4 Test voi sample files
    - Rectangle (should be valid)
    - Hexagon (should be valid)
    - Actual open contour (should detect)
```

**Code thay doi cu the:**

```typescript
// dxfValidationService.ts - BEFORE
function checkOpenContours(entities: DxfEntity[]): ValidationIssue[] {
  // ...
  if (gap > 0.001) {  // Hard-coded tolerance
    issues.push({...});
  }
}

// dxfValidationService.ts - AFTER
function checkOpenContours(
  entities: DxfEntity[],
  modelBbox?: BoundingBox
): ValidationIssue[] {
  const tolerance = modelBbox
    ? calculateAdaptiveTolerance(modelBbox)
    : 0.01;  // Default fallback

  for (const entity of entities) {
    if (entity.type !== 'POLYLINE') continue;

    // Check 1: Trust DXF closed flag
    if (entity.metadata?.closed === true) continue;

    const first = entity.vertices[0];
    const last = entity.vertices[entity.vertices.length - 1];
    const gap = Math.sqrt(
      Math.pow(last.x - first.x, 2) +
      Math.pow(last.y - first.y, 2)
    );

    // Check 2: Calculate perimeter for relative check
    const perimeter = calculatePolylineLength(entity.vertices);
    const relativeGap = perimeter > 0 ? gap / perimeter : 0;

    // Only flag if BOTH conditions met
    if (gap > tolerance && relativeGap > 0.001) {
      issues.push({
        type: 'OPEN_CONTOUR',
        entityIds: [entity.id],
        severity: relativeGap > 0.01 ? 'ERROR' : 'WARNING',
        message: `Open contour: ${gap.toFixed(3)}mm gap (${(relativeGap * 100).toFixed(2)}% of perimeter)`,
        autoFixable: gap <= tolerance * 10,
      });
    }
  }

  return issues;
}
```

---

### Phase 2: Multi-part Error Tracking

**Muc tieu:** Track loi theo tung part, UI hien thi part nao loi

**Files can sua:**

| File | Thay doi |
|------|----------|
| `src/lib/dxf-converter/types.ts` | Extend `DetectedPart` interface |
| `src/lib/dxf-converter/multiPartDetector.ts` | Add error tracking per part |
| `src/lib/dxf-converter/converter.ts` | Pass validation results |

**Buoc thuc hien:**

```
2.1 Update types.ts
    - Them PartError interface
    - Them OpenContourInfo interface
    - Extend DetectedPart voi errors field

2.2 Tao partValidator.ts moi
    File: src/lib/dxf-converter/partValidator.ts

    export function validatePart(part: DetectedPart, contours: Contour[]): PartError[] {
      const errors: PartError[] = [];

      // Check open contours trong part nay
      for (const contourIdx of part.sourceContourIndices) {
        const contour = contours[contourIdx];
        if (!contour.closed) {
          errors.push({
            type: 'OPEN_CONTOUR',
            contourIndex: contourIdx,
            ...
          });
        }
      }

      return errors;
    }

2.3 Update multiPartDetector.ts
    - Khong skip open contours, track chung
    - Goi validatePart() cho moi part
    - Set validationStatus cho moi part

2.4 Update UI components
    - FileListGrid: hien thi icon loi cho part
    - PartThumbnail: highlight part loi
    - Them tooltip hien thi loi chi tiet
```

**Code thay doi cu the:**

```typescript
// multiPartDetector.ts - BEFORE
for (let i = 0; i < contours.length; i++) {
  if (contours[i].closed) {
    closedIndices.push(i);
  } else {
    warnings.push(`Contour ${i} is not closed - skipped`);
  }
}

// multiPartDetector.ts - AFTER
const closedIndices: number[] = [];
const openContourIndices: number[] = [];

for (let i = 0; i < contours.length; i++) {
  if (contours[i].closed) {
    closedIndices.push(i);
  } else {
    openContourIndices.push(i);
    warnings.push(`Contour ${i} is not closed - will be tracked for repair`);
  }
}

// After detecting parts, validate each
for (const part of parts) {
  const errors = validatePart(part, contours, openContourIndices);
  part.errors = errors;
  part.validationStatus = errors.length > 0 ? 'has_errors' : 'valid';

  // Track open contours that belong to this part (by proximity)
  part.openContours = findOpenContoursForPart(part, contours, openContourIndices);
}
```

---

### Phase 3: Fix Save Logic

**Muc tieu:** Luu de dung part, khong mat du lieu

**Files can sua:**

| File | Thay doi |
|------|----------|
| `src/lib/dxf-editor/types.ts` | Update `PartIsolationInfo` |
| `src/components/dxf-editor/DxfRepairDialog.tsx` | Rewrite `handleSave()` |
| `src/lib/dxf-editor/utils/dxfConverter.ts` | Add entity deduplication |

**Buoc thuc hien:**

```
3.1 Update PartIsolationInfo interface
    - Them originalEntityIds: string[] (required)
    - Them partId: number

3.2 Update noi truyen PartIsolationInfo
    - FileListGrid hoac PartViewer phai pass originalEntityIds

3.3 Rewrite handleSave() trong DxfRepairDialog.tsx
    - Su dung entity ID thay vi bbox
    - Implement proper merge logic
    - Add deduplication

3.4 Add backup mechanism
    - Truoc khi save, tao backup cua file goc
    - Neu save fail, restore tu backup
```

**Code thay doi cu the:**

```typescript
// DxfRepairDialog.tsx - handleSave() REWRITE
const handleSave = useCallback(async (repairedEntities: CADEntity[]) => {
  if (!filePath) return;

  try {
    let entitiesToSave: CADEntity[];

    if (partIsolation && partIsolation.originalEntityIds) {
      // === PART ISOLATION MODE ===
      const partEntityIds = new Set(partIsolation.originalEntityIds);

      // Step 1: Get entities NOT in this part (keep unchanged)
      const unchangedEntities = allOriginalEntities.filter(
        entity => !partEntityIds.has(entity.id)
      );

      // Step 2: Create final entity map (for deduplication)
      const finalEntities = new Map<string, CADEntity>();

      // Add unchanged entities first
      for (const entity of unchangedEntities) {
        finalEntities.set(entity.id, entity);
      }

      // Add/replace with repaired entities
      for (const entity of repairedEntities) {
        finalEntities.set(entity.id, entity);
      }

      entitiesToSave = Array.from(finalEntities.values());

      console.log('Part Isolation Save:', {
        originalTotal: allOriginalEntities.length,
        partEntityCount: partEntityIds.size,
        unchangedCount: unchangedEntities.length,
        repairedCount: repairedEntities.length,
        finalCount: entitiesToSave.length,
      });
    } else {
      // === NORMAL MODE ===
      entitiesToSave = repairedEntities;
    }

    // Generate and save
    const dxfContent = generateDxfContent(entitiesToSave);
    await invoke('write_dxf_file', { path: filePath, content: dxfContent });

    // Success callbacks
    onSave?.(filePath);
    onSaveComplete?.(filePath, partIsolation?.partIndex);
    onClose();

  } catch (err) {
    console.error('Failed to save DXF file:', err);
    setError(err instanceof Error ? err.message : 'Failed to save DXF file');
  }
}, [filePath, onSave, onSaveComplete, onClose, partIsolation, allOriginalEntities]);
```

---

### Phase 4: Re-enable & Integrate

**Muc tieu:** Enable lai error detection va auto-fix

**Files can sua:**

| File | Thay doi |
|------|----------|
| `src/lib/dxf-editor/store.ts` | Uncomment va update error detection |
| `src/lib/dxf-editor/autofix/index.ts` | Enable auto-fix functions |
| `src/components/dxf-editor/DxfRepairEditor.tsx` | Connect error display |

**Buoc thuc hien:**

```
4.1 Update store.ts
    - Uncomment imports cho errorDetector, autofix
    - Update runErrorDetection() su dung adaptive tolerance
    - Enable fixSingleError(), fixErrorsByType(), fixAllAutoFixable()

4.2 Update DxfRepairEditor.tsx
    - Hien thi error list
    - Add "Fix" button cho tung error
    - Add "Fix All" button

4.3 Add error highlighting trong EditorCanvas
    - Highlight entities co loi bang mau do
    - Hien thi gap location bang marker

4.4 Integration testing
    - Test error detection khong con false positives
    - Test auto-fix hoat dong dung
    - Test UI hien thi loi chinh xac
```

**Code thay doi cu the:**

```typescript
// store.ts - BEFORE
runErrorDetection: () => {
  // Do nothing - error detection is disabled
}

// store.ts - AFTER
runErrorDetection: () => {
  const { entities, settings } = get();
  if (!settings.autoDetectErrors) return;

  const entityArray = Array.from(entities.values());
  if (entityArray.length === 0) {
    set({ errors: [] });
    return;
  }

  // Calculate adaptive tolerance
  const bounds = getEntitiesBounds(entities);
  const modelSize = bounds
    ? Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
    : 100;
  const adaptiveTolerance = Math.max(settings.gapTolerance, modelSize * 1e-4);

  // Run detection with adaptive tolerance
  const errors = detectAllErrors(entityArray, adaptiveTolerance);
  set({ errors });
}
```

---

### Phase 5: Testing & Polish

**Muc tieu:** Dam bao tat ca hoat dong on dinh

**Test cases:**

| Test ID | Mo ta | Expected Result |
|---------|-------|-----------------|
| T-001 | Upload valid rectangle DXF | No errors detected |
| T-002 | Upload valid hexagon DXF | No errors detected |
| T-003 | Upload DXF with 1mm gap | Error detected, auto-fixable |
| T-004 | Upload DXF with 10mm gap | Error detected, manual fix needed |
| T-005 | Upload multi-part DXF, 1 part has error | Only that part flagged |
| T-006 | Edit and save single part | Only that part updated |
| T-007 | Add new entity to part, save | New entity saved correctly |
| T-008 | Delete entity from part, save | Entity removed correctly |
| T-009 | Auto-fix small gap | Gap closed correctly |
| T-010 | Undo after auto-fix | Gap restored |

**Sample DXF files can tao:**

```
test_files/
  valid_rectangle.dxf      - 4 lines forming closed rectangle
  valid_hexagon.dxf        - 6 lines forming closed hexagon
  open_small_gap.dxf       - Rectangle with 0.5mm gap
  open_large_gap.dxf       - Rectangle with 15mm gap
  multi_part_valid.dxf     - 3 separate valid parts
  multi_part_one_error.dxf - 3 parts, 1 has open contour
```

---

## 6. Testing & Validation

### 6.1 Unit Tests

```typescript
// __tests__/gapDetector.test.ts
describe('Gap Detection with Adaptive Tolerance', () => {
  it('should not detect valid rectangle as open', () => {
    const rectangle = createRectangle(100, 50);  // 100x50mm
    const errors = detectGaps(rectangle.entities, 0.01);
    expect(errors).toHaveLength(0);
  });

  it('should detect 1mm gap in 100mm rectangle', () => {
    const openRect = createOpenRectangle(100, 50, 1);  // 1mm gap
    const errors = detectGaps(openRect.entities, 0.01);
    expect(errors).toHaveLength(1);
    expect(errors[0].autoFixable).toBe(true);
  });

  it('should use relative tolerance for small shapes', () => {
    const smallRect = createRectangle(1, 1);  // 1x1mm
    const errors = detectGaps(smallRect.entities, 0.01);
    expect(errors).toHaveLength(0);  // 0.001mm natural gap should be ignored
  });
});
```

### 6.2 Integration Tests

```typescript
// __tests__/multiPartSave.test.ts
describe('Multi-part Save', () => {
  it('should only update edited part', async () => {
    const original = await loadDxf('multi_part.dxf');
    const part1Entities = getPartEntities(original, 0);

    // Edit part 1
    const edited = modifyEntities(part1Entities);

    // Save
    await savePart(edited, original, { partIndex: 0 });

    // Verify
    const saved = await loadDxf('multi_part.dxf');
    expect(getPartEntities(saved, 0)).toEqual(edited);
    expect(getPartEntities(saved, 1)).toEqual(getPartEntities(original, 1));
    expect(getPartEntities(saved, 2)).toEqual(getPartEntities(original, 2));
  });
});
```

### 6.3 Manual Testing Checklist

- [ ] Upload valid DXF -> No false positive errors
- [ ] Upload open contour DXF -> Error detected with correct location
- [ ] Click on error -> Editor zooms to error location
- [ ] Auto-fix small gap -> Contour becomes closed
- [ ] Edit part in multi-part file -> Only that part changes
- [ ] Add new line to close gap -> Save works correctly
- [ ] Undo/redo works after any operation
- [ ] Cancel edit -> No changes saved

---

## 7. Rollback Plan

### 7.1 Git Strategy

```bash
# Tao branch moi cho moi phase
git checkout -b feature/cad-editor-phase1-detection
git checkout -b feature/cad-editor-phase2-multipart
git checkout -b feature/cad-editor-phase3-save
git checkout -b feature/cad-editor-phase4-integration

# Merge tung phase sau khi test
git checkout main
git merge feature/cad-editor-phase1-detection
# Test...
git merge feature/cad-editor-phase2-multipart
# Test...
```

### 7.2 Rollback neu co van de

```bash
# Neu Phase 4 co loi, rollback ve Phase 3
git revert HEAD

# Neu can rollback nhieu commits
git reset --hard <commit-before-phase4>

# Backup file quan trong truoc khi test
cp src/lib/dxf-editor/store.ts src/lib/dxf-editor/store.ts.backup
```

### 7.3 Feature Flag (Optional)

```typescript
// config.ts
export const FEATURE_FLAGS = {
  ENABLE_NEW_ERROR_DETECTION: false,  // Set true sau khi test
  ENABLE_AUTO_FIX: false,
  ENABLE_PART_ERROR_TRACKING: false,
};

// store.ts
runErrorDetection: () => {
  if (!FEATURE_FLAGS.ENABLE_NEW_ERROR_DETECTION) {
    return;  // Old behavior
  }
  // New behavior
}
```

---

## Appendix A: File Change Summary

| File | Phase | Change Type | LOC Est. |
|------|-------|-------------|----------|
| `src/services/dxfValidationService.ts` | 1 | Modify | +50, -20 |
| `src/lib/dxf-editor/geometry/gapDetector.ts` | 1 | Modify | +30, -10 |
| `src/lib/dxf-editor/geometry/geometryUtils.ts` | 1 | Add | +20 |
| `src/lib/dxf-converter/types.ts` | 2 | Add | +40 |
| `src/lib/dxf-converter/partValidator.ts` | 2 | New file | +100 |
| `src/lib/dxf-converter/multiPartDetector.ts` | 2 | Modify | +60, -20 |
| `src/lib/dxf-editor/types.ts` | 3 | Modify | +10 |
| `src/components/dxf-editor/DxfRepairDialog.tsx` | 3 | Modify | +40, -50 |
| `src/lib/dxf-editor/store.ts` | 4 | Modify | +30, -20 |
| `src/components/dxf-editor/DxfRepairEditor.tsx` | 4 | Modify | +50 |

**Total estimated changes: ~450 LOC**

---

## Appendix B: Dependencies

Khong can them dependency moi. Project da co:
- RBush (spatial indexing)
- UUID (ID generation)
- Zustand (state management)
- dxf-parser (DXF reading)
- Custom dxf-writer (DXF writing)

---

*Document created: 2024-12-16*
*Last updated: 2024-12-16*
*Author: Claude Code Assistant*

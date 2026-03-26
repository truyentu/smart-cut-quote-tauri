# Line Classification Implementation Guide
## Smart Cut Quote - Internal Lines Detection & Filtering

**Version**: 1.0  
**Date**: December 2024  
**Purpose**: Hướng dẫn step-by-step implement tính năng phát hiện và phân loại các loại đường trong DXF

---

## Mục Lục

1. [Tổng Quan Vấn Đề](#1-tổng-quan-vấn-đề)
2. [Giải Pháp 2 Phase](#2-giải-pháp-2-phase)
3. [Phase 1: Hide Internal Lines](#3-phase-1-hide-internal-lines)
4. [Phase 2: Auto Classification](#4-phase-2-auto-classification)
5. [UI Components](#5-ui-components)
6. [Integration](#6-integration)
7. [Test Cases](#7-test-cases)

---

## 1. Tổng Quan Vấn Đề

### 1.1 Vấn Đề

Khi SolidWorks export DXF từ 3D/sketch, file thường chứa các đường phụ:

```
┌────────────────────────────────────┐
│  ╲                            ╱    │  ← Đường chéo X (construction)
│    ╲                        ╱      │
│      ╲        ✱           ╱        │  ← Điểm tâm
│        ╲                ╱          │
│          ╲            ╱            │
│            ╲        ╱              │
│  ───────────╲────╱─────────────   │  ← Centerline
│            ╱        ╲              │
│          ╱            ╲            │
│        ╱                ╲          │
│      ╱                    ╲        │
│    ╱                        ╲      │
│  ╱                            ╲    │
└────────────────────────────────────┘
   ↑ Outline (contour thật - cần giữ)
```

### 1.2 Các Loại Đường Cần Phân Biệt

| Loại | Mô tả | Xử lý |
|------|-------|-------|
| **Contour/Outline** | Đường viền cắt thật | ✅ Giữ lại |
| **Bend Line** | Đường chấn (gấp kim loại) | ✅ Giữ lại (hiển thị khác) |
| **Centerline** | Đường tâm | ❌ Ẩn/Xóa |
| **Construction** | Đường dựng hình (X chéo) | ❌ Ẩn/Xóa |

### 1.3 Đặc Điểm Phân Biệt

| Đặc điểm | Contour | Bend Line | Centerline | Construction |
|----------|---------|-----------|------------|--------------|
| Tạo thành vòng kín | ✅ Có | ❌ Không | ❌ Không | ❌ Không |
| 2 đầu trên viền | - | ✅ Có | ❌ Không | ❌ Không |
| Vượt ra ngoài bbox | ❌ Không | ❌ Không | ✅ Có | ❌ Không |
| Đi qua tâm | - | Đôi khi | ✅ Có | ❌ Không |
| Độ dài / diagonal | - | 30-90% | > 100% | < 15% |

---

## 2. Giải Pháp 2 Phase

### Phase 1: Quick Solution (1-2 ngày)
- Thêm nút **"Hide Internal Lines"**
- Logic đơn giản: Ẩn tất cả lines **không thuộc closed contour**
- User toggle on/off

### Phase 2: Full Solution (3-5 ngày)
- Auto-classification với confidence score
- Hiển thị màu sắc khác nhau cho từng loại
- User có thể click để thay đổi classification
- Toolbar để filter theo loại

---

## 3. Phase 1: Hide Internal Lines

### 3.1 Concept

```
┌─────────────────────────────────────────────────────────┐
│                                                          │
│   [x] Hide internal lines                               │
│                                                          │
│   ┌──────────────┐        ┌──────────────┐             │
│   │              │        │              │             │
│   │   Part 1     │        │   Part 1     │             │
│   │   (with X)   │   →    │   (clean)    │             │
│   │              │        │              │             │
│   └──────────────┘        └──────────────┘             │
│                                                          │
│        Before                    After                   │
└─────────────────────────────────────────────────────────┘
```

### 3.2 Files Cần Tạo/Sửa

```
src/lib/dxf-converter/
├── lineClassifier.ts        # (MỚI) Core classification logic
├── types.ts                 # (SỬA) Thêm types mới
└── ...

src/components/              # (Tùy cấu trúc project)
├── DxfViewer.tsx           # (SỬA) Thêm toggle button
└── ...
```

### 3.3 Step 1: Thêm Types (types.ts)

```typescript
// ============================================
// LINE CLASSIFICATION TYPES
// ============================================

/**
 * Loại đường trong DXF
 */
export type LineType = 
  | 'contour'      // Đường viền cắt
  | 'bend'         // Đường chấn
  | 'centerline'   // Đường tâm
  | 'construction' // Đường dựng hình
  | 'unknown';     // Chưa xác định

/**
 * Entity đã được phân loại
 */
export interface ClassifiedEntity {
  /** ID unique */
  id: string;
  /** Entity gốc từ DXF */
  entity: DxfEntity;
  /** Loại đường */
  lineType: LineType;
  /** Độ tin cậy (0-1) */
  confidence: number;
  /** Nguồn classification */
  source: 'layer' | 'linetype' | 'geometry' | 'manual';
  /** Có thuộc closed contour không */
  isPartOfContour: boolean;
  /** Có nên hiển thị không */
  visible: boolean;
}

/**
 * Options cho line classification
 */
export interface LineClassificationOptions {
  /** Tolerance để check point on boundary */
  boundaryTolerance: number;
  /** Threshold cho construction lines (% of diagonal) */
  constructionThreshold: number;
  /** Threshold cho centerline extension (% of bbox) */
  centerlineExtensionThreshold: number;
}

/**
 * Result của classification
 */
export interface ClassificationResult {
  /** Tất cả entities đã classified */
  entities: ClassifiedEntity[];
  /** Thống kê */
  stats: {
    total: number;
    contour: number;
    bend: number;
    centerline: number;
    construction: number;
    unknown: number;
  };
  /** Warnings */
  warnings: string[];
}
```

### 3.4 Step 2: Tạo Line Classifier (lineClassifier.ts)

```typescript
import type {
  DxfEntity,
  PointTuple,
  BoundingBox,
  Contour,
  ClassifiedEntity,
  LineType,
  ClassificationResult,
  LineClassificationOptions
} from './types';
import { pointInPolygon, calculateSignedArea } from './geometryUtils';
import { computeBoundingBox } from './spatialIndex';

// ============================================
// DEFAULT OPTIONS
// ============================================

const DEFAULT_OPTIONS: LineClassificationOptions = {
  boundaryTolerance: 0.1,           // 0.1mm
  constructionThreshold: 0.15,       // 15% of diagonal
  centerlineExtensionThreshold: 0.05 // 5% extension beyond bbox
};

// ============================================
// MAIN CLASSIFIER CLASS
// ============================================

export class LineClassifier {
  private options: LineClassificationOptions;

  constructor(options: Partial<LineClassificationOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * Phase 1: Simple classification - chỉ detect contour vs non-contour
   * 
   * @param entities - Tất cả entities từ DXF
   * @param contours - Closed contours đã detect được
   * @param polygons - Polygons tương ứng với contours
   */
  classifySimple(
    entities: DxfEntity[],
    contours: Contour[],
    polygons: PointTuple[][]
  ): ClassificationResult {
    const warnings: string[] = [];
    
    // Tạo Set chứa entity IDs thuộc closed contours
    const contourEntityIds = new Set<string>();
    
    for (const contour of contours) {
      if (contour.closed) {
        for (const entity of contour.entities) {
          // Tạo ID từ entity (có thể dùng handle nếu có)
          const entityId = this.getEntityId(entity);
          contourEntityIds.add(entityId);
        }
      }
    }

    // Classify từng entity
    const classifiedEntities: ClassifiedEntity[] = entities.map((entity, index) => {
      const entityId = this.getEntityId(entity, index);
      const isPartOfContour = contourEntityIds.has(entityId);

      return {
        id: entityId,
        entity,
        lineType: isPartOfContour ? 'contour' : 'unknown',
        confidence: isPartOfContour ? 1.0 : 0.5,
        source: 'geometry',
        isPartOfContour,
        visible: true // Mặc định hiển thị tất cả
      };
    });

    // Tính stats
    const stats = this.calculateStats(classifiedEntities);

    return {
      entities: classifiedEntities,
      stats,
      warnings
    };
  }

  /**
   * Tạo unique ID cho entity
   */
  private getEntityId(entity: DxfEntity, fallbackIndex?: number): string {
    // Ưu tiên dùng handle nếu có
    if (entity.handle) {
      return `handle-${entity.handle}`;
    }
    // Fallback: dùng type + coordinates
    if (entity.type === 'LINE' && entity.vertices) {
      const v = entity.vertices;
      return `line-${v[0]?.x?.toFixed(2)}-${v[0]?.y?.toFixed(2)}-${v[1]?.x?.toFixed(2)}-${v[1]?.y?.toFixed(2)}`;
    }
    // Last resort: index
    return `entity-${fallbackIndex ?? Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Tính thống kê
   */
  private calculateStats(entities: ClassifiedEntity[]) {
    const stats = {
      total: entities.length,
      contour: 0,
      bend: 0,
      centerline: 0,
      construction: 0,
      unknown: 0
    };

    for (const e of entities) {
      stats[e.lineType]++;
    }

    return stats;
  }

  /**
   * Filter entities để chỉ lấy những cái visible
   */
  static filterVisible(entities: ClassifiedEntity[]): ClassifiedEntity[] {
    return entities.filter(e => e.visible);
  }

  /**
   * Toggle visibility của non-contour entities
   */
  static toggleInternalLines(
    entities: ClassifiedEntity[],
    hide: boolean
  ): ClassifiedEntity[] {
    return entities.map(e => ({
      ...e,
      visible: e.isPartOfContour ? true : !hide
    }));
  }
}

// ============================================
// CONVENIENCE FUNCTIONS
// ============================================

/**
 * Quick function để classify và lọc internal lines
 */
export function classifyAndFilterLines(
  entities: DxfEntity[],
  contours: Contour[],
  polygons: PointTuple[][],
  hideInternal: boolean = false
): ClassifiedEntity[] {
  const classifier = new LineClassifier();
  const result = classifier.classifySimple(entities, contours, polygons);
  
  if (hideInternal) {
    return LineClassifier.toggleInternalLines(result.entities, true);
  }
  
  return result.entities;
}

/**
 * Check if entity là LINE type (không phải polyline, circle, etc.)
 */
export function isLineEntity(entity: DxfEntity): boolean {
  return entity.type === 'LINE';
}

/**
 * Get entities không thuộc contour (internal lines)
 */
export function getInternalLines(classified: ClassifiedEntity[]): ClassifiedEntity[] {
  return classified.filter(e => !e.isPartOfContour);
}

/**
 * Get entities thuộc contour
 */
export function getContourEntities(classified: ClassifiedEntity[]): ClassifiedEntity[] {
  return classified.filter(e => e.isPartOfContour);
}
```

### 3.5 Step 3: Integration với Converter

**Sửa file converter.ts hoặc nơi xử lý DXF:**

```typescript
// THÊM IMPORTS
import { LineClassifier, classifyAndFilterLines } from './lineClassifier';
import type { ClassifiedEntity, ClassificationResult } from './types';

// THÊM VÀO INTERFACE ConversionResult
interface ConversionResult {
  // ... existing fields ...
  
  /** Classification result cho UI */
  classification?: ClassificationResult;
}

// THÊM VÀO INTERFACE DxfConverterOptions
interface DxfConverterOptions {
  // ... existing options ...
  
  /** Enable line classification */
  enableLineClassification?: boolean;
  
  /** Hide internal lines by default */
  hideInternalLines?: boolean;
}

// SỬA FUNCTION convertDxfToJson
async function convertDxfToJson(
  files: DxfFileInput[],
  settings: DxfConverterOptions = {}
): Promise<ConversionResult> {
  const {
    enableLineClassification = true,
    hideInternalLines = false,
    // ... other settings
  } = settings;

  // ... existing code để parse, extract entities, build contours ...

  // SAU KHI có contours và polygons, THÊM:
  let classification: ClassificationResult | undefined;
  
  if (enableLineClassification) {
    const classifier = new LineClassifier();
    classification = classifier.classifySimple(entities, contours, polygons);
    
    if (hideInternalLines) {
      classification.entities = LineClassifier.toggleInternalLines(
        classification.entities,
        true
      );
    }
  }

  return {
    success: true,
    json,
    warnings: allWarnings,
    classification, // THÊM FIELD NÀY
    stats: {
      totalFiles: files.length,
      totalParts: allItems.length,
      // Thêm line stats
      lineStats: classification?.stats
    }
  };
}
```

### 3.6 Step 4: UI Component - Toggle Button

**Tạo hoặc sửa component hiển thị DXF:**

```typescript
// React component example (điều chỉnh theo framework của project)

import React, { useState, useCallback } from 'react';
import { LineClassifier } from '@/lib/dxf-converter/lineClassifier';
import type { ClassifiedEntity } from '@/lib/dxf-converter/types';

interface DxfViewerProps {
  entities: ClassifiedEntity[];
  onEntitiesChange: (entities: ClassifiedEntity[]) => void;
}

export function DxfViewer({ entities, onEntitiesChange }: DxfViewerProps) {
  const [hideInternal, setHideInternal] = useState(false);

  const handleToggleInternal = useCallback(() => {
    const newHideInternal = !hideInternal;
    setHideInternal(newHideInternal);
    
    const updatedEntities = LineClassifier.toggleInternalLines(
      entities,
      newHideInternal
    );
    onEntitiesChange(updatedEntities);
  }, [hideInternal, entities, onEntitiesChange]);

  // Count internal lines
  const internalCount = entities.filter(e => !e.isPartOfContour).length;
  const visibleCount = entities.filter(e => e.visible).length;

  return (
    <div className="dxf-viewer">
      {/* Toolbar */}
      <div className="toolbar">
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={hideInternal}
            onChange={handleToggleInternal}
          />
          <span>Hide internal lines ({internalCount} lines)</span>
        </label>
        
        <span className="stats">
          Showing: {visibleCount} / {entities.length} entities
        </span>
      </div>

      {/* Canvas/SVG rendering */}
      <div className="canvas-container">
        {/* Render only visible entities */}
        {entities.filter(e => e.visible).map(classified => (
          <EntityRenderer
            key={classified.id}
            entity={classified.entity}
            lineType={classified.lineType}
          />
        ))}
      </div>
    </div>
  );
}

// Entity renderer component
function EntityRenderer({ 
  entity, 
  lineType 
}: { 
  entity: DxfEntity; 
  lineType: LineType;
}) {
  // Màu sắc theo loại
  const strokeColor = {
    contour: '#000000',
    bend: '#2196F3',
    centerline: '#9E9E9E',
    construction: '#9E9E9E',
    unknown: '#FF9800'
  }[lineType];

  // Render entity (SVG example)
  if (entity.type === 'LINE' && entity.vertices) {
    const [start, end] = entity.vertices;
    return (
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        stroke={strokeColor}
        strokeWidth={1}
      />
    );
  }

  // Handle other entity types...
  return null;
}
```

### 3.7 Step 5: CSS Styling

```css
/* styles.css hoặc component styles */

.dxf-viewer {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px 16px;
  background: #f5f5f5;
  border-bottom: 1px solid #ddd;
}

.toggle-label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}

.toggle-label input[type="checkbox"] {
  width: 18px;
  height: 18px;
  cursor: pointer;
}

.stats {
  margin-left: auto;
  color: #666;
  font-size: 14px;
}

.canvas-container {
  flex: 1;
  overflow: auto;
  background: #fff;
}

/* Entity styles */
.entity-contour {
  stroke: #000000;
  stroke-width: 1;
}

.entity-internal {
  stroke: #9E9E9E;
  stroke-width: 0.5;
  stroke-dasharray: 4 2;
}

.entity-hidden {
  display: none;
}
```

---

## 4. Phase 2: Auto Classification

### 4.1 Concept

```
┌─────────────────────────────────────────────────────────────────┐
│  Classification View                                             │
│                                                                  │
│  Filter: [✓] Contour [✓] Bend [ ] Centerline [ ] Construction   │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │                                                             │ │
│  │   ████████████████████████████  ← Black: Contour           │ │
│  │   █                          █                              │ │
│  │   █   ══════════════════    █  ← Blue: Bend line           │ │
│  │   █                          █                              │ │
│  │   █   - - - - - - - - - -   █  ← Gray dashed: Centerline   │ │
│  │   █                          █                              │ │
│  │   ████████████████████████████                              │ │
│  │                                                             │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  Click on line to change type | Right-click for options         │
└─────────────────────────────────────────────────────────────────┘
```

### 4.2 Step 1: Extended Classification Logic

**Thêm vào lineClassifier.ts:**

```typescript
// ============================================
// PHASE 2: ADVANCED CLASSIFICATION
// ============================================

export class AdvancedLineClassifier extends LineClassifier {
  
  /**
   * Full classification với geometric analysis
   */
  classifyAdvanced(
    entities: DxfEntity[],
    contours: Contour[],
    polygons: PointTuple[][]
  ): ClassificationResult {
    const warnings: string[] = [];
    
    // Step 1: Tìm outer boundary (polygon lớn nhất)
    const outerBoundary = this.findOuterBoundary(polygons);
    if (!outerBoundary) {
      warnings.push('Could not detect outer boundary');
      return this.classifySimple(entities, contours, polygons);
    }

    const boundaryBbox = computeBoundingBox(outerBoundary);
    const diagonal = this.computeDiagonal(boundaryBbox);
    const centroid = this.computeCentroid(outerBoundary);

    // Step 2: Tạo Set entity IDs thuộc contours
    const contourEntityIds = this.buildContourEntitySet(contours);

    // Step 3: Classify từng entity
    const classifiedEntities: ClassifiedEntity[] = entities.map((entity, index) => {
      const entityId = this.getEntityId(entity, index);
      const isPartOfContour = contourEntityIds.has(entityId);

      // Nếu thuộc contour → contour type
      if (isPartOfContour) {
        return {
          id: entityId,
          entity,
          lineType: 'contour' as LineType,
          confidence: 1.0,
          source: 'geometry' as const,
          isPartOfContour: true,
          visible: true
        };
      }

      // Không thuộc contour → classify theo geometry
      const classification = this.classifyByGeometry(
        entity,
        outerBoundary,
        boundaryBbox,
        diagonal,
        centroid
      );

      return {
        id: entityId,
        entity,
        lineType: classification.type,
        confidence: classification.confidence,
        source: classification.source,
        isPartOfContour: false,
        visible: true
      };
    });

    return {
      entities: classifiedEntities,
      stats: this.calculateStats(classifiedEntities),
      warnings
    };
  }

  /**
   * Classify LINE entity dựa trên geometric analysis
   */
  private classifyByGeometry(
    entity: DxfEntity,
    boundary: PointTuple[],
    bbox: BoundingBox,
    diagonal: number,
    centroid: PointTuple
  ): { type: LineType; confidence: number; source: 'layer' | 'linetype' | 'geometry' } {
    
    // Chỉ xử lý LINE entities
    if (entity.type !== 'LINE' || !entity.vertices || entity.vertices.length < 2) {
      return { type: 'unknown', confidence: 0.3, source: 'geometry' };
    }

    const start: PointTuple = [entity.vertices[0].x, entity.vertices[0].y];
    const end: PointTuple = [entity.vertices[1].x, entity.vertices[1].y];

    // === CHECK 1: Layer name (highest priority) ===
    if (entity.layer) {
      const layerLower = entity.layer.toLowerCase();
      if (layerLower.includes('bend')) {
        return { type: 'bend', confidence: 0.95, source: 'layer' };
      }
      if (layerLower.includes('center') || layerLower.includes('construction')) {
        return { type: 'centerline', confidence: 0.90, source: 'layer' };
      }
    }

    // === CHECK 2: Linetype (second priority) ===
    if (entity.lineType) {
      const linetypeLower = entity.lineType.toLowerCase();
      if (linetypeLower.includes('center') || linetypeLower.includes('phantom')) {
        // Could be bend or centerline - need geometry to decide
        // Continue to geometry analysis
      }
      if (linetypeLower.includes('hidden') || linetypeLower.includes('dashed')) {
        return { type: 'construction', confidence: 0.80, source: 'linetype' };
      }
    }

    // === CHECK 3: Geometric analysis ===
    const scores = {
      bend: 0,
      centerline: 0,
      construction: 0
    };

    // 3a. Check endpoints on boundary
    const startOnBoundary = this.isPointOnBoundary(start, boundary);
    const endOnBoundary = this.isPointOnBoundary(end, boundary);

    if (startOnBoundary && endOnBoundary) {
      scores.bend += 0.35;
    } else if (!startOnBoundary && !endOnBoundary) {
      scores.construction += 0.20;
    }

    // 3b. Check if extends beyond bbox
    const extendsBeyond = this.lineExtendsBeyond(start, end, bbox);
    if (extendsBeyond) {
      scores.centerline += 0.30;
    }

    // 3c. Check proximity to centroid
    const distToCentroid = this.perpendicularDistance(start, end, centroid);
    if (distToCentroid < diagonal * 0.02) {
      scores.centerline += 0.25;
    }

    // 3d. Check line length
    const length = this.lineLength(start, end);
    const lengthRatio = length / diagonal;

    if (lengthRatio < this.options.constructionThreshold) {
      scores.construction += 0.35;
    } else if (lengthRatio > 0.3 && lengthRatio < 0.9) {
      scores.bend += 0.20;
    } else if (lengthRatio > 1.0) {
      scores.centerline += 0.20;
    }

    // 3e. Check if line is axis-aligned (parallel to major edges)
    const isAxisAligned = this.isAxisAligned(start, end, bbox);
    if (isAxisAligned && startOnBoundary && endOnBoundary) {
      scores.bend += 0.15;
    }

    // Find highest score
    const entries = Object.entries(scores) as [LineType, number][];
    entries.sort((a, b) => b[1] - a[1]);

    const [bestType, bestScore] = entries[0];

    // If best score is too low, return unknown
    if (bestScore < 0.3) {
      return { type: 'unknown', confidence: bestScore, source: 'geometry' };
    }

    return { type: bestType, confidence: Math.min(bestScore, 0.85), source: 'geometry' };
  }

  // ============================================
  // HELPER METHODS
  // ============================================

  private findOuterBoundary(polygons: PointTuple[][]): PointTuple[] | null {
    if (polygons.length === 0) return null;
    
    // Tìm polygon có area lớn nhất
    let maxArea = 0;
    let outer: PointTuple[] | null = null;

    for (const polygon of polygons) {
      const area = Math.abs(calculateSignedArea(polygon));
      if (area > maxArea) {
        maxArea = area;
        outer = polygon;
      }
    }

    return outer;
  }

  private buildContourEntitySet(contours: Contour[]): Set<string> {
    const set = new Set<string>();
    for (const contour of contours) {
      if (contour.closed) {
        for (const entity of contour.entities) {
          set.add(this.getEntityId(entity));
        }
      }
    }
    return set;
  }

  private computeDiagonal(bbox: BoundingBox): number {
    const width = bbox.maxX - bbox.minX;
    const height = bbox.maxY - bbox.minY;
    return Math.sqrt(width * width + height * height);
  }

  private computeCentroid(polygon: PointTuple[]): PointTuple {
    let sumX = 0;
    let sumY = 0;
    for (const [x, y] of polygon) {
      sumX += x;
      sumY += y;
    }
    return [sumX / polygon.length, sumY / polygon.length];
  }

  private isPointOnBoundary(point: PointTuple, boundary: PointTuple[]): boolean {
    const tolerance = this.options.boundaryTolerance;
    
    for (let i = 0; i < boundary.length; i++) {
      const p1 = boundary[i];
      const p2 = boundary[(i + 1) % boundary.length];
      
      const dist = this.pointToSegmentDistance(point, p1, p2);
      if (dist < tolerance) {
        return true;
      }
    }
    return false;
  }

  private lineExtendsBeyond(start: PointTuple, end: PointTuple, bbox: BoundingBox): boolean {
    const margin = this.options.centerlineExtensionThreshold * this.computeDiagonal(bbox);
    
    const expandedBbox = {
      minX: bbox.minX - margin,
      minY: bbox.minY - margin,
      maxX: bbox.maxX + margin,
      maxY: bbox.maxY + margin
    };

    // Check if either endpoint is outside expanded bbox
    const startOutside = 
      start[0] < expandedBbox.minX || start[0] > expandedBbox.maxX ||
      start[1] < expandedBbox.minY || start[1] > expandedBbox.maxY;
    
    const endOutside = 
      end[0] < expandedBbox.minX || end[0] > expandedBbox.maxX ||
      end[1] < expandedBbox.minY || end[1] > expandedBbox.maxY;

    return startOutside || endOutside;
  }

  private perpendicularDistance(
    lineStart: PointTuple,
    lineEnd: PointTuple,
    point: PointTuple
  ): number {
    const [x1, y1] = lineStart;
    const [x2, y2] = lineEnd;
    const [px, py] = point;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length === 0) {
      return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
    }

    // Distance from point to infinite line
    const dist = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / length;
    return dist;
  }

  private lineLength(start: PointTuple, end: PointTuple): number {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    return Math.sqrt(dx * dx + dy * dy);
  }

  private isAxisAligned(start: PointTuple, end: PointTuple, bbox: BoundingBox): boolean {
    const dx = Math.abs(end[0] - start[0]);
    const dy = Math.abs(end[1] - start[1]);
    const tolerance = this.options.boundaryTolerance;

    // Horizontal (parallel to X axis)
    if (dy < tolerance) return true;
    
    // Vertical (parallel to Y axis)
    if (dx < tolerance) return true;

    return false;
  }

  private pointToSegmentDistance(
    point: PointTuple,
    segStart: PointTuple,
    segEnd: PointTuple
  ): number {
    const [px, py] = point;
    const [x1, y1] = segStart;
    const [x2, y2] = segEnd;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;

    if (lengthSq === 0) {
      // Segment is a point
      return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
    }

    // Project point onto line
    let t = ((px - x1) * dx + (py - y1) * dy) / lengthSq;
    t = Math.max(0, Math.min(1, t));

    const projX = x1 + t * dx;
    const projY = y1 + t * dy;

    return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
  }
}
```

### 4.3 Step 2: UI Components cho Phase 2

**Filter Toolbar Component:**

```typescript
// FilterToolbar.tsx

import React from 'react';
import type { LineType } from '@/lib/dxf-converter/types';

interface FilterToolbarProps {
  stats: {
    contour: number;
    bend: number;
    centerline: number;
    construction: number;
    unknown: number;
  };
  visibleTypes: Set<LineType>;
  onToggleType: (type: LineType) => void;
  onHideAllInternal: () => void;
  onShowAll: () => void;
}

const LINE_TYPE_CONFIG: Record<LineType, { label: string; color: string }> = {
  contour: { label: 'Contour', color: '#000000' },
  bend: { label: 'Bend Line', color: '#2196F3' },
  centerline: { label: 'Centerline', color: '#9E9E9E' },
  construction: { label: 'Construction', color: '#BDBDBD' },
  unknown: { label: 'Unknown', color: '#FF9800' }
};

export function FilterToolbar({
  stats,
  visibleTypes,
  onToggleType,
  onHideAllInternal,
  onShowAll
}: FilterToolbarProps) {
  return (
    <div className="filter-toolbar">
      <div className="filter-group">
        <span className="filter-label">Show:</span>
        
        {(Object.keys(LINE_TYPE_CONFIG) as LineType[]).map(type => (
          <label key={type} className="filter-checkbox">
            <input
              type="checkbox"
              checked={visibleTypes.has(type)}
              onChange={() => onToggleType(type)}
            />
            <span
              className="color-indicator"
              style={{ backgroundColor: LINE_TYPE_CONFIG[type].color }}
            />
            <span>{LINE_TYPE_CONFIG[type].label}</span>
            <span className="count">({stats[type]})</span>
          </label>
        ))}
      </div>

      <div className="action-buttons">
        <button onClick={onHideAllInternal} className="btn-secondary">
          Hide All Internal
        </button>
        <button onClick={onShowAll} className="btn-secondary">
          Show All
        </button>
      </div>
    </div>
  );
}
```

**Entity Click Handler:**

```typescript
// EntityClickHandler.tsx

import React, { useState, useCallback } from 'react';
import type { ClassifiedEntity, LineType } from '@/lib/dxf-converter/types';

interface EntityClickHandlerProps {
  entity: ClassifiedEntity;
  onChangeType: (entityId: string, newType: LineType) => void;
}

const CYCLE_ORDER: LineType[] = ['contour', 'bend', 'centerline', 'construction', 'unknown'];

export function EntityClickHandler({ entity, onChangeType }: EntityClickHandlerProps) {
  const [showMenu, setShowMenu] = useState(false);

  const handleClick = useCallback(() => {
    // Cycle through types on click
    const currentIndex = CYCLE_ORDER.indexOf(entity.lineType);
    const nextIndex = (currentIndex + 1) % CYCLE_ORDER.length;
    onChangeType(entity.id, CYCLE_ORDER[nextIndex]);
  }, [entity, onChangeType]);

  const handleRightClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setShowMenu(true);
  }, []);

  const handleSelectType = useCallback((type: LineType) => {
    onChangeType(entity.id, type);
    setShowMenu(false);
  }, [entity.id, onChangeType]);

  return (
    <g 
      onClick={handleClick}
      onContextMenu={handleRightClick}
      style={{ cursor: 'pointer' }}
    >
      {/* Render entity */}
      <EntityRenderer entity={entity} />
      
      {/* Context menu */}
      {showMenu && (
        <foreignObject x={0} y={0} width={150} height={200}>
          <div className="context-menu">
            <div className="menu-title">Set Type:</div>
            {CYCLE_ORDER.map(type => (
              <button
                key={type}
                onClick={() => handleSelectType(type)}
                className={entity.lineType === type ? 'active' : ''}
              >
                {type}
              </button>
            ))}
          </div>
        </foreignObject>
      )}
    </g>
  );
}
```

### 4.4 Step 3: State Management

```typescript
// useLineClassification.ts (React Hook)

import { useState, useCallback, useMemo } from 'react';
import type { ClassifiedEntity, LineType, ClassificationResult } from '@/lib/dxf-converter/types';
import { LineClassifier } from '@/lib/dxf-converter/lineClassifier';

interface UseLineClassificationReturn {
  entities: ClassifiedEntity[];
  visibleEntities: ClassifiedEntity[];
  stats: ClassificationResult['stats'];
  visibleTypes: Set<LineType>;
  
  // Actions
  toggleTypeVisibility: (type: LineType) => void;
  changeEntityType: (entityId: string, newType: LineType) => void;
  hideAllInternal: () => void;
  showAll: () => void;
  resetToAuto: () => void;
}

export function useLineClassification(
  initialResult: ClassificationResult
): UseLineClassificationReturn {
  const [entities, setEntities] = useState(initialResult.entities);
  const [visibleTypes, setVisibleTypes] = useState<Set<LineType>>(
    new Set(['contour', 'bend', 'centerline', 'construction', 'unknown'])
  );

  // Computed visible entities
  const visibleEntities = useMemo(() => {
    return entities.filter(e => e.visible && visibleTypes.has(e.lineType));
  }, [entities, visibleTypes]);

  // Computed stats
  const stats = useMemo(() => {
    const result = {
      total: entities.length,
      contour: 0,
      bend: 0,
      centerline: 0,
      construction: 0,
      unknown: 0
    };
    entities.forEach(e => result[e.lineType]++);
    return result;
  }, [entities]);

  // Actions
  const toggleTypeVisibility = useCallback((type: LineType) => {
    setVisibleTypes(prev => {
      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }, []);

  const changeEntityType = useCallback((entityId: string, newType: LineType) => {
    setEntities(prev => prev.map(e => 
      e.id === entityId 
        ? { ...e, lineType: newType, confidence: 1.0, source: 'manual' as const }
        : e
    ));
  }, []);

  const hideAllInternal = useCallback(() => {
    setEntities(prev => LineClassifier.toggleInternalLines(prev, true));
  }, []);

  const showAll = useCallback(() => {
    setEntities(prev => prev.map(e => ({ ...e, visible: true })));
    setVisibleTypes(new Set(['contour', 'bend', 'centerline', 'construction', 'unknown']));
  }, []);

  const resetToAuto = useCallback(() => {
    setEntities(initialResult.entities);
  }, [initialResult]);

  return {
    entities,
    visibleEntities,
    stats,
    visibleTypes,
    toggleTypeVisibility,
    changeEntityType,
    hideAllInternal,
    showAll,
    resetToAuto
  };
}
```

---

## 5. UI Components

### 5.1 Color Scheme

```typescript
// constants.ts

export const LINE_COLORS: Record<LineType, string> = {
  contour: '#000000',      // Black - cutting line
  bend: '#2196F3',         // Blue - bend line
  centerline: '#9E9E9E',   // Gray - centerline
  construction: '#BDBDBD', // Light gray - construction
  unknown: '#FF9800'       // Orange - needs review
};

export const LINE_STYLES: Record<LineType, { dashArray?: string; opacity: number }> = {
  contour: { opacity: 1.0 },
  bend: { dashArray: '8 4', opacity: 1.0 },
  centerline: { dashArray: '12 4 4 4', opacity: 0.7 },
  construction: { dashArray: '4 4', opacity: 0.5 },
  unknown: { dashArray: '2 2', opacity: 0.8 }
};
```

### 5.2 Complete Viewer Component

```typescript
// DxfViewerWithClassification.tsx

import React from 'react';
import { useLineClassification } from '@/hooks/useLineClassification';
import { FilterToolbar } from './FilterToolbar';
import { LINE_COLORS, LINE_STYLES } from '@/constants';
import type { ClassificationResult, ClassifiedEntity, LineType } from '@/lib/dxf-converter/types';

interface Props {
  classificationResult: ClassificationResult;
  width: number;
  height: number;
}

export function DxfViewerWithClassification({ classificationResult, width, height }: Props) {
  const {
    visibleEntities,
    stats,
    visibleTypes,
    toggleTypeVisibility,
    changeEntityType,
    hideAllInternal,
    showAll
  } = useLineClassification(classificationResult);

  return (
    <div className="dxf-viewer-container">
      <FilterToolbar
        stats={stats}
        visibleTypes={visibleTypes}
        onToggleType={toggleTypeVisibility}
        onHideAllInternal={hideAllInternal}
        onShowAll={showAll}
      />

      <svg
        width={width}
        height={height}
        viewBox={computeViewBox(visibleEntities)}
        className="dxf-canvas"
      >
        {visibleEntities.map(entity => (
          <EntityLine
            key={entity.id}
            classified={entity}
            onClick={() => {
              // Cycle to next type
              const types: LineType[] = ['contour', 'bend', 'centerline', 'construction'];
              const currentIdx = types.indexOf(entity.lineType);
              const nextType = types[(currentIdx + 1) % types.length];
              changeEntityType(entity.id, nextType);
            }}
          />
        ))}
      </svg>

      <div className="legend">
        <LegendItem type="contour" label="Contour (cutting)" />
        <LegendItem type="bend" label="Bend line" />
        <LegendItem type="centerline" label="Centerline (hide)" />
        <LegendItem type="construction" label="Construction (hide)" />
      </div>
    </div>
  );
}

function EntityLine({ 
  classified, 
  onClick 
}: { 
  classified: ClassifiedEntity; 
  onClick: () => void;
}) {
  const entity = classified.entity;
  
  if (entity.type !== 'LINE' || !entity.vertices) return null;
  
  const [start, end] = entity.vertices;
  const color = LINE_COLORS[classified.lineType];
  const style = LINE_STYLES[classified.lineType];

  return (
    <line
      x1={start.x}
      y1={start.y}
      x2={end.x}
      y2={end.y}
      stroke={color}
      strokeWidth={classified.lineType === 'contour' ? 2 : 1}
      strokeDasharray={style.dashArray}
      opacity={style.opacity}
      onClick={onClick}
      style={{ cursor: 'pointer' }}
    />
  );
}

function LegendItem({ type, label }: { type: LineType; label: string }) {
  const color = LINE_COLORS[type];
  const style = LINE_STYLES[type];

  return (
    <div className="legend-item">
      <svg width={30} height={10}>
        <line
          x1={0} y1={5} x2={30} y2={5}
          stroke={color}
          strokeWidth={2}
          strokeDasharray={style.dashArray}
        />
      </svg>
      <span>{label}</span>
    </div>
  );
}
```

---

## 6. Integration

### 6.1 Thứ Tự Implement

**Phase 1 (1-2 ngày):**
1. Thêm types vào `types.ts`
2. Tạo `lineClassifier.ts` với `classifySimple()`
3. Thêm toggle button vào UI
4. Test với sample files

**Phase 2 (3-5 ngày):**
1. Thêm `AdvancedLineClassifier` với geometric analysis
2. Tạo `FilterToolbar` component
3. Implement click-to-change-type
4. Thêm color coding và legend
5. Test với nhiều file types

### 6.2 Export từ index.ts

```typescript
// Thêm vào index.ts

export { 
  LineClassifier, 
  AdvancedLineClassifier,
  classifyAndFilterLines,
  getInternalLines,
  getContourEntities
} from './lineClassifier';

export type {
  LineType,
  ClassifiedEntity,
  ClassificationResult,
  LineClassificationOptions
} from './types';
```

---

## 7. Test Cases

### 7.1 Unit Tests

```typescript
describe('LineClassifier', () => {
  describe('classifySimple', () => {
    it('should mark contour entities correctly', () => {
      const entities = [/* LINE entities */];
      const contours = [/* closed contour containing some entities */];
      
      const classifier = new LineClassifier();
      const result = classifier.classifySimple(entities, contours, []);
      
      const contourEntities = result.entities.filter(e => e.isPartOfContour);
      expect(contourEntities.length).toBeGreaterThan(0);
    });

    it('should mark non-contour entities as unknown', () => {
      const entities = [createLineEntity(0, 0, 50, 50)]; // Diagonal line
      const contours = []; // No contours
      
      const classifier = new LineClassifier();
      const result = classifier.classifySimple(entities, contours, []);
      
      expect(result.entities[0].lineType).toBe('unknown');
      expect(result.entities[0].isPartOfContour).toBe(false);
    });
  });

  describe('toggleInternalLines', () => {
    it('should hide non-contour entities', () => {
      const entities: ClassifiedEntity[] = [
        { id: '1', isPartOfContour: true, visible: true, /* ... */ },
        { id: '2', isPartOfContour: false, visible: true, /* ... */ }
      ];

      const result = LineClassifier.toggleInternalLines(entities, true);
      
      expect(result[0].visible).toBe(true);  // Contour stays visible
      expect(result[1].visible).toBe(false); // Internal hidden
    });
  });
});

describe('AdvancedLineClassifier', () => {
  describe('classifyByGeometry', () => {
    it('should detect bend line (both endpoints on boundary)', () => {
      // Rectangle boundary
      const boundary: PointTuple[] = [[0,0], [100,0], [100,50], [0,50]];
      // Line from left edge to right edge
      const bendLine = createLineEntity(0, 25, 100, 25);
      
      const classifier = new AdvancedLineClassifier();
      // ... test classification
    });

    it('should detect centerline (extends beyond boundary)', () => {
      const boundary: PointTuple[] = [[0,0], [100,0], [100,50], [0,50]];
      // Line extending beyond bbox
      const centerline = createLineEntity(-10, 25, 110, 25);
      
      // ... test classification
    });

    it('should detect construction mark (short diagonal)', () => {
      const boundary: PointTuple[] = [[0,0], [100,0], [100,50], [0,50]];
      // Short diagonal in corner
      const construction = createLineEntity(0, 0, 10, 10);
      
      // ... test classification
    });
  });
});
```

### 7.2 Integration Tests

```typescript
describe('DXF Line Classification Integration', () => {
  it('should classify rectangle with X marks correctly', async () => {
    const dxfContent = loadTestFile('rectangle_with_x.dxf');
    
    const result = await convertDxfToJson([{ content: dxfContent }], {
      enableLineClassification: true
    });
    
    expect(result.classification.stats.contour).toBe(4); // 4 sides
    expect(result.classification.stats.construction).toBe(2); // 2 diagonals
  });

  it('should classify oval with centerline correctly', async () => {
    const dxfContent = loadTestFile('oval_with_centerline.dxf');
    
    const result = await convertDxfToJson([{ content: dxfContent }], {
      enableLineClassification: true
    });
    
    expect(result.classification.stats.contour).toBeGreaterThan(0);
    expect(result.classification.stats.centerline).toBe(1);
  });
});
```

### 7.3 Sample Test Files

Tạo các file DXF để test:

1. `rectangle_simple.dxf` - Chỉ có rectangle, không có internal lines
2. `rectangle_with_x.dxf` - Rectangle với 2 đường chéo X
3. `rectangle_with_centerlines.dxf` - Rectangle với đường tâm ngang/dọc
4. `oval_with_centerline.dxf` - Oval với đường tâm
5. `sheet_metal_with_bends.dxf` - Part có bend lines thật
6. `complex_multi_part.dxf` - Nhiều parts với mix các loại lines

---

## Appendix A: DXF Group Codes Reference

| Code | Ý nghĩa | Ví dụ |
|------|---------|-------|
| 0 | Entity type | "LINE", "CIRCLE" |
| 5 | Handle (unique ID) | "1A2" |
| 6 | Linetype name | "CENTER", "DASHED" |
| 8 | Layer name | "BEND", "0" |
| 10, 20 | Start point X, Y | 0.0, 0.0 |
| 11, 21 | End point X, Y | 100.0, 50.0 |
| 62 | Color index | 7 (white) |

---

## Appendix B: Confidence Score Calculation

| Criterion | Score | Condition |
|-----------|-------|-----------|
| Layer match "BEND" | +0.95 | layer.includes('bend') |
| Linetype CENTER/PHANTOM | +0.30 | linetype matches |
| Both endpoints on boundary | +0.35 | isOnBoundary(start) && isOnBoundary(end) |
| Extends beyond bbox | +0.30 | endpoint outside expanded bbox |
| Passes through centroid | +0.25 | perpendicular distance < 2% diagonal |
| Length 30-90% diagonal | +0.20 | For bend lines |
| Length < 15% diagonal | +0.35 | For construction marks |
| Axis aligned | +0.15 | Parallel to major edges |

**Classification threshold:** confidence >= 0.30

---

## Appendix C: Troubleshooting

| Vấn đề | Nguyên nhân | Giải pháp |
|--------|-------------|-----------|
| Tất cả lines là "unknown" | Không detect được contour | Check contour building logic |
| Bend lines bị classify sai | Endpoints không chính xác trên boundary | Tăng boundaryTolerance |
| Centerline không detect | Không vượt ra ngoài bbox | Giảm centerlineExtensionThreshold |
| Construction marks bị miss | Threshold quá thấp | Tăng constructionThreshold |

---

*Document Version: 1.0*  
*Created: December 2024*  
*For: AI Coder Implementation*

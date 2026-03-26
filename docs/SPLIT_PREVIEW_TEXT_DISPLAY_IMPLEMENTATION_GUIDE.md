# Split Preview & Text Display Implementation Guide
## Smart Cut Quote - Enhanced Multi-part DXF Preview

**Version**: 1.0  
**Date**: December 2024  
**Purpose**: Hướng dẫn implement tính năng Split Preview cho multi-part DXF với text/annotation display

---

## Mục Lục

1. [Tổng Quan Feature](#1-tổng-quan-feature)
2. [Dependencies](#2-dependencies)
3. [Data Structure Updates](#3-data-structure-updates)
4. [Implementation Steps](#4-implementation-steps)
5. [Component Details](#5-component-details)
6. [Integration](#6-integration)
7. [Test Cases](#7-test-cases)

---

## 1. Tổng Quan Feature

### 1.1 UI Layout

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Preview (Part 1 from multi-part DXF)                                        │
├─────────────────────────────┬───────────────────────────────────────────────┤
│                             │                                                │
│   SELECTED PART             │   ORIGINAL DXF (All Parts + Text)             │
│   (Extracted)               │                                                │
│                             │   ┌─────────────────────────────────────┐     │
│   ┌─────────────────┐       │   │                                     │     │
│   │                 │       │   │  "QTY: 5"   ┌────────┐              │     │
│   │   ██████████    │       │   │  "SS304"    │████████│ ← HIGHLIGHT  │     │
│   │   █        █    │       │   │             │████████│   (Blue)     │     │
│   │   █   ○    █    │       │   │             └────────┘              │     │
│   │   █        █    │       │   │                                     │     │
│   │   ██████████    │       │   │  "QTY: 10"  ┌──────────────┐        │     │
│   │                 │       │   │             │              │        │     │
│   └─────────────────┘       │   │             └──────────────┘        │     │
│                             │   │                                     │     │
│   79.6 x 79.6 mm            │   │         ○  "QTY: 3"                 │     │
│                             │   └─────────────────────────────────────┘     │
│                             │                                                │
│         ◄─── Drag to resize ───►                                            │
├─────────────────────────────┴───────────────────────────────────────────────┤
│                                                                              │
│  Material:  [Steel ▼]  [SS304 ▼]  [3mm ▼]       Quantity: [___5___]        │
│                                                                              │
│  [ Apply to Part ]                                                          │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Features

| Feature | Mô tả |
|---------|-------|
| **Split View** | 2 panels có thể resize |
| **Left Panel** | Hiển thị part đã tách (như hiện tại) |
| **Right Panel** | Hiển thị DXF gốc với tất cả parts + text |
| **Highlight** | Part đang chọn được highlight màu khác trong DXF gốc |
| **Text Display** | Hiển thị TEXT/MTEXT entities trong DXF gốc |
| **Material Selector** | Dropdown 3 cấp: Group → Grade → Thickness |
| **Quantity Input** | Text input để nhập số lượng |

### 1.3 Workflow

```
1. User upload DXF (multi-part)
2. System tách thành nhiều parts (đã có)
3. User click chọn 1 part trong danh sách
4. Split Preview hiển thị:
   - Left: Part được chọn (extracted)
   - Right: DXF gốc với part đó highlighted + text annotations
5. User nhìn text annotations để biết quantity/material
6. User chọn material từ dropdown, nhập quantity
7. User click "Apply to Part"
8. Data được lưu và link với Part Library
```

---

## 2. Dependencies

### 2.1 Install

```bash
npm install react-resizable-panels
```

### 2.2 Package Info

| Package | Version | Purpose |
|---------|---------|---------|
| `react-resizable-panels` | ^2.x | Resizable split panels |

---

## 3. Data Structure Updates

### 3.1 Cập nhật DetectedPart (types.ts)

```typescript
/**
 * Detected part với mapping về DXF gốc
 */
export interface DetectedPart {
  /** Part ID */
  id: number;
  
  /** Exterior boundary (CCW winding) */
  exterior: PointTuple[];
  
  /** Interior holes */
  holes: PointTuple[][];
  
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines: InternalLine[];
  
  /** Bounding box của part */
  boundingBox: BoundingBox;
  
  /** Mapping về contour indices trong original */
  sourceContourIndices: number[];
  
  /** 
   * MỚI: Mapping về entity IDs trong DXF gốc
   * Dùng để highlight part trong original view
   */
  originalEntityIds: string[];
  
  /**
   * MỚI: Bounding box trong DXF gốc (trước khi normalize)
   * Dùng để zoom-to-fit khi highlight
   */
  originalBoundingBox?: BoundingBox;
}
```

### 3.2 Thêm TextEntity type (types.ts)

```typescript
/**
 * Text entity extracted từ DXF
 */
export interface DxfTextEntity {
  /** Entity ID/Handle */
  id: string;
  
  /** Loại text */
  type: 'TEXT' | 'MTEXT';
  
  /** Nội dung text (đã normalize) */
  content: string;
  
  /** Raw content (chưa strip formatting) */
  rawContent: string;
  
  /** Vị trí */
  position: {
    x: number;
    y: number;
  };
  
  /** Chiều cao text */
  height: number;
  
  /** Góc xoay (degrees) */
  rotation: number;
  
  /** Layer */
  layer: string;
  
  /** Horizontal alignment */
  hAlign: 'left' | 'center' | 'right';
  
  /** Vertical alignment */
  vAlign: 'baseline' | 'bottom' | 'middle' | 'top';
}

/**
 * Original DXF data để hiển thị trong split view
 */
export interface OriginalDxfData {
  /** Tất cả entities (để render) */
  entities: DxfEntity[];
  
  /** Text entities (để hiển thị annotations) */
  textEntities: DxfTextEntity[];
  
  /** Overall bounding box */
  boundingBox: BoundingBox;
  
  /** Mapping: partId → entityIds */
  partEntityMapping: Map<number, string[]>;
}

/**
 * Material từ database
 */
export interface Material {
  id: string;
  group: string;      // "Steel", "Aluminum", "Stainless"
  grade: string;      // "SS304", "AL6061", "A36"
  thickness: number;  // mm
  thicknessDisplay: string; // "3mm", "0.125\""
  pricePerKg?: number;
  density?: number;   // kg/m³
}

/**
 * Part configuration (để lưu và link với Part Library)
 */
export interface PartConfiguration {
  partId: number;
  partName: string;
  
  /** Material đã chọn */
  material?: {
    group: string;
    grade: string;
    thickness: number;
  };
  
  /** Số lượng */
  quantity: number;
  
  /** Notes từ user */
  notes?: string;
  
  /** Timestamp */
  configuredAt: Date;
}
```

### 3.3 Cập nhật MultiPartDetectionResult (types.ts)

```typescript
/**
 * Result của multi-part detection - UPDATED
 */
export interface MultiPartDetectionResult {
  /** Detected parts */
  parts: DetectedPart[];
  
  /** Warnings during detection */
  warnings: string[];
  
  /** Statistics */
  stats: {
    totalContours: number;
    totalParts: number;
    partsWithHoles: number;
  };
  
  /**
   * MỚI: Original DXF data để hiển thị trong split view
   */
  originalDxfData: OriginalDxfData;
}
```

---

## 4. Implementation Steps

### Step 1: Cập nhật multiPartDetector.ts

### Step 2: Tạo textExtractor.ts

### Step 3: Tạo SplitPreviewPanel component

### Step 4: Tạo OriginalDxfViewer component

### Step 5: Tạo MaterialSelector component

### Step 6: Tạo PartConfigurationPanel component

### Step 7: Cập nhật DxfViewer.tsx

### Step 8: Integration với existing code

---

## 5. Component Details

### 5.1 Cập nhật multiPartDetector.ts

**Thêm vào cuối function detect():**

```typescript
// Trong class MultiPartDetector

detect(
  entities: DxfEntity[],
  contours: Contour[],
  polygons: PointTuple[][]
): MultiPartDetectionResult {
  // ... existing code ...

  // SAU KHI có parts, build originalDxfData
  const originalDxfData = this.buildOriginalDxfData(entities, parts, contours);

  return {
    parts,
    warnings,
    stats: {
      totalContours: contours.length,
      totalParts: parts.length,
      partsWithHoles
    },
    originalDxfData  // MỚI
  };
}

/**
 * Build original DXF data với entity-to-part mapping
 */
private buildOriginalDxfData(
  entities: DxfEntity[],
  parts: DetectedPart[],
  contours: Contour[]
): OriginalDxfData {
  // Build mapping từ contour index → entity IDs
  const contourToEntities = new Map<number, string[]>();
  
  contours.forEach((contour, contourIdx) => {
    const entityIds = contour.entities.map(e => 
      e.handle || `entity-${contour.entities.indexOf(e)}`
    );
    contourToEntities.set(contourIdx, entityIds);
  });

  // Build mapping từ part → entity IDs
  const partEntityMapping = new Map<number, string[]>();
  
  for (const part of parts) {
    const entityIds: string[] = [];
    
    for (const contourIdx of part.sourceContourIndices) {
      const ids = contourToEntities.get(contourIdx) || [];
      entityIds.push(...ids);
    }
    
    partEntityMapping.set(part.id, entityIds);
    
    // Cũng lưu vào part object
    part.originalEntityIds = entityIds;
  }

  // Extract text entities
  const textEntities = this.extractTextEntities(entities);

  // Calculate overall bounding box
  const boundingBox = this.calculateOverallBoundingBox(entities);

  return {
    entities,
    textEntities,
    boundingBox,
    partEntityMapping
  };
}

/**
 * Extract TEXT và MTEXT entities
 */
private extractTextEntities(entities: DxfEntity[]): DxfTextEntity[] {
  const textEntities: DxfTextEntity[] = [];

  for (const entity of entities) {
    if (entity.type === 'TEXT') {
      textEntities.push({
        id: entity.handle || `text-${textEntities.length}`,
        type: 'TEXT',
        content: this.normalizeText(entity.text || ''),
        rawContent: entity.text || '',
        position: {
          x: entity.startPoint?.x ?? entity.position?.x ?? 0,
          y: entity.startPoint?.y ?? entity.position?.y ?? 0
        },
        height: entity.textHeight || 2.5,
        rotation: entity.rotation || 0,
        layer: entity.layer || '0',
        hAlign: this.getHAlign(entity.halign),
        vAlign: this.getVAlign(entity.valign)
      });
    }
    
    if (entity.type === 'MTEXT') {
      textEntities.push({
        id: entity.handle || `mtext-${textEntities.length}`,
        type: 'MTEXT',
        content: this.normalizeMText(entity.text || ''),
        rawContent: entity.text || '',
        position: {
          x: entity.position?.x ?? 0,
          y: entity.position?.y ?? 0
        },
        height: entity.height || 2.5,
        rotation: (entity.rotation || 0) * 180 / Math.PI, // MTEXT rotation is in radians
        layer: entity.layer || '0',
        hAlign: 'left',
        vAlign: 'top'
      });
    }
  }

  return textEntities;
}

/**
 * Normalize TEXT content
 */
private normalizeText(text: string): string {
  return text
    .replace(/%%C/gi, 'Ø')    // Diameter
    .replace(/%%D/gi, '°')    // Degree
    .replace(/%%P/gi, '±')    // Plus/minus
    .replace(/\\U\+([0-9A-F]{4})/gi, (_, hex) => 
      String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

/**
 * Normalize MTEXT content (strip formatting codes)
 */
private normalizeMText(content: string): string {
  return content
    .replace(/\\P/g, '\n')                     // Paragraph breaks
    .replace(/\\f[^;]*;/g, '')                 // Font specs
    .replace(/\\[HCTWQA]\d*\.?\d*[x;]?/gi, '') // Height, color, etc.
    .replace(/\\[LOKlok]/g, '')                // Underline, overline
    .replace(/\\S([^;]*);/g, '$1')             // Stacked fractions
    .replace(/[{}]/g, '')                      // Braces
    .replace(/\\~/g, ' ')                      // Non-breaking space
    .replace(/\\\\/g, '\\')                    // Escaped backslash
    .replace(/%%C/gi, 'Ø')
    .replace(/%%D/gi, '°')
    .replace(/%%P/gi, '±')
    .replace(/\\U\+([0-9A-F]{4})/gi, (_, hex) => 
      String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

private getHAlign(value?: number): 'left' | 'center' | 'right' {
  switch (value) {
    case 1: return 'center';
    case 2: return 'right';
    default: return 'left';
  }
}

private getVAlign(value?: number): 'baseline' | 'bottom' | 'middle' | 'top' {
  switch (value) {
    case 1: return 'bottom';
    case 2: return 'middle';
    case 3: return 'top';
    default: return 'baseline';
  }
}

private calculateOverallBoundingBox(entities: DxfEntity[]): BoundingBox {
  let minX = Infinity, minY = Infinity;
  let maxX = -Infinity, maxY = -Infinity;

  for (const entity of entities) {
    // Get points from entity based on type
    const points = this.getEntityPoints(entity);
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  return { minX, minY, maxX, maxY };
}

private getEntityPoints(entity: DxfEntity): Array<{x: number, y: number}> {
  if (entity.vertices) return entity.vertices;
  if (entity.center) {
    const r = entity.radius || 0;
    return [
      { x: entity.center.x - r, y: entity.center.y - r },
      { x: entity.center.x + r, y: entity.center.y + r }
    ];
  }
  if (entity.position) return [entity.position];
  if (entity.startPoint) return [entity.startPoint, entity.endPoint].filter(Boolean);
  return [];
}
```

### 5.2 Tạo SplitPreviewPanel.tsx

```typescript
// src/components/SplitPreviewPanel.tsx

import React, { useState, useCallback } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { PartViewer } from './PartViewer';
import { OriginalDxfViewer } from './OriginalDxfViewer';
import { MaterialSelector } from './MaterialSelector';
import { PartConfigurationPanel } from './PartConfigurationPanel';
import type { 
  DetectedPart, 
  OriginalDxfData, 
  PartConfiguration,
  Material 
} from '@/lib/dxf-converter/types';

interface SplitPreviewPanelProps {
  /** Part đang được chọn */
  selectedPart: DetectedPart;
  
  /** Original DXF data (all parts + text) */
  originalDxfData: OriginalDxfData;
  
  /** Danh sách materials từ database */
  materials: Material[];
  
  /** Callback khi user apply configuration */
  onApplyConfiguration: (config: PartConfiguration) => void;
  
  /** Current configuration (nếu đã có) */
  existingConfig?: PartConfiguration;
}

export function SplitPreviewPanel({
  selectedPart,
  originalDxfData,
  materials,
  onApplyConfiguration,
  existingConfig
}: SplitPreviewPanelProps) {
  // State cho configuration
  const [selectedMaterial, setSelectedMaterial] = useState<{
    group: string;
    grade: string;
    thickness: number;
  } | undefined>(existingConfig?.material);
  
  const [quantity, setQuantity] = useState<number>(existingConfig?.quantity || 1);

  // Handle apply
  const handleApply = useCallback(() => {
    const config: PartConfiguration = {
      partId: selectedPart.id,
      partName: `Part_${selectedPart.id}`,
      material: selectedMaterial,
      quantity,
      configuredAt: new Date()
    };
    
    onApplyConfiguration(config);
  }, [selectedPart, selectedMaterial, quantity, onApplyConfiguration]);

  return (
    <div className="split-preview-container">
      {/* Header */}
      <div className="preview-header">
        <span className="preview-title">Preview</span>
        <span className="preview-subtitle">
          (Part {selectedPart.id + 1} from multi-part DXF)
        </span>
      </div>

      {/* Split Panels */}
      <PanelGroup direction="horizontal" className="preview-panels">
        {/* Left Panel: Selected Part */}
        <Panel defaultSize={50} minSize={30} className="panel-left">
          <div className="panel-header">Selected Part</div>
          <div className="panel-content">
            <PartViewer
              part={selectedPart}
              showDimensions={true}
            />
            <div className="part-info">
              <span className="dimension-label">
                {selectedPart.boundingBox.maxX - selectedPart.boundingBox.minX}
                {' x '}
                {selectedPart.boundingBox.maxY - selectedPart.boundingBox.minY}
                {' mm'}
              </span>
            </div>
          </div>
        </Panel>

        {/* Resize Handle */}
        <PanelResizeHandle className="resize-handle">
          <div className="resize-handle-bar" />
        </PanelResizeHandle>

        {/* Right Panel: Original DXF */}
        <Panel defaultSize={50} minSize={30} className="panel-right">
          <div className="panel-header">Original DXF (All Parts + Annotations)</div>
          <div className="panel-content">
            <OriginalDxfViewer
              originalData={originalDxfData}
              highlightedPartId={selectedPart.id}
              highlightColor="#2196F3"
              showTextEntities={true}
            />
          </div>
        </Panel>
      </PanelGroup>

      {/* Configuration Panel */}
      <PartConfigurationPanel
        materials={materials}
        selectedMaterial={selectedMaterial}
        onMaterialChange={setSelectedMaterial}
        quantity={quantity}
        onQuantityChange={setQuantity}
        onApply={handleApply}
      />
    </div>
  );
}
```

### 5.3 Tạo OriginalDxfViewer.tsx

```typescript
// src/components/OriginalDxfViewer.tsx

import React, { useRef, useEffect, useState, useCallback } from 'react';
import type { OriginalDxfData, DxfEntity, DxfTextEntity } from '@/lib/dxf-converter/types';

interface OriginalDxfViewerProps {
  /** Original DXF data */
  originalData: OriginalDxfData;
  
  /** Part ID to highlight */
  highlightedPartId: number | null;
  
  /** Highlight color */
  highlightColor?: string;
  
  /** Show text entities */
  showTextEntities?: boolean;
  
  /** Text color */
  textColor?: string;
}

export function OriginalDxfViewer({
  originalData,
  highlightedPartId,
  highlightColor = '#2196F3',
  showTextEntities = true,
  textColor = '#E91E63'
}: OriginalDxfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Pan/Zoom state
  const [transform, setTransform] = useState({
    scale: 1,
    offsetX: 0,
    offsetY: 0
  });
  
  // Get highlighted entity IDs
  const highlightedEntityIds = highlightedPartId !== null
    ? originalData.partEntityMapping.get(highlightedPartId) || []
    : [];
  const highlightSet = new Set(highlightedEntityIds);

  // Render function
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size
    const rect = container.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    // Clear
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Calculate transform to fit
    const bbox = originalData.boundingBox;
    const dxfWidth = bbox.maxX - bbox.minX;
    const dxfHeight = bbox.maxY - bbox.minY;
    
    const padding = 20;
    const availableWidth = canvas.width - padding * 2;
    const availableHeight = canvas.height - padding * 2;
    
    const scaleX = availableWidth / dxfWidth;
    const scaleY = availableHeight / dxfHeight;
    const baseScale = Math.min(scaleX, scaleY);
    
    const finalScale = baseScale * transform.scale;
    const centerX = canvas.width / 2 + transform.offsetX;
    const centerY = canvas.height / 2 + transform.offsetY;

    // Transform function: DXF coords → Canvas coords
    const toCanvas = (x: number, y: number) => ({
      x: centerX + (x - (bbox.minX + dxfWidth / 2)) * finalScale,
      y: centerY - (y - (bbox.minY + dxfHeight / 2)) * finalScale // Flip Y
    });

    // Draw entities
    for (const entity of originalData.entities) {
      const isHighlighted = highlightSet.has(entity.handle || '');
      
      ctx.strokeStyle = isHighlighted ? highlightColor : '#000000';
      ctx.lineWidth = isHighlighted ? 2 : 1;
      ctx.fillStyle = isHighlighted ? `${highlightColor}20` : 'transparent';
      
      drawEntity(ctx, entity, toCanvas, isHighlighted);
    }

    // Draw text entities
    if (showTextEntities) {
      ctx.fillStyle = textColor;
      ctx.font = '12px Arial';
      
      for (const textEntity of originalData.textEntities) {
        const pos = toCanvas(textEntity.position.x, textEntity.position.y);
        
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(-textEntity.rotation * Math.PI / 180);
        
        // Draw text with background for readability
        const metrics = ctx.measureText(textEntity.content);
        const textHeight = 14;
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fillRect(-2, -textHeight, metrics.width + 4, textHeight + 4);
        
        ctx.fillStyle = textColor;
        ctx.fillText(textEntity.content, 0, 0);
        
        ctx.restore();
      }
    }
  }, [originalData, highlightSet, highlightColor, showTextEntities, textColor, transform]);

  // Re-render on changes
  useEffect(() => {
    render();
  }, [render]);

  // Handle resize
  useEffect(() => {
    const handleResize = () => render();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [render]);

  // Mouse wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setTransform(prev => ({
      ...prev,
      scale: Math.max(0.1, Math.min(10, prev.scale * delta))
    }));
  }, []);

  // Mouse drag pan
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - transform.offsetX, y: e.clientY - transform.offsetY });
  }, [transform]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging) return;
    setTransform(prev => ({
      ...prev,
      offsetX: e.clientX - dragStart.x,
      offsetY: e.clientY - dragStart.y
    }));
  }, [isDragging, dragStart]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Reset view
  const handleReset = useCallback(() => {
    setTransform({ scale: 1, offsetX: 0, offsetY: 0 });
  }, []);

  return (
    <div 
      ref={containerRef} 
      className="original-dxf-viewer"
      style={{ width: '100%', height: '100%', position: 'relative' }}
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ 
          cursor: isDragging ? 'grabbing' : 'grab',
          width: '100%',
          height: '100%'
        }}
      />
      
      {/* Controls */}
      <div className="viewer-controls">
        <button onClick={handleReset} title="Reset View">⟲</button>
        <button onClick={() => setTransform(p => ({ ...p, scale: p.scale * 1.2 }))} title="Zoom In">+</button>
        <button onClick={() => setTransform(p => ({ ...p, scale: p.scale * 0.8 }))} title="Zoom Out">−</button>
      </div>
      
      {/* Legend */}
      <div className="viewer-legend">
        <span className="legend-item">
          <span className="legend-color" style={{ backgroundColor: highlightColor }}></span>
          Selected Part
        </span>
        <span className="legend-item">
          <span className="legend-color" style={{ backgroundColor: textColor }}></span>
          Text/Annotations
        </span>
      </div>
    </div>
  );
}

// Helper function to draw DXF entity
function drawEntity(
  ctx: CanvasRenderingContext2D,
  entity: DxfEntity,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  isHighlighted: boolean
) {
  ctx.beginPath();

  switch (entity.type) {
    case 'LINE':
      if (entity.vertices && entity.vertices.length >= 2) {
        const start = toCanvas(entity.vertices[0].x, entity.vertices[0].y);
        const end = toCanvas(entity.vertices[1].x, entity.vertices[1].y);
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
      }
      break;

    case 'CIRCLE':
      if (entity.center && entity.radius) {
        const center = toCanvas(entity.center.x, entity.center.y);
        // Scale radius (use X scale since we maintain aspect ratio)
        const bbox = { minX: 0, maxX: entity.radius, minY: 0, maxY: 0 };
        const p1 = toCanvas(0, 0);
        const p2 = toCanvas(entity.radius, 0);
        const scaledRadius = Math.abs(p2.x - p1.x);
        
        ctx.arc(center.x, center.y, scaledRadius, 0, Math.PI * 2);
        
        if (isHighlighted) {
          ctx.fill();
        }
      }
      break;

    case 'ARC':
      if (entity.center && entity.radius) {
        const center = toCanvas(entity.center.x, entity.center.y);
        const p1 = toCanvas(0, 0);
        const p2 = toCanvas(entity.radius, 0);
        const scaledRadius = Math.abs(p2.x - p1.x);
        
        const startAngle = -(entity.startAngle || 0) * Math.PI / 180;
        const endAngle = -(entity.endAngle || 360) * Math.PI / 180;
        
        ctx.arc(center.x, center.y, scaledRadius, startAngle, endAngle, true);
      }
      break;

    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (entity.vertices && entity.vertices.length > 0) {
        const first = toCanvas(entity.vertices[0].x, entity.vertices[0].y);
        ctx.moveTo(first.x, first.y);
        
        for (let i = 1; i < entity.vertices.length; i++) {
          const p = toCanvas(entity.vertices[i].x, entity.vertices[i].y);
          ctx.lineTo(p.x, p.y);
        }
        
        // Close if shape flag is set
        if (entity.shape) {
          ctx.closePath();
          if (isHighlighted) {
            ctx.fill();
          }
        }
      }
      break;
  }

  ctx.stroke();
}
```

### 5.4 Tạo MaterialSelector.tsx

```typescript
// src/components/MaterialSelector.tsx

import React, { useMemo } from 'react';
import type { Material } from '@/lib/dxf-converter/types';

interface MaterialSelectorProps {
  /** Danh sách materials từ database */
  materials: Material[];
  
  /** Selected material */
  selected?: {
    group: string;
    grade: string;
    thickness: number;
  };
  
  /** Callback khi thay đổi */
  onChange: (material: { group: string; grade: string; thickness: number } | undefined) => void;
}

export function MaterialSelector({ materials, selected, onChange }: MaterialSelectorProps) {
  // Build hierarchical data: group → grades → thicknesses
  const hierarchy = useMemo(() => {
    const map = new Map<string, Map<string, number[]>>();
    
    for (const mat of materials) {
      if (!map.has(mat.group)) {
        map.set(mat.group, new Map());
      }
      const gradeMap = map.get(mat.group)!;
      
      if (!gradeMap.has(mat.grade)) {
        gradeMap.set(mat.grade, []);
      }
      gradeMap.get(mat.grade)!.push(mat.thickness);
    }
    
    // Sort thicknesses
    for (const gradeMap of map.values()) {
      for (const thicknesses of gradeMap.values()) {
        thicknesses.sort((a, b) => a - b);
      }
    }
    
    return map;
  }, [materials]);

  // Get available groups
  const groups = useMemo(() => Array.from(hierarchy.keys()).sort(), [hierarchy]);

  // Get available grades for selected group
  const grades = useMemo(() => {
    if (!selected?.group) return [];
    const gradeMap = hierarchy.get(selected.group);
    return gradeMap ? Array.from(gradeMap.keys()).sort() : [];
  }, [hierarchy, selected?.group]);

  // Get available thicknesses for selected grade
  const thicknesses = useMemo(() => {
    if (!selected?.group || !selected?.grade) return [];
    const gradeMap = hierarchy.get(selected.group);
    if (!gradeMap) return [];
    return gradeMap.get(selected.grade) || [];
  }, [hierarchy, selected?.group, selected?.grade]);

  // Handlers
  const handleGroupChange = (group: string) => {
    if (!group) {
      onChange(undefined);
    } else {
      onChange({ group, grade: '', thickness: 0 });
    }
  };

  const handleGradeChange = (grade: string) => {
    if (!selected?.group || !grade) return;
    onChange({ group: selected.group, grade, thickness: 0 });
  };

  const handleThicknessChange = (thickness: number) => {
    if (!selected?.group || !selected?.grade) return;
    onChange({ group: selected.group, grade: selected.grade, thickness });
  };

  return (
    <div className="material-selector">
      {/* Group */}
      <div className="selector-field">
        <label>Material Group</label>
        <select
          value={selected?.group || ''}
          onChange={(e) => handleGroupChange(e.target.value)}
        >
          <option value="">Select Group</option>
          {groups.map(group => (
            <option key={group} value={group}>{group}</option>
          ))}
        </select>
      </div>

      {/* Grade */}
      <div className="selector-field">
        <label>Grade</label>
        <select
          value={selected?.grade || ''}
          onChange={(e) => handleGradeChange(e.target.value)}
          disabled={!selected?.group}
        >
          <option value="">Select Grade</option>
          {grades.map(grade => (
            <option key={grade} value={grade}>{grade}</option>
          ))}
        </select>
      </div>

      {/* Thickness */}
      <div className="selector-field">
        <label>Thickness</label>
        <select
          value={selected?.thickness || ''}
          onChange={(e) => handleThicknessChange(Number(e.target.value))}
          disabled={!selected?.grade}
        >
          <option value="">Select Thickness</option>
          {thicknesses.map(t => (
            <option key={t} value={t}>{t} mm</option>
          ))}
        </select>
      </div>
    </div>
  );
}
```

### 5.5 Tạo PartConfigurationPanel.tsx

```typescript
// src/components/PartConfigurationPanel.tsx

import React from 'react';
import { MaterialSelector } from './MaterialSelector';
import type { Material } from '@/lib/dxf-converter/types';

interface PartConfigurationPanelProps {
  materials: Material[];
  selectedMaterial?: { group: string; grade: string; thickness: number };
  onMaterialChange: (material: { group: string; grade: string; thickness: number } | undefined) => void;
  quantity: number;
  onQuantityChange: (qty: number) => void;
  onApply: () => void;
}

export function PartConfigurationPanel({
  materials,
  selectedMaterial,
  onMaterialChange,
  quantity,
  onQuantityChange,
  onApply
}: PartConfigurationPanelProps) {
  const isValid = selectedMaterial?.group && 
                  selectedMaterial?.grade && 
                  selectedMaterial?.thickness > 0 && 
                  quantity > 0;

  return (
    <div className="part-configuration-panel">
      <div className="config-row">
        {/* Material Selector */}
        <MaterialSelector
          materials={materials}
          selected={selectedMaterial}
          onChange={onMaterialChange}
        />

        {/* Quantity Input */}
        <div className="quantity-field">
          <label>Quantity</label>
          <input
            type="number"
            min={1}
            max={99999}
            value={quantity}
            onChange={(e) => onQuantityChange(Math.max(1, parseInt(e.target.value) || 1))}
            placeholder="Enter quantity"
          />
        </div>

        {/* Apply Button */}
        <button
          className="apply-button"
          onClick={onApply}
          disabled={!isValid}
        >
          Apply to Part
        </button>
      </div>

      {/* Validation message */}
      {!isValid && (
        <div className="validation-message">
          Please select material and enter quantity
        </div>
      )}
    </div>
  );
}
```

### 5.6 CSS Styles

```css
/* styles/split-preview.css */

.split-preview-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  overflow: hidden;
}

.preview-header {
  padding: 12px 16px;
  background: #f5f5f5;
  border-bottom: 1px solid #e0e0e0;
}

.preview-title {
  font-weight: 600;
  font-size: 16px;
}

.preview-subtitle {
  margin-left: 8px;
  color: #666;
  font-size: 14px;
}

/* Panel Group */
.preview-panels {
  flex: 1;
  min-height: 300px;
}

.panel-left,
.panel-right {
  display: flex;
  flex-direction: column;
  background: #fff;
}

.panel-header {
  padding: 8px 12px;
  background: #fafafa;
  border-bottom: 1px solid #e0e0e0;
  font-size: 13px;
  font-weight: 500;
  color: #666;
}

.panel-content {
  flex: 1;
  position: relative;
  overflow: hidden;
}

/* Resize Handle */
.resize-handle {
  width: 8px;
  background: #e0e0e0;
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s;
}

.resize-handle:hover {
  background: #2196F3;
}

.resize-handle-bar {
  width: 2px;
  height: 40px;
  background: #999;
  border-radius: 1px;
}

.resize-handle:hover .resize-handle-bar {
  background: #fff;
}

/* Part Info */
.part-info {
  padding: 8px 12px;
  background: #f5f5f5;
  border-top: 1px solid #e0e0e0;
  text-align: center;
}

.dimension-label {
  font-size: 13px;
  color: #666;
}

/* Original DXF Viewer */
.original-dxf-viewer {
  background: #fafafa;
}

.viewer-controls {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 4px;
}

.viewer-controls button {
  width: 28px;
  height: 28px;
  border: 1px solid #ddd;
  background: #fff;
  border-radius: 4px;
  cursor: pointer;
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.viewer-controls button:hover {
  background: #f0f0f0;
}

.viewer-legend {
  position: absolute;
  bottom: 8px;
  left: 8px;
  display: flex;
  gap: 12px;
  background: rgba(255, 255, 255, 0.9);
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 12px;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
}

.legend-color {
  width: 12px;
  height: 12px;
  border-radius: 2px;
}

/* Configuration Panel */
.part-configuration-panel {
  padding: 16px;
  background: #f5f5f5;
  border-top: 1px solid #e0e0e0;
}

.config-row {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}

/* Material Selector */
.material-selector {
  display: flex;
  gap: 12px;
}

.selector-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.selector-field label {
  font-size: 12px;
  color: #666;
  font-weight: 500;
}

.selector-field select {
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  background: #fff;
  min-width: 140px;
  font-size: 14px;
}

.selector-field select:disabled {
  background: #f5f5f5;
  color: #999;
}

/* Quantity Field */
.quantity-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.quantity-field label {
  font-size: 12px;
  color: #666;
  font-weight: 500;
}

.quantity-field input {
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  width: 100px;
  font-size: 14px;
}

/* Apply Button */
.apply-button {
  padding: 8px 20px;
  background: #2196F3;
  color: #fff;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.2s;
}

.apply-button:hover:not(:disabled) {
  background: #1976D2;
}

.apply-button:disabled {
  background: #ccc;
  cursor: not-allowed;
}

/* Validation Message */
.validation-message {
  margin-top: 8px;
  font-size: 12px;
  color: #f44336;
}
```

---

## 6. Integration

### 6.1 Cập nhật File Upload Page

```typescript
// Trong component xử lý upload (ví dụ: FileUploadPage.tsx)

import { SplitPreviewPanel } from '@/components/SplitPreviewPanel';

// Khi detect multi-part DXF
const [detectionResult, setDetectionResult] = useState<MultiPartDetectionResult | null>(null);
const [selectedPartIndex, setSelectedPartIndex] = useState<number>(0);
const [partConfigs, setPartConfigs] = useState<Map<number, PartConfiguration>>(new Map());

// Load materials từ database
const [materials, setMaterials] = useState<Material[]>([]);

useEffect(() => {
  // Fetch materials from API/database
  fetchMaterials().then(setMaterials);
}, []);

// Handle part selection
const handlePartSelect = (index: number) => {
  setSelectedPartIndex(index);
};

// Handle configuration apply
const handleApplyConfig = (config: PartConfiguration) => {
  setPartConfigs(prev => {
    const next = new Map(prev);
    next.set(config.partId, config);
    return next;
  });
  
  // Optionally move to next part
  if (selectedPartIndex < detectionResult.parts.length - 1) {
    setSelectedPartIndex(selectedPartIndex + 1);
  }
};

// Render
return (
  <div className="file-upload-page">
    {/* File List */}
    <div className="uploaded-files">
      {/* ... existing file list ... */}
    </div>

    {/* Preview Area */}
    <div className="preview-area">
      {detectionResult && detectionResult.parts.length > 1 ? (
        // Multi-part DXF: Show split preview
        <SplitPreviewPanel
          selectedPart={detectionResult.parts[selectedPartIndex]}
          originalDxfData={detectionResult.originalDxfData}
          materials={materials}
          onApplyConfiguration={handleApplyConfig}
          existingConfig={partConfigs.get(detectionResult.parts[selectedPartIndex].id)}
        />
      ) : (
        // Single-part DXF: Show normal preview
        <PartViewer part={detectionResult?.parts[0]} />
      )}
    </div>
  </div>
);
```

### 6.2 Thứ Tự Implement

1. **Bước 1**: Install `react-resizable-panels`
2. **Bước 2**: Cập nhật types.ts với các interfaces mới
3. **Bước 3**: Cập nhật multiPartDetector.ts để build originalDxfData
4. **Bước 4**: Tạo OriginalDxfViewer component
5. **Bước 5**: Tạo MaterialSelector component
6. **Bước 6**: Tạo PartConfigurationPanel component
7. **Bước 7**: Tạo SplitPreviewPanel component
8. **Bước 8**: Thêm CSS styles
9. **Bước 9**: Integrate vào FileUploadPage
10. **Bước 10**: Test với multi-part DXF files

---

## 7. Test Cases

### 7.1 Unit Tests

```typescript
describe('OriginalDxfViewer', () => {
  it('should highlight selected part entities', () => {
    const originalData = createMockOriginalData();
    const { container } = render(
      <OriginalDxfViewer
        originalData={originalData}
        highlightedPartId={0}
        highlightColor="#2196F3"
      />
    );
    // Verify highlight is applied
  });

  it('should display text entities', () => {
    const originalData = createMockOriginalDataWithText();
    const { container } = render(
      <OriginalDxfViewer
        originalData={originalData}
        highlightedPartId={null}
        showTextEntities={true}
      />
    );
    // Verify text is rendered
  });
});

describe('MaterialSelector', () => {
  it('should show grades when group is selected', () => {
    const materials = createMockMaterials();
    const { getByText, queryByText } = render(
      <MaterialSelector
        materials={materials}
        selected={{ group: 'Steel', grade: '', thickness: 0 }}
        onChange={jest.fn()}
      />
    );
    
    expect(queryByText('SS304')).toBeInTheDocument();
  });
});

describe('SplitPreviewPanel', () => {
  it('should resize panels when handle is dragged', () => {
    // Test panel resize functionality
  });

  it('should call onApplyConfiguration with correct data', () => {
    const onApply = jest.fn();
    // Test apply button
  });
});
```

### 7.2 Integration Tests

```typescript
describe('Multi-part DXF Split Preview', () => {
  it('should switch highlighted part when selection changes', async () => {
    // Upload multi-part DXF
    // Select different parts
    // Verify highlight changes in original view
  });

  it('should persist configuration when moving between parts', async () => {
    // Configure part 1
    // Select part 2
    // Go back to part 1
    // Verify configuration is preserved
  });
});
```

---

## Appendix A: Material Database Schema (Reference)

```sql
CREATE TABLE materials (
  id UUID PRIMARY KEY,
  group_name VARCHAR(50) NOT NULL,  -- 'Steel', 'Aluminum', 'Stainless'
  grade VARCHAR(50) NOT NULL,        -- 'SS304', 'AL6061', 'A36'
  thickness DECIMAL(10,3) NOT NULL,  -- mm
  thickness_display VARCHAR(20),     -- '3mm', '0.125"'
  price_per_kg DECIMAL(10,2),
  density DECIMAL(10,2),             -- kg/m³
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Example data
INSERT INTO materials (group_name, grade, thickness, thickness_display, density) VALUES
('Steel', 'A36', 1.0, '1mm', 7850),
('Steel', 'A36', 2.0, '2mm', 7850),
('Steel', 'A36', 3.0, '3mm', 7850),
('Stainless', 'SS304', 1.0, '1mm', 8000),
('Stainless', 'SS304', 2.0, '2mm', 8000),
('Stainless', 'SS316', 1.5, '1.5mm', 8000),
('Aluminum', 'AL6061-T6', 2.0, '2mm', 2700),
('Aluminum', 'AL5052-H32', 3.0, '3mm', 2680);
```

---

## Appendix B: Keyboard Shortcuts (Future Enhancement)

| Shortcut | Action |
|----------|--------|
| `←` / `→` | Navigate between parts |
| `Enter` | Apply configuration |
| `Tab` | Move to next input |
| `+` / `-` | Zoom in/out |
| `0` | Reset zoom |
| `Space` | Toggle highlight |

---

*Document Version: 1.0*  
*Created: December 2024*  
*For: AI Coder Implementation*

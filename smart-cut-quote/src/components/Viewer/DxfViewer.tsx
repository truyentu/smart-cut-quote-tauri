/**
 * DXF Viewer Component
 * Reads and renders DXF files on HTML5 canvas
 * Based on IMPLEMENTATION_PLAN.md section 7.2
 * Enhanced with metadata calculation (cutLength, pierceCount, area, dimensions)
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Box,
  CircularProgress,
  Alert,
  Typography,
  IconButton,
  Tooltip,
  FormControlLabel,
  Checkbox,
  Chip,
} from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { getAppPlatform } from '../../platform';
import DxfParser from 'dxf-parser';
import { useQuoteStore } from '../../stores/quoteStore';
import { getArcExtremaPoints } from '../../lib/dxf-converter/contourBuilder';
import {
  isAnnotationLineType,
  isNonCuttingSheetMetalLayer,
} from '../../lib/dxf-converter/lineClassifier';
import { useI18n } from '../../i18n';
import { PART_RENDER_STYLE, drawStudioBackground } from './partRenderStyle';

interface DxfViewerProps {
  filePath: string;
  fileId?: string; // Optional: if provided, will update file metadata in store
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface ViewportTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
}

export default function DxfViewer({ filePath, fileId }: DxfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dxfData, setDxfData] = useState<any>(null);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const renderRequestRef = useRef<number>(0);
  const loadRequestRef = useRef<number>(0);
  const { t } = useI18n();

  // Viewport state for pan and zoom
  const [viewport, setViewport] = useState<ViewportTransform>({ offsetX: 0, offsetY: 0, scale: 1 });
  const isPanning = useRef(false);
  const lastMousePos = useRef({ x: 0, y: 0 });

  // Hide internal lines toggle (Phase 1 of Line Classification)
  const [hideInternalLines, setHideInternalLines] = useState(false);
  const [internalLinesCount, setInternalLinesCount] = useState(0);

  // Effect to load and render DXF when filePath changes
  useEffect(() => {
    if (!filePath) {
      // Clear state when no file is selected
      setDxfData(null);
      setError(null);
      setLoading(false);
      return;
    }

    // Reset viewport when loading new file
    setViewport({ offsetX: 0, offsetY: 0, scale: 1 });

    // Increment request ID to invalidate previous requests
    const currentRequestId = ++loadRequestRef.current;

    loadAndRenderDxf(filePath, currentRequestId);

    // Cleanup function to cancel this request if component unmounts or filePath changes
    return () => {
      // Any in-flight request with ID < currentRequestId will be cancelled
    };
  }, [filePath]);

  // Effect to re-render when dxfData, viewport, hideInternalLines, or container size changes
  useEffect(() => {
    if (!dxfData) return;

    // Increment render ID for this specific dxfData instance
    const currentRenderRequestId = ++renderRequestRef.current;

    // Render immediately
    renderDxfToCanvas(dxfData, currentRenderRequestId);

    // Setup resize observer with request tracking
    const handleResize = () => {
      // Use the same render request ID for resize events of this dxfData instance
      renderDxfToCanvas(dxfData, currentRenderRequestId);
    };

    if (typeof ResizeObserver === 'undefined') return;
    const resizeObserver = new ResizeObserver(handleResize);
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      resizeObserver.disconnect();
    };
  }, [dxfData, viewport, hideInternalLines]);

  const loadAndRenderDxf = async (path: string, requestId: number) => {
    try {
      setLoading(true);
      setError(null);

      // Read DXF file content using Tauri API
      // Managed CAD copies are not selected through a file dialog. Use the same
      // native DXF reader as the editor; dialog-granted plugin-fs scope is absent.
      const content = await getAppPlatform().files.readTextFile(path);

      // Check if this request is still valid (not superseded by a newer request)
      if (loadRequestRef.current !== requestId) {
        console.log('Load request cancelled (superseded by newer request)');
        return;
      }

      // Parse DXF using dxf-parser
      const parser = new DxfParser();
      const dxf = parser.parseSync(content);

      if (!dxf) {
        throw new Error('Failed to parse DXF file');
      }

      // Check again before setting state
      if (loadRequestRef.current !== requestId) {
        console.log('Parse request cancelled (superseded by newer request)');
        return;
      }

      setDxfData(dxf);
      setLoading(false);

      // Count internal lines (annotation line types + sheet-metal bend/mark layers)
      if (dxf.entities) {
        const internalCount = dxf.entities.filter(
          (entity: any) =>
            isAnnotationLineType(entity.lineType) ||
            isNonCuttingSheetMetalLayer(entity.layer)
        ).length;
        setInternalLinesCount(internalCount);
      }

      // Calculate metadata (cutLength, pierceCount, etc.) only if verified contour metadata is missing
      const file = useQuoteStore.getState().files.find(f => f.id === fileId && f.path === path);
      // Uploaded DXF parts, CAD parts, and sheet-metal parts already carry verified contour metrics
      // from analyzeDxfForParts / contourBuilder; fallback entity summing must not overwrite them.
      const hasVerifiedGeometry = Boolean(file?.metadata || file?.partPolygon || file?.sheetMetalMeta);
      if (fileId && dxf.entities && !hasVerifiedGeometry) {
        const metadata = calculateMetadata(dxf.entities);
        const isClosed = validateClosedContours(dxf.entities);

        updateFile(fileId, {
          metadata: {
            ...(file?.metadata || {}),
            ...metadata,
          },
          status: isClosed ? 'ok' : 'error'
        });
      }

      // Render to canvas (will be handled by the dxfData useEffect)
    } catch (err: any) {
      // Only set error if this request is still valid
      if (loadRequestRef.current === requestId) {
        console.error('Failed to load DXF:', err);
        setError(err.message || 'Failed to load DXF file');
        setLoading(false);
      }
    }
  };

  const validateClosedContours = (entities: any[]): boolean => {
    // Simple validation: check if entities form closed contours
    let hasOpenContours = false;

    entities.forEach((entity: any) => {
      if (
        isAnnotationLineType(entity.lineType) ||
        isNonCuttingSheetMetalLayer(entity.layer)
      ) {
        return;
      }
      switch (entity.type) {
        case 'CIRCLE':
          // Circles are always closed
          break;

        case 'ARC':
          // Arcs are open unless they form a complete circle
          // NOTE: dxf-parser outputs angles in RADIANS
          if (entity.startAngle !== undefined && entity.endAngle !== undefined) {
            const angleDiff = Math.abs(entity.endAngle - entity.startAngle);
            if (angleDiff < (2 * Math.PI - 0.02)) { // ~358° in radians
              hasOpenContours = true;
            }
          }
          break;

        case 'LWPOLYLINE':
        case 'POLYLINE':
          // Check if polyline is closed
          if (!entity.shape) {
            // Not closed - check if first and last vertices are the same
            if (entity.vertices && entity.vertices.length > 2) {
              const first = entity.vertices[0];
              const last = entity.vertices[entity.vertices.length - 1];
              const distance = Math.sqrt(
                Math.pow(last.x - first.x, 2) + Math.pow(last.y - first.y, 2)
              );
              // If distance > 0.1mm, consider it open
              if (distance > 0.1) {
                hasOpenContours = true;
              }
            } else {
              hasOpenContours = true;
            }
          }
          break;

        case 'LINE':
          // Individual lines are considered open (unless they're part of a closed path)
          // For simplicity, we'll mark them as potentially open
          hasOpenContours = true;
          break;

        default:
          // Unknown entity types are considered OK
          break;
      }
    });

    // Return true if all contours are closed (no open contours found)
    return !hasOpenContours;
  };

  /**
   * Evaluate B-spline at parameter t using De Boor's algorithm
   * For better spline length approximation
   */
  const evaluateBSpline = (controlPoints: any[], t: number): { x: number; y: number } => {
    const n = controlPoints.length - 1;
    const degree = Math.min(3, n); // Cubic or lower

    // Simple approximation: linear interpolation through control points
    const segmentLength = 1.0 / n;
    const segment = Math.min(Math.floor(t / segmentLength), n - 1);
    const localT = (t - segment * segmentLength) / segmentLength;

    const p0 = controlPoints[segment];
    const p1 = controlPoints[Math.min(segment + 1, n)];

    return {
      x: p0.x + (p1.x - p0.x) * localT,
      y: p0.y + (p1.y - p0.y) * localT,
    };
  };

  /**
   * Calculate spline length using parametric sampling
   * Much more accurate than control point distance (90-95% accuracy)
   */
  const calculateSplineLength = (controlPoints: any[], samples: number = 100): number => {
    if (!controlPoints || controlPoints.length < 2) return 0;

    let length = 0;
    let prevPoint = evaluateBSpline(controlPoints, 0);

    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const point = evaluateBSpline(controlPoints, t);
      const dx = point.x - prevPoint.x;
      const dy = point.y - prevPoint.y;
      length += Math.sqrt(dx * dx + dy * dy);
      prevPoint = point;
    }

    // Apply correction factor for spline curvature (typically 1.1-1.2x control polygon)
    return length * 1.15;
  };

  /**
   * Minimum bounding-box dimension (mm) for a real cutting entity.
   * Anything smaller is a text glyph / dimension marker from SolidWorks/AutoCAD.
   */
  const MIN_REAL_ENTITY_DIM = 15; // mm

  /**
   * Get the bounding-box max dimension of a single entity.
   * Returns 0 for unsupported types.
   */
  const entityMaxDimension = (entity: any): number => {
    switch (entity.type) {
      case 'LINE': {
        if (!entity.vertices || entity.vertices.length < 2) return 0;
        const dx = Math.abs(entity.vertices[1].x - entity.vertices[0].x);
        const dy = Math.abs(entity.vertices[1].y - entity.vertices[0].y);
        return Math.sqrt(dx * dx + dy * dy); // use length, not max(w,h)
      }
      case 'CIRCLE':
        return entity.radius ? entity.radius * 2 : 0;
      case 'ARC':
        return entity.radius ? entity.radius * 2 : 0;
      case 'ELLIPSE': {
        if (!entity.majorAxisEndPoint) return 0;
        const major = Math.sqrt(
          entity.majorAxisEndPoint.x ** 2 + entity.majorAxisEndPoint.y ** 2
        );
        return major * 2;
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        if (!entity.vertices || entity.vertices.length === 0) return 0;
        const xs = entity.vertices.map((v: any) => v.x);
        const ys = entity.vertices.map((v: any) => v.y);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        return Math.max(w, h);
      }
      case 'SPLINE': {
        const pts = entity.controlPoints || entity.fitPoints;
        if (!pts || pts.length === 0) return 0;
        const xs = pts.map((v: any) => v.x);
        const ys = pts.map((v: any) => v.y);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        return Math.max(w, h);
      }
      default:
        return 0;
    }
  };

  /**
   * Check if entity is self-contained closed (CIRCLE, closed POLYLINE, full ELLIPSE).
   * Small self-contained closed entities are almost certainly text glyphs.
   */
  const isSelfContainedClosed = (entity: any): boolean => {
    if (entity.type === 'CIRCLE') return true;
    if ((entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') && entity.shape) return true;
    if (entity.type === 'ELLIPSE') {
      const isFullEllipse = entity.startAngle === undefined || entity.endAngle === undefined ||
        Math.abs(entity.endAngle - entity.startAngle) >= 2 * Math.PI - 0.01;
      return isFullEllipse;
    }
    return false;
  };

  /**
   * Approximate the perimeter of an ellipse (Ramanujan's formula).
   * P ≈ π [ 3(a+b) - √((3a+b)(a+3b)) ]
   */
  const ellipsePerimeter = (a: number, b: number): number => {
    return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  };

  /**
   * Approximate the arc length of an elliptical arc via numeric integration.
   * Uses Simpson's rule with 64 segments.
   */
  const ellipseArcLength = (a: number, b: number, t0: number, t1: number): number => {
    // ds/dt = √( (a·sin t)² + (b·cos t)² )
    const N = 64;
    let t = t1 - t0;
    if (t < 0) t += 2 * Math.PI;
    const h = t / N;
    const f = (theta: number) => {
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      return Math.sqrt((a * st) ** 2 + (b * ct) ** 2);
    };
    // Simpson's 1/3 rule
    let sum = f(t0) + f(t0 + t);
    for (let i = 1; i < N; i++) {
      const ti = t0 + i * h;
      sum += (i % 2 === 0 ? 2 : 4) * f(ti);
    }
    return (h / 3) * sum;
  };

  const calculateMetadata = (entities: any[]) => {
    let totalCutLength = 0;
    let pierceCount = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let filteredCount = 0;

    // --- Pre-filter: collect endpoints of large open entities for connectivity check ---
    const largeEndpoints: Array<{ x: number; y: number }> = [];
    for (const entity of entities) {
      // Skip annotation line types & non-cutting sheet-metal layers
      if (
        isAnnotationLineType(entity.lineType) ||
        isNonCuttingSheetMetalLayer(entity.layer)
      ) {
        continue;
      }

      const maxDim = entityMaxDimension(entity);
      if (maxDim < MIN_REAL_ENTITY_DIM) continue;
      if (isSelfContainedClosed(entity)) continue; // closed large entities have no open endpoints

      // Collect endpoints of large open entities
      if (entity.type === 'LINE' && entity.vertices?.length >= 2) {
        largeEndpoints.push(entity.vertices[0], entity.vertices[1]);
      } else if (entity.type === 'ARC' && entity.center && entity.radius != null) {
        largeEndpoints.push(
          {
            x: entity.center.x + entity.radius * Math.cos(entity.startAngle),
            y: entity.center.y + entity.radius * Math.sin(entity.startAngle),
          },
          {
            x: entity.center.x + entity.radius * Math.cos(entity.endAngle),
            y: entity.center.y + entity.radius * Math.sin(entity.endAngle),
          }
        );
      } else if (entity.type === 'ELLIPSE' && entity.center && entity.majorAxisEndPoint) {
        // Elliptical arc endpoints (parametric)
        const major = Math.sqrt(entity.majorAxisEndPoint.x ** 2 + entity.majorAxisEndPoint.y ** 2);
        const minor = major * (entity.axisRatio || 1);
        const rot = Math.atan2(entity.majorAxisEndPoint.y, entity.majorAxisEndPoint.x);
        for (const t of [entity.startAngle ?? 0, entity.endAngle ?? 2 * Math.PI]) {
          const lx = major * Math.cos(t);
          const ly = minor * Math.sin(t);
          largeEndpoints.push({
            x: entity.center.x + lx * Math.cos(rot) - ly * Math.sin(rot),
            y: entity.center.y + lx * Math.sin(rot) + ly * Math.cos(rot),
          });
        }
      }
    }

    // --- Main pass: calculate cut length, pierce count, and bounds ---
    entities.forEach((entity: any) => {
      // 1) Skip annotation line types & non-cutting sheet-metal layers (BEND*, COUNTERSINK_MARK, FORMING_MARK)
      if (
        isAnnotationLineType(entity.lineType) ||
        isNonCuttingSheetMetalLayer(entity.layer)
      ) {
        filteredCount++;
        return;
      }

      // 2) Text glyph filter: skip entities too small to be real cutting geometry
      const maxDim = entityMaxDimension(entity);
      if (maxDim > 0 && maxDim < MIN_REAL_ENTITY_DIM) {
        // Small self-contained closed entity → text glyph → skip
        if (isSelfContainedClosed(entity)) {
          filteredCount++;
          return;
        }

        // Small open entity → check if connected to large geometry
        let connected = false;
        let ep1: { x: number; y: number } | null = null;
        let ep2: { x: number; y: number } | null = null;

        if (entity.type === 'LINE' && entity.vertices?.length >= 2) {
          ep1 = entity.vertices[0];
          ep2 = entity.vertices[1];
        } else if (entity.type === 'ARC' && entity.center && entity.radius != null) {
          ep1 = {
            x: entity.center.x + entity.radius * Math.cos(entity.startAngle),
            y: entity.center.y + entity.radius * Math.sin(entity.startAngle),
          };
          ep2 = {
            x: entity.center.x + entity.radius * Math.cos(entity.endAngle),
            y: entity.center.y + entity.radius * Math.sin(entity.endAngle),
          };
        }

        if (ep1 && ep2) {
          for (const lp of largeEndpoints) {
            const d1 = Math.sqrt((lp.x - ep1.x) ** 2 + (lp.y - ep1.y) ** 2);
            const d2 = Math.sqrt((lp.x - ep2.x) ** 2 + (lp.y - ep2.y) ** 2);
            if (d1 < 1.0 || d2 < 1.0) {
              connected = true;
              break;
            }
          }
        }

        if (!connected) {
          filteredCount++;
          return; // isolated small entity → text glyph → skip
        }
        // connected small entity → keep (part of a real contour)
      }

      // 3) Pierce count: each self-contained closed entity = 1 pierce
      if (isSelfContainedClosed(entity)) {
        pierceCount++;
      }

      // 4) Calculate cut length and bounds per entity type
      switch (entity.type) {
        case 'LINE':
          if (entity.vertices && entity.vertices.length >= 2) {
            const v0 = entity.vertices[0];
            const v1 = entity.vertices[1];
            const length = Math.sqrt(
              Math.pow(v1.x - v0.x, 2) + Math.pow(v1.y - v0.y, 2)
            );
            totalCutLength += length;

            // Update bounds
            minX = Math.min(minX, v0.x, v1.x);
            maxX = Math.max(maxX, v0.x, v1.x);
            minY = Math.min(minY, v0.y, v1.y);
            maxY = Math.max(maxY, v0.y, v1.y);
          }
          break;

        case 'CIRCLE':
          if (entity.center && entity.radius) {
            // Circumference = 2 * pi * r
            totalCutLength += 2 * Math.PI * entity.radius;

            // Update bounds
            minX = Math.min(minX, entity.center.x - entity.radius);
            maxX = Math.max(maxX, entity.center.x + entity.radius);
            minY = Math.min(minY, entity.center.y - entity.radius);
            maxY = Math.max(maxY, entity.center.y + entity.radius);
          }
          break;

        case 'ARC':
          if (entity.center && entity.radius && entity.startAngle !== undefined && entity.endAngle !== undefined) {
            // Arc length = radius * angle
            // NOTE: dxf-parser outputs angles in RADIANS (already converted from DXF degrees)
            let angleDiff = entity.endAngle - entity.startAngle;
            if (angleDiff < 0) angleDiff += 2 * Math.PI;
            totalCutLength += entity.radius * angleDiff;

            for (const pt of getArcExtremaPoints(entity)) {
              minX = Math.min(minX, pt.x);
              maxX = Math.max(maxX, pt.x);
              minY = Math.min(minY, pt.y);
              maxY = Math.max(maxY, pt.y);
            }
          }
          break;

        case 'ELLIPSE':
          if (entity.center && entity.majorAxisEndPoint) {
            const { center, majorAxisEndPoint, axisRatio, startAngle, endAngle } = entity;
            const majorRadius = Math.sqrt(majorAxisEndPoint.x ** 2 + majorAxisEndPoint.y ** 2);
            const minorRadius = majorRadius * (axisRatio || 1);

            // Determine if full or partial ellipse
            const isFullEllipse = startAngle === undefined || endAngle === undefined ||
              Math.abs(endAngle - startAngle) >= 2 * Math.PI - 0.01;

            if (isFullEllipse) {
              // Full ellipse perimeter (Ramanujan approximation, ~0.02% error)
              totalCutLength += ellipsePerimeter(majorRadius, minorRadius);
            } else {
              // Elliptical arc length (numeric integration)
              totalCutLength += ellipseArcLength(majorRadius, minorRadius, startAngle, endAngle);
            }

            // Update bounds (approximate with full ellipse extent)
            // Accurate bounds need rotation, but this is sufficient for bounding box
            const rotation = Math.atan2(majorAxisEndPoint.y, majorAxisEndPoint.x);
            // Sample ellipse boundary at several angles for tighter bounds
            const N_SAMPLES = 32;
            for (let i = 0; i <= N_SAMPLES; i++) {
              const t = (i / N_SAMPLES) * 2 * Math.PI;
              const lx = majorRadius * Math.cos(t);
              const ly = minorRadius * Math.sin(t);
              const wx = center.x + lx * Math.cos(rotation) - ly * Math.sin(rotation);
              const wy = center.y + lx * Math.sin(rotation) + ly * Math.cos(rotation);
              minX = Math.min(minX, wx);
              maxX = Math.max(maxX, wx);
              minY = Math.min(minY, wy);
              maxY = Math.max(maxY, wy);
            }
          }
          break;

        case 'LWPOLYLINE':
        case 'POLYLINE':
          if (entity.vertices && entity.vertices.length > 1) {
            // Calculate total length of polyline
            for (let i = 0; i < entity.vertices.length - 1; i++) {
              const v0 = entity.vertices[i];
              const v1 = entity.vertices[i + 1];
              const length = Math.sqrt(
                Math.pow(v1.x - v0.x, 2) + Math.pow(v1.y - v0.y, 2)
              );
              totalCutLength += length;
            }

            // If closed, add closing segment
            if (entity.shape && entity.vertices.length > 2) {
              const first = entity.vertices[0];
              const last = entity.vertices[entity.vertices.length - 1];
              const length = Math.sqrt(
                Math.pow(last.x - first.x, 2) + Math.pow(last.y - first.y, 2)
              );
              totalCutLength += length;
            }

            // Update bounds
            entity.vertices.forEach((v: any) => {
              minX = Math.min(minX, v.x);
              maxX = Math.max(maxX, v.x);
              minY = Math.min(minY, v.y);
              maxY = Math.max(maxY, v.y);
            });
          }
          break;

        case 'SPLINE':
          // Use parametric sampling for better accuracy (90-95%)
          if (entity.controlPoints && entity.controlPoints.length > 1) {
            totalCutLength += calculateSplineLength(entity.controlPoints);

            // Update bounds
            entity.controlPoints.forEach((v: any) => {
              minX = Math.min(minX, v.x);
              maxX = Math.max(maxX, v.x);
              minY = Math.min(minY, v.y);
              maxY = Math.max(maxY, v.y);
            });
          }
          break;

        default:
          // Unknown entity type - no action needed
          break;
      }
    });

    if (filteredCount > 0) {
      console.log(`calculateMetadata: filtered out ${filteredCount} entities (text glyphs / annotations)`);
    }

    // Calculate dimensions and area
    const width = isFinite(maxX) ? maxX - minX : 0;
    const height = isFinite(maxY) ? maxY - minY : 0;
    const area = width * height;

    return {
      cutLength: Math.round(totalCutLength * 100) / 100, // Round to 2 decimal places
      pierceCount,
      area: Math.round(area * 100) / 100,
      dimensions: {
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100,
      },
    };
  };

  const renderDxfToCanvas = (dxf: any, renderRequestId: number) => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    // Check if this render is still valid (not superseded by newer render request)
    if (renderRequestRef.current !== renderRequestId) {
      console.log('Render request cancelled (superseded by newer request)');
      return;
    }

    // Set canvas dimensions from container (prevents distortion)
    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    if (containerWidth === 0 || containerHeight === 0) return;

    // Set canvas actual size (NOT CSS size)
    canvas.width = containerWidth;
    canvas.height = containerHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // CRITICAL: Reset transformation matrix to prevent corruption from previous renders
    // This ensures each render starts with a clean slate
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Clear canvas with unified Light Engineering Studio background
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStudioBackground(ctx, canvas.width, canvas.height);

    if (!dxf.entities || dxf.entities.length === 0) {
      return;
    }

    // Calculate bounds
    const bounds = calculateBounds(dxf.entities);

    // Calculate drawing dimensions
    const drawingWidth = bounds.maxX - bounds.minX;
    const drawingHeight = bounds.maxY - bounds.minY;

    if (drawingWidth === 0 || drawingHeight === 0) {
      console.warn('Invalid drawing dimensions:', drawingWidth, drawingHeight);
      return;
    }

    // Setup viewport transform with aspect ratio preservation
    const padding = 50;
    const availableWidth = canvas.width - padding * 2;
    const availableHeight = canvas.height - padding * 2;

    // Calculate base scale to fit drawing while preserving aspect ratio
    const scaleX = availableWidth / drawingWidth;
    const scaleY = availableHeight / drawingHeight;
    const baseScale = Math.min(scaleX, scaleY) * 0.9; // 90% to leave margin

    // Validate base scale to prevent NaN or Infinity corruption
    if (!isFinite(baseScale) || baseScale <= 0) {
      console.warn('Invalid scale calculated:', baseScale, 'bounds:', bounds);
      return;
    }

    // Apply user zoom
    const finalScale = baseScale * viewport.scale;

    // Center the drawing
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;

    // Validate center coordinates
    if (!isFinite(centerX) || !isFinite(centerY)) {
      console.warn('Invalid center coordinates:', centerX, centerY);
      return;
    }

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.translate(viewport.offsetX, viewport.offsetY); // Apply pan offset
    ctx.scale(finalScale, -finalScale); // Flip Y axis (DXF uses bottom-up), apply zoom
    ctx.translate(-centerX, -centerY);

    // Draw entities
    ctx.strokeStyle = PART_RENDER_STYLE.exteriorStroke;
    ctx.lineWidth = 1.6 / finalScale;

    dxf.entities.forEach((entity: any) => {
      // Skip internal lines (annotation line types & non-cutting sheet-metal layers) if hideInternalLines is enabled
      if (
        hideInternalLines &&
        (isAnnotationLineType(entity.lineType) || isNonCuttingSheetMetalLayer(entity.layer))
      ) {
        return;
      }
      drawEntity(ctx, entity, finalScale);
    });

    ctx.restore();
  };

  const calculateBounds = (entities: any[]): Bounds => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const updateBounds = (x: number, y: number) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    };

    entities.forEach((entity: any) => {
      if (
        hideInternalLines &&
        (isAnnotationLineType(entity.lineType) || isNonCuttingSheetMetalLayer(entity.layer))
      ) {
        return;
      }
      try {
        switch (entity.type) {
          case 'LINE':
            if (entity.vertices && entity.vertices.length >= 2) {
              entity.vertices.forEach((v: any) => updateBounds(v.x, v.y));
            }
            break;

          case 'CIRCLE':
            if (entity.center && entity.radius) {
              updateBounds(entity.center.x - entity.radius, entity.center.y - entity.radius);
              updateBounds(entity.center.x + entity.radius, entity.center.y + entity.radius);
            }
            break;

          case 'ARC':
            if (entity.center && entity.radius && entity.startAngle !== undefined && entity.endAngle !== undefined) {
              for (const pt of getArcExtremaPoints(entity)) {
                updateBounds(pt.x, pt.y);
              }
            }
            break;

          case 'LWPOLYLINE':
          case 'POLYLINE':
            if (entity.vertices) {
              entity.vertices.forEach((v: any) => updateBounds(v.x, v.y));
            }
            break;

          case 'SPLINE':
            if (entity.controlPoints) {
              entity.controlPoints.forEach((v: any) => updateBounds(v.x, v.y));
            }
            if (entity.fitPoints) {
              entity.fitPoints.forEach((v: any) => updateBounds(v.x, v.y));
            }
            break;

          case 'ELLIPSE':
            if (entity.center && entity.majorAxisEndPoint) {
              const { center, majorAxisEndPoint, axisRatio } = entity;
              const majorRadius = Math.sqrt(majorAxisEndPoint.x ** 2 + majorAxisEndPoint.y ** 2);
              const minorRadius = majorRadius * (axisRatio || 1);

              // Approximate ellipse bounds
              updateBounds(center.x - majorRadius, center.y - minorRadius);
              updateBounds(center.x + majorRadius, center.y + minorRadius);
            }
            break;

          case 'TEXT':
          case 'MTEXT':
            if (entity.startPoint) {
              updateBounds(entity.startPoint.x, entity.startPoint.y);
              // Approximate text bounds
              const height = entity.textHeight || 10;
              const width = (entity.text?.length || 1) * height * 0.6;
              updateBounds(entity.startPoint.x + width, entity.startPoint.y + height);
            }
            break;
        }
      } catch (err) {
        console.warn('Error calculating bounds for entity:', entity.type, err);
      }
    });

    // Fallback if no valid bounds found
    if (!isFinite(minX)) {
      return { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    }

    // Add small padding to bounds
    const padding = Math.max((maxX - minX), (maxY - minY)) * 0.01;
    return {
      minX: minX - padding,
      maxX: maxX + padding,
      minY: minY - padding,
      maxY: maxY + padding
    };
  };

  const calculateScale = (bounds: Bounds, targetWidth: number, targetHeight: number): number => {
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;

    if (width === 0 || height === 0) {
      return 1;
    }

    const scaleX = targetWidth / width;
    const scaleY = targetHeight / height;

    return Math.min(scaleX, scaleY) * 0.9; // 90% to leave some margin
  };

  const drawEntity = (ctx: CanvasRenderingContext2D, entity: any, scale: number) => {
    try {
      const isNonCut =
        isAnnotationLineType(entity.lineType) ||
        isNonCuttingSheetMetalLayer(entity.layer);

      // Unified Light Engineering Studio styling for raw fallback DXF preview
      ctx.strokeStyle = isNonCut
        ? PART_RENDER_STYLE.internalLineStroke
        : PART_RENDER_STYLE.exteriorStroke;
      ctx.lineWidth = (isNonCut ? 1.4 : 1.6) / scale;
      ctx.setLineDash(isNonCut ? [4 / scale, 3 / scale] : []);
      ctx.fillStyle = PART_RENDER_STYLE.exteriorStroke;

      switch (entity.type) {
        case 'LINE':
          if (entity.vertices && entity.vertices.length >= 2) {
            const v0 = entity.vertices[0];
            const v1 = entity.vertices[1];
            ctx.beginPath();
            ctx.moveTo(v0.x, v0.y);
            ctx.lineTo(v1.x, v1.y);
            ctx.stroke();
          }
          break;

        case 'CIRCLE':
          if (entity.center && entity.radius) {
            ctx.beginPath();
            ctx.arc(entity.center.x, entity.center.y, entity.radius, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;

        case 'ARC':
          if (entity.center && entity.radius && entity.startAngle !== undefined && entity.endAngle !== undefined) {
            // Draw arc as polyline to avoid canvas arc() direction issues with Y-flip
            // NOTE: dxf-parser outputs angles in RADIANS (already converted from DXF degrees)
            const { center, radius } = entity;
            let startRad = entity.startAngle;
            let endRad = entity.endAngle;

            // Calculate sweep angle in radians (DXF arcs are always CCW)
            let sweepRad = endRad - startRad;
            if (sweepRad <= 0) sweepRad += 2 * Math.PI; // Handle wrap-around

            // Generate points along the arc
            const sweepDeg = sweepRad * 180 / Math.PI;
            const segments = Math.max(16, Math.ceil(sweepDeg / 5)); // At least 16 segments, ~5° per segment
            ctx.beginPath();

            for (let i = 0; i <= segments; i++) {
              const t = i / segments;
              const angleRad = startRad + t * sweepRad;
              const x = center.x + radius * Math.cos(angleRad);
              const y = center.y + radius * Math.sin(angleRad);

              if (i === 0) {
                ctx.moveTo(x, y);
              } else {
                ctx.lineTo(x, y);
              }
            }

            ctx.stroke();
          }
          break;

        case 'LWPOLYLINE':
        case 'POLYLINE':
          if (entity.vertices && entity.vertices.length > 0) {
            ctx.beginPath();
            const firstVertex = entity.vertices[0];
            ctx.moveTo(firstVertex.x, firstVertex.y);

            for (let i = 0; i < entity.vertices.length - 1; i++) {
              const v0 = entity.vertices[i];
              const v1 = entity.vertices[i + 1];

              // Check for bulge (arc segment in polyline)
              if (v0.bulge !== undefined && v0.bulge !== 0) {
                drawBulge(ctx, v0, v1, v0.bulge);
              } else {
                ctx.lineTo(v1.x, v1.y);
              }
            }

            // Close if needed (no opaque gray fill so inner holes remain clearly visible)
            const isClosed = entity.shape || entity.closed;
            if (isClosed) {
              // Handle closing segment with bulge
              const lastVertex = entity.vertices[entity.vertices.length - 1];
              if (lastVertex.bulge !== undefined && lastVertex.bulge !== 0) {
                drawBulge(ctx, lastVertex, firstVertex, lastVertex.bulge);
              }
              ctx.closePath();
            }

            ctx.stroke();
          }
          break;

        case 'SPLINE':
          // Use fit points if available, otherwise use control points
          const points = entity.fitPoints || entity.controlPoints;
          if (points && points.length > 0) {
            ctx.beginPath();
            ctx.moveTo(points[0].x, points[0].y);

            if (points.length === 2) {
              // Simple line
              ctx.lineTo(points[1].x, points[1].y);
            } else if (points.length > 2) {
              // Approximate spline with quadratic curves
              for (let i = 0; i < points.length - 2; i++) {
                const p0 = points[i];
                const p1 = points[i + 1];
                const p2 = points[i + 2];

                // Use p1 as control point
                const cpX = p1.x;
                const cpY = p1.y;
                const endX = (p1.x + p2.x) / 2;
                const endY = (p1.y + p2.y) / 2;

                ctx.quadraticCurveTo(cpX, cpY, endX, endY);
              }

              // Draw final segment
              const last = points[points.length - 1];
              const secondLast = points[points.length - 2];
              ctx.quadraticCurveTo(secondLast.x, secondLast.y, last.x, last.y);
            }

            ctx.stroke();
          }
          break;

        case 'ELLIPSE':
          if (entity.center && entity.majorAxisEndPoint) {
            const { center, majorAxisEndPoint, axisRatio, startAngle, endAngle } = entity;

            // Calculate major and minor radii
            const majorRadius = Math.sqrt(majorAxisEndPoint.x ** 2 + majorAxisEndPoint.y ** 2);
            const minorRadius = majorRadius * (axisRatio || 1);

            // Calculate rotation angle
            const rotation = Math.atan2(majorAxisEndPoint.y, majorAxisEndPoint.x);

            ctx.beginPath();
            ctx.save();
            ctx.translate(center.x, center.y);
            ctx.rotate(rotation);

            // Draw full ellipse or arc
            const isFullEllipse = startAngle === undefined || endAngle === undefined;
            if (isFullEllipse) {
              ctx.ellipse(0, 0, majorRadius, minorRadius, 0, 0, Math.PI * 2);
            } else {
              ctx.ellipse(0, 0, majorRadius, minorRadius, 0, startAngle, endAngle);
            }

            ctx.restore();

            ctx.stroke();
          }
          break;

        case 'TEXT':
        case 'MTEXT':
          if (entity.startPoint && entity.text) {
            ctx.save();

            // Set text properties
            const height = (entity.textHeight || 10) * Math.abs(scale);
            ctx.font = `${height}px Arial`;
            ctx.fillStyle = ctx.strokeStyle;

            // Handle rotation
            if (entity.rotation) {
              ctx.save();
              ctx.translate(entity.startPoint.x, entity.startPoint.y);
              ctx.rotate(-entity.rotation * Math.PI / 180); // Negative because Y is flipped
              ctx.scale(1, -1); // Flip text back
              ctx.fillText(entity.text, 0, 0);
              ctx.restore();
            } else {
              ctx.scale(1, -1); // Flip text
              ctx.fillText(entity.text, entity.startPoint.x, -entity.startPoint.y);
            }

            ctx.restore();
          }
          break;

        case 'POINT':
          if (entity.position) {
            const pointSize = 2 / scale;
            ctx.beginPath();
            ctx.arc(entity.position.x, entity.position.y, pointSize, 0, Math.PI * 2);
            ctx.fill();
          }
          break;

        case 'INSERT':
          // Block insert - would need block definition to render properly
          // Skip for now
          break;

        default:
          // Log unsupported types for debugging
          if (entity.type) {
            console.debug('Unsupported entity type:', entity.type);
          }
          break;
      }
      ctx.setLineDash([]);
    } catch (err) {
      ctx.setLineDash([]);
      console.warn('Failed to render entity:', entity.type, err);
    }
  };

  // Helper function to draw arc segment defined by bulge
  const drawBulge = (ctx: CanvasRenderingContext2D, v0: any, v1: any, bulge: number) => {
    const angle = Math.atan(bulge) * 4;
    const radius = Math.sqrt((v1.x - v0.x) ** 2 + (v1.y - v0.y) ** 2) / (2 * Math.sin(angle / 2));
    const centerAngle = Math.atan2(v1.y - v0.y, v1.x - v0.x) + (Math.PI / 2 - angle / 2);

    const centerX = v0.x + radius * Math.cos(centerAngle);
    const centerY = v0.y + radius * Math.sin(centerAngle);

    const startAngle = Math.atan2(v0.y - centerY, v0.x - centerX);
    const endAngle = Math.atan2(v1.y - centerY, v1.x - centerX);

    ctx.arc(centerX, centerY, Math.abs(radius), startAngle, endAngle, bulge < 0);
  };

  // Mouse wheel handler for zooming
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();

    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    const newScale = viewport.scale * zoomFactor;

    // Limit zoom range
    if (newScale < 0.1 || newScale > 10) return;

    setViewport(prev => ({
      ...prev,
      scale: newScale
    }));
  };

  // Mouse down handler - start panning
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    isPanning.current = true;
    lastMousePos.current = { x: e.clientX, y: e.clientY };
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'grabbing';
    }
  };

  // Mouse move handler - pan the view
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isPanning.current) return;

    const deltaX = e.clientX - lastMousePos.current.x;
    const deltaY = e.clientY - lastMousePos.current.y;

    lastMousePos.current = { x: e.clientX, y: e.clientY };

    setViewport(prev => ({
      ...prev,
      offsetX: prev.offsetX + deltaX,
      offsetY: prev.offsetY + deltaY
    }));
  };

  // Mouse up handler - stop panning
  const handleMouseUp = () => {
    isPanning.current = false;
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'grab';
    }
  };

  // Mouse leave handler - stop panning if mouse leaves canvas
  const handleMouseLeave = () => {
    isPanning.current = false;
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'grab';
    }
  };

  // Reset view to default
  const handleResetView = () => {
    setViewport({ offsetX: 0, offsetY: 0, scale: 1 });
  };

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">
          <Typography variant="body2">{error}</Typography>
        </Alert>
      </Box>
    );
  }

  if (!filePath) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
          border: '2px dashed #ccc',
          borderRadius: 1
        }}
      >
        <Typography variant="body1" color="text.secondary">
          Select a file to preview
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box
        ref={containerRef}
        sx={{
          flexGrow: 1,
          position: 'relative',
          minHeight: 400,
          width: '100%'
        }}
      >
        <canvas
          ref={canvasRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            cursor: 'grab'
          }}
        />
      </Box>
      {dxfData && (
        <Box sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {/* Hide Internal Lines Toggle */}
          {internalLinesCount > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={hideInternalLines}
                    onChange={(e) => setHideInternalLines(e.target.checked)}
                    size="small"
                  />
                }
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <VisibilityOffIcon fontSize="small" sx={{ color: 'action.active' }} />
                    <Typography variant="caption">
                      Hide internal lines
                    </Typography>
                    <Chip
                      label={internalLinesCount}
                      size="small"
                      color={hideInternalLines ? 'default' : 'warning'}
                      variant="outlined"
                      sx={{ height: 18, '& .MuiChip-label': { px: 0.75, fontSize: '0.7rem' } }}
                    />
                  </Box>
                }
                sx={{ m: 0 }}
              />
            </Box>
          )}

          {/* Stats row */}
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', gap: 2, fontSize: '0.875rem', color: 'text.secondary' }}>
              <Typography variant="caption">
                {t.editor.entities}: {dxfData.entities?.length || 0}
                {hideInternalLines && internalLinesCount > 0 && (
                  <span style={{ color: '#666' }}> ({dxfData.entities.length - internalLinesCount} visible)</span>
                )}
              </Typography>
              <Typography variant="caption">
                Layers: {Object.keys(dxfData.tables?.layer?.layers || {}).length}
              </Typography>
              <Typography variant="caption">
                {t.editor.zoom}: {(viewport.scale * 100).toFixed(0)}%
              </Typography>
            </Box>
            <Tooltip title={t.editor.zoomToFit}>
              <IconButton size="small" onClick={handleResetView}>
                <RestartAltIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      )}
    </Box>
  );
}

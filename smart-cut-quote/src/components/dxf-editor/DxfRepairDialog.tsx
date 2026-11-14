/**
 * DXF Repair Dialog
 * Full-screen dialog wrapper for DxfRepairEditor
 * Handles loading DXF files and saving repaired entities
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  Box,
  CircularProgress,
  Alert,
  Button,
  Typography,
} from '@mui/material';
import { DxfRepairEditor } from './DxfRepairEditor';
import { useI18n } from '../../i18n';
import type { CADEntity, PartIsolationInfo } from '../../lib/dxf-editor/types';
import { generateDxfContent } from '../../lib/dxf-editor/utils';
import { parseDxfFile } from '../../services/dxfParserService';
import { invoke } from '@tauri-apps/api/core';

// ============================================================================
// Duplicate Entity Detection & Removal for CADEntity
// ============================================================================

/**
 * Check if two CAD entities have the same geometry
 */
function areCADEntitiesGeometricallyEqual(a: CADEntity, b: CADEntity, tolerance: number = 0.01): boolean {
  // Must be same type
  if (a.type !== b.type) return false;

  switch (a.type) {
    case 'LINE': {
      const lineA = a;
      const lineB = b as typeof a;

      // Check both directions (A→B or B→A)
      const sameDirection =
        Math.abs(lineA.start.x - lineB.start.x) < tolerance &&
        Math.abs(lineA.start.y - lineB.start.y) < tolerance &&
        Math.abs(lineA.end.x - lineB.end.x) < tolerance &&
        Math.abs(lineA.end.y - lineB.end.y) < tolerance;

      const reversedDirection =
        Math.abs(lineA.start.x - lineB.end.x) < tolerance &&
        Math.abs(lineA.start.y - lineB.end.y) < tolerance &&
        Math.abs(lineA.end.x - lineB.start.x) < tolerance &&
        Math.abs(lineA.end.y - lineB.start.y) < tolerance;

      return sameDirection || reversedDirection;
    }

    case 'POLYLINE': {
      const polyA = a;
      const polyB = b as typeof a;

      // Must have same vertex count
      if (polyA.vertices.length !== polyB.vertices.length) return false;
      if (polyA.vertices.length === 0) return false;

      const vertexCount = polyA.vertices.length;

      // Try direct match
      let directMatch = true;
      for (let i = 0; i < vertexCount; i++) {
        if (Math.abs(polyA.vertices[i].x - polyB.vertices[i].x) > tolerance ||
            Math.abs(polyA.vertices[i].y - polyB.vertices[i].y) > tolerance) {
          directMatch = false;
          break;
        }
      }
      if (directMatch) return true;

      // For closed polylines, try rotated match (different starting vertex)
      if (polyA.closed || polyB.closed) {
        for (let offset = 1; offset < vertexCount; offset++) {
          let rotatedMatch = true;
          for (let i = 0; i < vertexCount; i++) {
            const j = (i + offset) % vertexCount;
            if (Math.abs(polyA.vertices[i].x - polyB.vertices[j].x) > tolerance ||
                Math.abs(polyA.vertices[i].y - polyB.vertices[j].y) > tolerance) {
              rotatedMatch = false;
              break;
            }
          }
          if (rotatedMatch) return true;
        }
      }

      return false;
    }

    case 'CIRCLE': {
      const circleA = a;
      const circleB = b as typeof a;
      return Math.abs(circleA.center.x - circleB.center.x) < tolerance &&
             Math.abs(circleA.center.y - circleB.center.y) < tolerance &&
             Math.abs(circleA.radius - circleB.radius) < tolerance;
    }

    case 'ARC': {
      const arcA = a;
      const arcB = b as typeof a;
      return Math.abs(arcA.center.x - arcB.center.x) < tolerance &&
             Math.abs(arcA.center.y - arcB.center.y) < tolerance &&
             Math.abs(arcA.radius - arcB.radius) < tolerance &&
             Math.abs(arcA.startAngle - arcB.startAngle) < 0.01 &&
             Math.abs(arcA.endAngle - arcB.endAngle) < 0.01;
    }

    default:
      return false;
  }
}

/**
 * Remove duplicate CAD entities from array
 * Keeps the first occurrence, removes subsequent duplicates
 */
function removeDuplicateCADEntities(
  entities: CADEntity[],
  tolerance: number = 0.01
): { entities: CADEntity[]; removedCount: number } {
  const result: CADEntity[] = [];
  let removedCount = 0;

  for (const entity of entities) {
    // Check if this entity is duplicate of any already added
    let isDuplicate = false;

    for (const existing of result) {
      if (areCADEntitiesGeometricallyEqual(entity, existing, tolerance)) {
        isDuplicate = true;
        removedCount++;
        break;
      }
    }

    if (!isDuplicate) {
      result.push(entity);
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================

/**
 * Get all coordinate points from a CADEntity for bounding box filtering
 */
function getEntityPoints(entity: CADEntity): { x: number; y: number }[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];
    case 'CIRCLE':
      // Use bounding box corners of circle
      return [
        { x: entity.center.x - entity.radius, y: entity.center.y - entity.radius },
        { x: entity.center.x + entity.radius, y: entity.center.y + entity.radius },
      ];
    case 'ARC':
      // Use center and endpoints of arc
      return [
        { x: entity.center.x - entity.radius, y: entity.center.y - entity.radius },
        { x: entity.center.x + entity.radius, y: entity.center.y + entity.radius },
      ];
    case 'POLYLINE':
      return entity.vertices;
    default:
      return [];
  }
}

// Re-export PartIsolationInfo for consumers
export type { PartIsolationInfo } from '../../lib/dxf-editor/types';

interface DxfRepairDialogProps {
  open: boolean;
  filePath: string | null;
  /** Part isolation info for editing a specific part from multi-part DXF */
  partIsolation?: PartIsolationInfo;
  onClose: () => void;
  onSave?: (filePath: string) => void;
  /** Callback when save completes, returns updated file info for re-parsing */
  onSaveComplete?: (filePath: string, partIndex?: number) => void;
}

export function DxfRepairDialog({
  open,
  filePath,
  partIsolation,
  onClose,
  onSave,
  onSaveComplete,
}: DxfRepairDialogProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entities, setEntities] = useState<CADEntity[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const { t } = useI18n();
  // Store all original entities for merging when saving with Part Isolation
  const [allOriginalEntities, setAllOriginalEntities] = useState<CADEntity[]>([]);
  // Track previous open state to detect when dialog opens
  const wasOpenRef = useRef(false);

  // Load DXF file when dialog opens (always reload from disk)
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;

    if (justOpened && filePath) {
      // Always reload when dialog opens (open transitions from false to true)
      // This ensures we get the latest file content from disk
      loadDxfFile(filePath);
    } else if (!open) {
      // Reset state when dialog closes
      setEntities([]);
      setAllOriginalEntities([]);
      setError(null);
      setFileName('');
    }
  }, [open, filePath]);

  const loadDxfFile = async (path: string) => {
    setLoading(true);
    setError(null);

    try {
      // Parse DXF file using existing service
      const parsed = await parseDxfFile(path);

      // Extract filename from path
      const name = path.split(/[/\\]/).pop() || path;
      setFileName(name);

      // Convert DxfEntity (from dxfHealing) to CADEntity format
      // DxfEntity has: id, type, layer, vertices, color, selected, metadata
      const cadEntities: CADEntity[] = parsed.entities.map((entity) => {
        const baseProps = {
          id: entity.id,
          layer: entity.layer || '0',
          color: `#${entity.color.toString(16).padStart(6, '0')}`,
          visible: true,
          locked: false,
        };

        // Convert based on entity type
        switch (entity.type) {
          case 'LINE':
            if (entity.vertices.length >= 2) {
              return {
                ...baseProps,
                type: 'LINE' as const,
                start: { x: entity.vertices[0].x, y: entity.vertices[0].y },
                end: { x: entity.vertices[1].x, y: entity.vertices[1].y },
              };
            }
            break;

          case 'CIRCLE':
            // Read center and radius from metadata (stored during parse)
            // Fallback to calculating from vertices for backwards compatibility
            if (entity.metadata?.center && entity.metadata?.radius) {
              return {
                ...baseProps,
                type: 'CIRCLE' as const,
                center: { x: entity.metadata.center.x, y: entity.metadata.center.y },
                radius: entity.metadata.radius,
              };
            } else if (entity.vertices.length >= 2) {
              // Legacy fallback: calculate from first two vertices
              const center = entity.vertices[0];
              const pointOnCircle = entity.vertices[1];
              const radius = Math.sqrt(
                Math.pow(pointOnCircle.x - center.x, 2) +
                Math.pow(pointOnCircle.y - center.y, 2)
              );
              return {
                ...baseProps,
                type: 'CIRCLE' as const,
                center: { x: center.x, y: center.y },
                radius,
              };
            }
            break;

          case 'ARC':
            // Read arc parameters from metadata (stored during parse)
            // Fallback to calculating from vertices for backwards compatibility
            if (entity.metadata?.center && entity.metadata?.radius !== undefined) {
              return {
                ...baseProps,
                type: 'ARC' as const,
                center: { x: entity.metadata.center.x, y: entity.metadata.center.y },
                radius: entity.metadata.radius,
                startAngle: entity.metadata.startAngle || 0,
                endAngle: entity.metadata.endAngle || Math.PI * 2,
              };
            } else if (entity.vertices.length >= 3) {
              // Legacy fallback: calculate from vertices
              const center = entity.vertices[0];
              const startPoint = entity.vertices[1];
              const endPoint = entity.vertices[entity.vertices.length - 1];
              const radius = Math.sqrt(
                Math.pow(startPoint.x - center.x, 2) +
                Math.pow(startPoint.y - center.y, 2)
              );
              const startAngle = Math.atan2(startPoint.y - center.y, startPoint.x - center.x);
              const endAngle = Math.atan2(endPoint.y - center.y, endPoint.x - center.x);
              return {
                ...baseProps,
                type: 'ARC' as const,
                center: { x: center.x, y: center.y },
                radius,
                startAngle,
                endAngle,
              };
            }
            break;

          case 'POLYLINE':
          case 'LWPOLYLINE':
            if (entity.vertices.length >= 2) {
              return {
                ...baseProps,
                type: 'POLYLINE' as const,
                vertices: entity.vertices.map(v => ({ x: v.x, y: v.y })),
                closed: entity.metadata?.closed || false,
              };
            }
            break;
        }

        // Default: treat as polyline
        return {
          ...baseProps,
          type: 'POLYLINE' as const,
          vertices: entity.vertices.map(v => ({ x: v.x, y: v.y })),
          closed: entity.metadata?.closed || false,
        };
      });

      // DEBUG: Temporarily skip dedup to isolate whether dedup is causing missing edges
      const { entities: deduplicatedEntities, removedCount } = removeDuplicateCADEntities(cadEntities, 0.01);
      if (removedCount > 0) {
        console.log(`🔧 [DEDUP] Would remove ${removedCount} duplicate entities from ${name}`);
      }
      console.log(`🔍 [DEBUG] cadEntities=${cadEntities.length}, afterDedup=${deduplicatedEntities.length}, removed=${removedCount}`);

      // === DIAGNOSTIC: H9 (duplicate IDs) ===
      {
        const idMap: Record<string, number> = {};
        for (const e of cadEntities) {
          idMap[e.id] = (idMap[e.id] || 0) + 1;
        }
        const duplicateIds = Object.entries(idMap).filter(([, count]) => count > 1);
        const uniqueCount = Object.keys(idMap).length;

        const diagData = {
          file: name,
          totalEntities: cadEntities.length,
          uniqueIds: uniqueCount,
          duplicateIdCount: duplicateIds.length,
          missingDueToReactDedup: cadEntities.length - uniqueCount,
          duplicateSamples: duplicateIds.slice(0, 20).map(([id, count]) => ({ id, count })),
        };
        invoke('write_dxf_file', {
          path: 'E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/debug_output/diag_editor.json',
          content: JSON.stringify(diagData, null, 2),
        }).catch(err => console.error('[DIAG] Failed to write diag file:', err));
      }
      // === END DIAGNOSTIC ===

      // Store all entities (deduplicated) for merging when saving with Part Isolation
      setAllOriginalEntities(cadEntities); // DEBUG: use raw, no dedup

      // Show all entities in editor regardless of part isolation
      // The editor displays "Editing Part N" label so user knows context.
      // Filtering by bbox/IDs causes shared edges between adjacent parts to disappear.
      // Validation false-positives from internal lines are handled by lineType filtering.
      setEntities(cadEntities); // DEBUG: use raw, no dedup
    } catch (err) {
      console.error('Failed to load DXF file:', err);
      setError(err instanceof Error ? err.message : 'Failed to load DXF file');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = useCallback(async (repairedEntities: CADEntity[]) => {
    if (!filePath) return;

    try {
      let entitiesToSave: CADEntity[];

      console.log('🔧 handleSave called with:', {
        repairedEntitiesCount: repairedEntities.length,
        allOriginalEntitiesCount: allOriginalEntities.length,
        hasPartIsolation: !!partIsolation,
        partIsolationPartIndex: partIsolation?.partIndex,
      });

      // SIMPLIFIED: Since we apply deduplication when loading, and the editor
      // contains ALL entities from the file (deduplicated), we should save
      // ALL repaired entities regardless of Part Isolation mode.
      //
      // The previous merge logic was causing bugs where:
      // 1. Deleted entities would reappear due to ID mismatches after dedup
      // 2. Part Isolation bounding box didn't match after geometry changes
      //
      // When Part Isolation is active, editor shows ALL entities from the file.
      // Save all repaired entities directly — no merge needed.
      entitiesToSave = repairedEntities;

      console.log('💾 Saving all repaired entities:', {
        count: entitiesToSave.length,
        entityTypes: entitiesToSave.reduce((acc, e) => {
          acc[e.type] = (acc[e.type] || 0) + 1;
          return acc;
        }, {} as Record<string, number>),
      });

      // NOTE: Part Isolation mode previously tried to merge entities from
      // "other parts" with edited entities. This was removed because:
      // - Editor loads ALL entities from the file (not just one part)
      // - Deduplication already removes duplicates
      // - User edits are reflected in repairedEntities
      // - Saving all entities preserves all changes correctly

      // Log Part Isolation info for debugging (but don't use complex merge logic)
      if (partIsolation) {
        console.log('📦 Part Isolation mode (simplified save):', {
          partIndex: partIsolation.partIndex,
          bbox: partIsolation.boundingBox,
          originalEntityIdsCount: partIsolation.originalEntityIds?.length || 0,
        });
      }

      // Generate DXF content from merged entities
      const dxfContent = generateDxfContent(entitiesToSave);

      console.log('💾 Writing DXF file:', {
        path: filePath,
        entitiesToSaveCount: entitiesToSave.length,
        contentLength: dxfContent.length,
        contentPreview: dxfContent.substring(0, 200),
      });

      // Write to file using Tauri (use write_dxf_file command)
      await invoke('write_dxf_file', {
        path: filePath,
        content: dxfContent,
      });

      console.log('✅ DXF file written successfully to:', filePath);

      // Call onSave callback (legacy)
      if (onSave) {
        console.log('📤 Calling onSave callback...');
        onSave(filePath);
      }

      // Call onSaveComplete callback with part info for re-parsing
      if (onSaveComplete) {
        console.log('📤 Calling onSaveComplete callback with:', {
          filePath,
          partIndex: partIsolation?.partIndex,
        });
        onSaveComplete(filePath, partIsolation?.partIndex);
      } else {
        console.warn('⚠️ onSaveComplete callback is not defined!');
      }

      // Close dialog
      onClose();
    } catch (err) {
      console.error('Failed to save DXF file:', err);
      setError(err instanceof Error ? err.message : 'Failed to save DXF file');
    }
  }, [filePath, onSave, onSaveComplete, onClose, partIsolation, allOriginalEntities]);

  const handleCancel = useCallback(() => {
    onClose();
  }, [onClose]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen
      slotProps={{
        paper: {
          sx: {
            backgroundColor: '#f5f5f5',
          },
        },
      }}
    >
      <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {loading ? (
          // Loading state
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              gap: 2,
            }}
          >
            <CircularProgress size={60} />
            <Typography variant="h6" color="text.secondary">
              {t.common.loading}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {fileName}
            </Typography>
          </Box>
        ) : error ? (
          // Error state
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              gap: 2,
              p: 4,
            }}
          >
            <Alert severity="error" sx={{ maxWidth: 600 }}>
              {error}
            </Alert>
            <Button variant="contained" onClick={onClose}>
              {t.common.close}
            </Button>
          </Box>
        ) : (
          // Main DXF Repair Editor
          <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <DxfRepairEditor
              initialEntities={entities}
              partIsolation={partIsolation}
              onSave={handleSave}
              onCancel={handleCancel}
              width={window.innerWidth}
              height={window.innerHeight}
            />
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default DxfRepairDialog;

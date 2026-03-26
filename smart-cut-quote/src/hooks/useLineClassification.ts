/**
 * useLineClassification Hook
 *
 * React hook for managing line classification state.
 * Handles visibility toggling, type changes, and filtering.
 */

import { useState, useCallback, useMemo } from 'react';
import type { ClassifiedEntity, LineType, ClassificationResult } from '../lib/dxf-converter/types';
import { LineClassifier } from '../lib/dxf-converter/lineClassifier';

interface UseLineClassificationReturn {
  /** All classified entities */
  entities: ClassifiedEntity[];
  /** Entities that are currently visible (respecting visibility and type filters) */
  visibleEntities: ClassifiedEntity[];
  /** Statistics for each line type */
  stats: ClassificationResult['stats'];
  /** Set of currently visible line types */
  visibleTypes: Set<LineType>;

  // Actions
  /** Toggle visibility of a specific line type */
  toggleTypeVisibility: (type: LineType) => void;
  /** Change the type of a specific entity */
  changeEntityType: (entityId: string, newType: LineType) => void;
  /** Hide all internal (non-contour) lines */
  hideAllInternal: () => void;
  /** Show all lines */
  showAll: () => void;
  /** Reset to original auto-classification */
  resetToAuto: () => void;
  /** Check if an entity is visible */
  isEntityVisible: (entityId: string) => boolean;
}

/**
 * Hook for managing line classification state
 *
 * @param initialResult - Initial classification result from LineClassifier
 * @returns Object with entities, stats, and action functions
 */
export function useLineClassification(
  initialResult: ClassificationResult | null
): UseLineClassificationReturn {
  // Initialize entities from result
  const [entities, setEntities] = useState<ClassifiedEntity[]>(
    initialResult?.entities ?? []
  );

  // Initialize all types as visible
  const [visibleTypes, setVisibleTypes] = useState<Set<LineType>>(
    new Set(['contour', 'bend', 'centerline', 'construction', 'unknown'])
  );

  // Computed visible entities
  const visibleEntities = useMemo(() => {
    return entities.filter(
      (e) => e.visible && visibleTypes.has(e.lineType)
    );
  }, [entities, visibleTypes]);

  // Computed stats
  const stats = useMemo(() => {
    const result = {
      total: entities.length,
      contour: 0,
      bend: 0,
      centerline: 0,
      construction: 0,
      unknown: 0,
    };
    entities.forEach((e) => {
      result[e.lineType]++;
    });
    return result;
  }, [entities]);

  // Toggle visibility of a line type
  const toggleTypeVisibility = useCallback((type: LineType) => {
    setVisibleTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }, []);

  // Change entity type (manual override)
  const changeEntityType = useCallback(
    (entityId: string, newType: LineType) => {
      setEntities((prev) =>
        prev.map((e) =>
          e.id === entityId
            ? {
                ...e,
                lineType: newType,
                confidence: 1.0,
                source: 'manual' as const,
              }
            : e
        )
      );
    },
    []
  );

  // Hide all internal (non-contour) lines
  const hideAllInternal = useCallback(() => {
    setEntities((prev) => LineClassifier.toggleInternalLines(prev, true));
  }, []);

  // Show all lines
  const showAll = useCallback(() => {
    setEntities((prev) => prev.map((e) => ({ ...e, visible: true })));
    setVisibleTypes(
      new Set(['contour', 'bend', 'centerline', 'construction', 'unknown'])
    );
  }, []);

  // Reset to original auto-classification
  const resetToAuto = useCallback(() => {
    if (initialResult) {
      setEntities(initialResult.entities);
      setVisibleTypes(
        new Set(['contour', 'bend', 'centerline', 'construction', 'unknown'])
      );
    }
  }, [initialResult]);

  // Check if entity is visible
  const isEntityVisible = useCallback(
    (entityId: string) => {
      const entity = entities.find((e) => e.id === entityId);
      if (!entity) return false;
      return entity.visible && visibleTypes.has(entity.lineType);
    },
    [entities, visibleTypes]
  );

  return {
    entities,
    visibleEntities,
    stats,
    visibleTypes,
    toggleTypeVisibility,
    changeEntityType,
    hideAllInternal,
    showAll,
    resetToAuto,
    isEntityVisible,
  };
}

export default useLineClassification;

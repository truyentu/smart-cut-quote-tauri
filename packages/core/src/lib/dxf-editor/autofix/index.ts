/**
 * Auto-Fix Module - Unified interface for all auto-fix operations
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8.4
 */

import type {
  CADEntity,
  GeometryError,
  GapError,
  DanglingError,
  OverlapError,
  DuplicateError,
  ErrorType,
} from '../types';

import { fixGap, fixAllGaps } from './gapFixer';
import { fixDangling, fixAllDangling } from './danglingFixer';
import { fixOverlap, fixAllOverlaps } from './overlapFixer';
import { fixDuplicate, fixAllDuplicates } from './duplicateFixer';

// Re-export individual fixers
export { fixGap, fixAllGaps } from './gapFixer';
export { fixDangling, fixAllDangling } from './danglingFixer';
export { fixOverlap, fixAllOverlaps, findAndMergeOverlaps } from './overlapFixer';
export { fixDuplicate, fixAllDuplicates, findDuplicates, entitiesAreDuplicates, removeAllDuplicates } from './duplicateFixer';

// Re-export types
export type { GapFixResult } from './gapFixer';
export type { DanglingFixResult } from './danglingFixer';
export type { OverlapFixResult } from './overlapFixer';
export type { DuplicateFixResult } from './duplicateFixer';

/**
 * Unified fix result
 */
export interface FixResult {
  success: boolean;
  errorType: ErrorType;
  modifiedEntities: CADEntity[];
  addedEntities: CADEntity[];
  removedEntityIds: string[];
}

/**
 * Auto-fix options
 */
export interface AutoFixOptions {
  gap: {
    maxExtendDistance: number;
    preferExtend: boolean;
  };
  dangling: {
    searchRadius: number;
    minSegmentLength: number;
    removeIfTooShort: boolean;
  };
  overlap: {
    // Overlap fix doesn't need options currently
  };
  duplicate: {
    // Duplicate fix doesn't need options currently
  };
}

const defaultOptions: AutoFixOptions = {
  gap: {
    maxExtendDistance: 5,
    preferExtend: true,
  },
  dangling: {
    searchRadius: 20,
    minSegmentLength: 1,
    removeIfTooShort: false,
  },
  overlap: {},
  duplicate: {},
};

/**
 * Fix a single error
 */
export function fixError(
  error: GeometryError,
  entities: Map<string, CADEntity>,
  options: Partial<AutoFixOptions> = {}
): FixResult {
  const opts = { ...defaultOptions, ...options };

  switch (error.type) {
    case 'gap': {
      const result = fixGap(error as GapError, entities, opts.gap);
      return {
        success: result.success,
        errorType: 'gap',
        modifiedEntities: result.modifiedEntities,
        addedEntities: result.addedEntities,
        removedEntityIds: result.removedEntityIds,
      };
    }

    case 'dangling': {
      const result = fixDangling(error as DanglingError, entities, opts.dangling);
      return {
        success: result.success,
        errorType: 'dangling',
        modifiedEntities: result.modifiedEntities,
        addedEntities: result.addedEntities,
        removedEntityIds: result.removedEntityIds,
      };
    }

    case 'overlap': {
      const result = fixOverlap(error as OverlapError, entities);
      return {
        success: result.success,
        errorType: 'overlap',
        modifiedEntities: result.modifiedEntities,
        addedEntities: result.addedEntities,
        removedEntityIds: result.removedEntityIds,
      };
    }

    case 'duplicate': {
      const result = fixDuplicate(error as DuplicateError, entities);
      return {
        success: result.success,
        errorType: 'duplicate',
        modifiedEntities: [],
        addedEntities: [],
        removedEntityIds: result.removedEntityIds,
      };
    }

    default:
      return {
        success: false,
        errorType: error.type,
        modifiedEntities: [],
        addedEntities: [],
        removedEntityIds: [],
      };
  }
}

/**
 * Fix all errors of a specific type
 */
export function fixAllErrorsOfType(
  errors: GeometryError[],
  entities: Map<string, CADEntity>,
  errorType: ErrorType,
  options: Partial<AutoFixOptions> = {}
): {
  fixedCount: number;
  results: FixResult[];
} {
  const opts = { ...defaultOptions, ...options };
  const filteredErrors = errors.filter((e) => e.type === errorType);

  switch (errorType) {
    case 'gap': {
      const { fixedCount, results } = fixAllGaps(
        filteredErrors as GapError[],
        entities,
        opts.gap
      );
      return {
        fixedCount,
        results: results.map((r) => ({
          success: r.success,
          errorType: 'gap' as ErrorType,
          modifiedEntities: r.modifiedEntities,
          addedEntities: r.addedEntities,
          removedEntityIds: r.removedEntityIds,
        })),
      };
    }

    case 'dangling': {
      const { fixedCount, results } = fixAllDangling(
        filteredErrors as DanglingError[],
        entities,
        opts.dangling
      );
      return {
        fixedCount,
        results: results.map((r) => ({
          success: r.success,
          errorType: 'dangling' as ErrorType,
          modifiedEntities: r.modifiedEntities,
          addedEntities: r.addedEntities,
          removedEntityIds: r.removedEntityIds,
        })),
      };
    }

    case 'overlap': {
      const { fixedCount, results } = fixAllOverlaps(
        filteredErrors as OverlapError[],
        entities
      );
      return {
        fixedCount,
        results: results.map((r) => ({
          success: r.success,
          errorType: 'overlap' as ErrorType,
          modifiedEntities: r.modifiedEntities,
          addedEntities: r.addedEntities,
          removedEntityIds: r.removedEntityIds,
        })),
      };
    }

    case 'duplicate': {
      const { fixedCount, results } = fixAllDuplicates(
        filteredErrors as DuplicateError[],
        entities
      );
      return {
        fixedCount,
        results: results.map((r) => ({
          success: r.success,
          errorType: 'duplicate' as ErrorType,
          modifiedEntities: [],
          addedEntities: [],
          removedEntityIds: r.removedEntityIds,
        })),
      };
    }

    default:
      return { fixedCount: 0, results: [] };
  }
}

/**
 * Fix all auto-fixable errors
 */
export function fixAllErrors(
  errors: GeometryError[],
  entities: Map<string, CADEntity>,
  options: Partial<AutoFixOptions> = {}
): {
  totalFixed: number;
  byType: Record<ErrorType, number>;
  modifiedEntities: CADEntity[];
  addedEntities: CADEntity[];
  removedEntityIds: string[];
} {
  const autoFixableErrors = errors.filter((e) => e.autoFixable);
  const workingEntities = new Map(entities);

  const byType: Record<ErrorType, number> = {
    gap: 0,
    dangling: 0,
    overlap: 0,
    duplicate: 0,
    'self-intersect': 0,
  };

  const allModified: CADEntity[] = [];
  const allAdded: CADEntity[] = [];
  const allRemoved: string[] = [];

  // Fix in priority order: duplicates -> overlaps -> gaps -> dangling
  const fixOrder: ErrorType[] = ['duplicate', 'overlap', 'gap', 'dangling'];

  for (const errorType of fixOrder) {
    const typeErrors = autoFixableErrors.filter((e) => e.type === errorType);

    for (const error of typeErrors) {
      const result = fixError(error, workingEntities, options);

      if (result.success) {
        byType[errorType]++;

        // Apply changes to working entities
        for (const entity of result.modifiedEntities) {
          workingEntities.set(entity.id, entity);
          allModified.push(entity);
        }
        for (const entity of result.addedEntities) {
          workingEntities.set(entity.id, entity);
          allAdded.push(entity);
        }
        for (const id of result.removedEntityIds) {
          workingEntities.delete(id);
          allRemoved.push(id);
        }
      }
    }
  }

  return {
    totalFixed: Object.values(byType).reduce((sum, count) => sum + count, 0),
    byType,
    modifiedEntities: allModified,
    addedEntities: allAdded,
    removedEntityIds: allRemoved,
  };
}

/**
 * Apply fix results to entity map
 */
export function applyFixResults(
  entities: Map<string, CADEntity>,
  results: {
    modifiedEntities: CADEntity[];
    addedEntities: CADEntity[];
    removedEntityIds: string[];
  }
): void {
  for (const entity of results.modifiedEntities) {
    entities.set(entity.id, entity);
  }
  for (const entity of results.addedEntities) {
    entities.set(entity.id, entity);
  }
  for (const id of results.removedEntityIds) {
    entities.delete(id);
  }
}

export default {
  fixError,
  fixAllErrorsOfType,
  fixAllErrors,
  applyFixResults,
};

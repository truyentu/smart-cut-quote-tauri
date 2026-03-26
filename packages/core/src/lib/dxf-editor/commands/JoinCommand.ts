/**
 * Join Command
 * Joins two entity endpoints together
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6.4
 */

import type { Command, EditorState, Point2D, LineEntity } from '../types';

export class JoinCommand implements Command {
  name = 'Join';
  private entityId1: string;
  private vertexIndex1: number;
  private entityId2: string;
  private vertexIndex2: number;
  private joinPoint: Point2D;
  private oldPosition1: Point2D | null = null;
  private oldPosition2: Point2D | null = null;

  constructor(
    entityId1: string,
    vertexIndex1: number,
    entityId2: string,
    vertexIndex2: number,
    joinPoint: Point2D
  ) {
    this.entityId1 = entityId1;
    this.vertexIndex1 = vertexIndex1;
    this.entityId2 = entityId2;
    this.vertexIndex2 = vertexIndex2;
    this.joinPoint = joinPoint;
  }

  execute(state: EditorState): EditorState {
    const entity1 = state.entities.get(this.entityId1);
    const entity2 = state.entities.get(this.entityId2);

    if (!entity1 || !entity2) return state;
    if (entity1.type !== 'LINE' || entity2.type !== 'LINE') return state;

    const line1 = entity1 as LineEntity;
    const line2 = entity2 as LineEntity;

    const newEntities = new Map(state.entities);

    // Store old positions for undo
    this.oldPosition1 = this.vertexIndex1 === 0 ? { ...line1.start } : { ...line1.end };
    this.oldPosition2 = this.vertexIndex2 === 0 ? { ...line2.start } : { ...line2.end };

    // Update line 1
    const updatedLine1: LineEntity = {
      ...line1,
      start: this.vertexIndex1 === 0 ? this.joinPoint : line1.start,
      end: this.vertexIndex1 === 1 ? this.joinPoint : line1.end,
    };

    // Update line 2
    const updatedLine2: LineEntity = {
      ...line2,
      start: this.vertexIndex2 === 0 ? this.joinPoint : line2.start,
      end: this.vertexIndex2 === 1 ? this.joinPoint : line2.end,
    };

    newEntities.set(this.entityId1, updatedLine1);
    newEntities.set(this.entityId2, updatedLine2);

    return {
      ...state,
      entities: newEntities,
    };
  }

  undo(state: EditorState): EditorState {
    if (!this.oldPosition1 || !this.oldPosition2) return state;

    const entity1 = state.entities.get(this.entityId1);
    const entity2 = state.entities.get(this.entityId2);

    if (!entity1 || !entity2) return state;
    if (entity1.type !== 'LINE' || entity2.type !== 'LINE') return state;

    const line1 = entity1 as LineEntity;
    const line2 = entity2 as LineEntity;

    const newEntities = new Map(state.entities);

    // Restore line 1
    const restoredLine1: LineEntity = {
      ...line1,
      start: this.vertexIndex1 === 0 ? this.oldPosition1 : line1.start,
      end: this.vertexIndex1 === 1 ? this.oldPosition1 : line1.end,
    };

    // Restore line 2
    const restoredLine2: LineEntity = {
      ...line2,
      start: this.vertexIndex2 === 0 ? this.oldPosition2 : line2.start,
      end: this.vertexIndex2 === 1 ? this.oldPosition2 : line2.end,
    };

    newEntities.set(this.entityId1, restoredLine1);
    newEntities.set(this.entityId2, restoredLine2);

    return {
      ...state,
      entities: newEntities,
    };
  }
}

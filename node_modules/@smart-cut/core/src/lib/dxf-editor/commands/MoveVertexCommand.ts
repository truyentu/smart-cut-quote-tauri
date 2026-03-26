/**
 * Move Vertex Command
 * Moves a vertex of an entity to a new position
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6.3
 */

import type { Command, EditorState, CADEntity, Point2D, LineEntity, PolylineEntity } from '../types';

export class MoveVertexCommand implements Command {
  name = 'Move Vertex';
  private entityId: string;
  private vertexIndex: number;
  private newPosition: Point2D;
  private oldPosition: Point2D | null = null;

  constructor(entityId: string, vertexIndex: number, newPosition: Point2D) {
    this.entityId = entityId;
    this.vertexIndex = vertexIndex;
    this.newPosition = newPosition;
  }

  execute(state: EditorState): EditorState {
    const entity = state.entities.get(this.entityId);
    if (!entity) return state;

    const newEntities = new Map(state.entities);
    let updatedEntity: CADEntity | null = null;

    switch (entity.type) {
      case 'LINE': {
        const lineEntity = entity as LineEntity;
        if (this.vertexIndex === 0) {
          this.oldPosition = { ...lineEntity.start };
          updatedEntity = {
            ...lineEntity,
            start: this.newPosition,
          };
        } else if (this.vertexIndex === 1) {
          this.oldPosition = { ...lineEntity.end };
          updatedEntity = {
            ...lineEntity,
            end: this.newPosition,
          };
        }
        break;
      }

      case 'POLYLINE': {
        const polyEntity = entity as PolylineEntity;
        if (this.vertexIndex >= 0 && this.vertexIndex < polyEntity.vertices.length) {
          this.oldPosition = { ...polyEntity.vertices[this.vertexIndex] };
          const newVertices = [...polyEntity.vertices];
          newVertices[this.vertexIndex] = this.newPosition;
          updatedEntity = {
            ...polyEntity,
            vertices: newVertices,
          };
        }
        break;
      }

      case 'CIRCLE':
      case 'ARC': {
        // vertexIndex -1 means center
        if (this.vertexIndex === -1) {
          this.oldPosition = { ...entity.center };
          updatedEntity = {
            ...entity,
            center: this.newPosition,
          };
        }
        break;
      }
    }

    if (updatedEntity) {
      newEntities.set(this.entityId, updatedEntity);
    }

    return {
      ...state,
      entities: newEntities,
    };
  }

  undo(state: EditorState): EditorState {
    if (!this.oldPosition) return state;

    const entity = state.entities.get(this.entityId);
    if (!entity) return state;

    const newEntities = new Map(state.entities);
    let updatedEntity: CADEntity | null = null;

    switch (entity.type) {
      case 'LINE': {
        const lineEntity = entity as LineEntity;
        if (this.vertexIndex === 0) {
          updatedEntity = {
            ...lineEntity,
            start: this.oldPosition,
          };
        } else if (this.vertexIndex === 1) {
          updatedEntity = {
            ...lineEntity,
            end: this.oldPosition,
          };
        }
        break;
      }

      case 'POLYLINE': {
        const polyEntity = entity as PolylineEntity;
        if (this.vertexIndex >= 0 && this.vertexIndex < polyEntity.vertices.length) {
          const newVertices = [...polyEntity.vertices];
          newVertices[this.vertexIndex] = this.oldPosition;
          updatedEntity = {
            ...polyEntity,
            vertices: newVertices,
          };
        }
        break;
      }

      case 'CIRCLE':
      case 'ARC': {
        if (this.vertexIndex === -1) {
          updatedEntity = {
            ...entity,
            center: this.oldPosition,
          };
        }
        break;
      }
    }

    if (updatedEntity) {
      newEntities.set(this.entityId, updatedEntity);
    }

    return {
      ...state,
      entities: newEntities,
    };
  }
}

/**
 * Delete Command
 * Removes entities from the editor
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6.1
 */

import type { Command, EditorState, CADEntity } from '../types';

export class DeleteCommand implements Command {
  name = 'Delete';
  private entityIds: string[];
  private deletedEntities: Map<string, CADEntity> = new Map();

  constructor(entityIds: string[]) {
    this.entityIds = entityIds;
  }

  execute(state: EditorState): EditorState {
    const newEntities = new Map(state.entities);
    const newSelectedIds = new Set(state.selectedIds);

    // Store entities for undo
    this.deletedEntities.clear();
    for (const id of this.entityIds) {
      const entity = newEntities.get(id);
      if (entity) {
        this.deletedEntities.set(id, entity);
        newEntities.delete(id);
        newSelectedIds.delete(id);
      }
    }

    return {
      ...state,
      entities: newEntities,
      selectedIds: newSelectedIds,
    };
  }

  undo(state: EditorState): EditorState {
    const newEntities = new Map(state.entities);

    // Restore deleted entities
    this.deletedEntities.forEach((entity, id) => {
      newEntities.set(id, entity);
    });

    return {
      ...state,
      entities: newEntities,
    };
  }
}

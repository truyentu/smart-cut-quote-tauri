/**
 * Add Entity Command
 * Adds a new entity to the editor
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6.2
 */

import type { Command, EditorState, CADEntity } from '../types';

export class AddEntityCommand implements Command {
  name = 'Add Entity';
  private entity: CADEntity;

  constructor(entity: CADEntity) {
    this.entity = entity;
  }

  execute(state: EditorState): EditorState {
    const newEntities = new Map(state.entities);
    newEntities.set(this.entity.id, this.entity);

    return {
      ...state,
      entities: newEntities,
    };
  }

  undo(state: EditorState): EditorState {
    const newEntities = new Map(state.entities);
    newEntities.delete(this.entity.id);

    return {
      ...state,
      entities: newEntities,
    };
  }
}

/**
 * Batch Command
 * Groups multiple commands into a single undo/redo unit
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6.5
 */

import type { Command, EditorState } from '../types';

export class BatchCommand implements Command {
  name: string;
  private commands: Command[];

  constructor(name: string, commands: Command[]) {
    this.name = name;
    this.commands = commands;
  }

  execute(state: EditorState): EditorState {
    let currentState = state;
    for (const command of this.commands) {
      currentState = command.execute(currentState);
    }
    return currentState;
  }

  undo(state: EditorState): EditorState {
    let currentState = state;
    // Undo in reverse order
    for (let i = this.commands.length - 1; i >= 0; i--) {
      currentState = this.commands[i].undo(currentState);
    }
    return currentState;
  }
}

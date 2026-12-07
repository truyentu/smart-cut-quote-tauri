import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { createMiniCadSession, parsePoint } from '../session';

const store = () => useEditorStore.getState();
const entities = () => store().getEntitiesArray();
const line = (session: ReturnType<typeof createMiniCadSession>) => {
  session.start('line'); session.submit('0,0'); session.submit('100,0');
};

beforeEach(() => store().reset());

describe('Mini CAD scratch document interaction', () => {
  it('parses absolute, relative and degree polar points without coercing invalid input', () => {
    expect(parsePoint('1e2,-2')).toEqual({ x: 100, y: -2 });
    expect(parsePoint('@10,5', { x: 2, y: 3 })).toEqual({ x: 12, y: 8 });
    expect(parsePoint('@10<90', { x: 2, y: 3 })?.y).toBeCloseTo(13);
    for (const invalid of ['', '1,', ',2', 'Infinity,0', '1000001,0', '@1,2', '@-2<90', '1,2,3']) {
      expect(parsePoint(invalid)).toBeNull();
    }
  });

  it('commits repeated LINE segments with stable IDs and reversible geometry', () => {
    const session = createMiniCadSession(); line(session);
    session.submit('@0,50'); session.cancel();
    const original = entities();
    expect(original).toHaveLength(2);
    expect(original[1]).toMatchObject({ type: 'LINE', start: { x: 100, y: 0 }, end: { x: 100, y: 50 } });
    session.undo(); expect(entities()).toHaveLength(1);
    session.redo(); expect(entities()).toEqual(original);
  });

  it('rejects invalid/degenerate candidates without publishing or destroying redo', () => {
    const session = createMiniCadSession(); line(session); session.cancel(); session.undo();
    const redo = store().redoStack;
    session.start('line'); session.submit('0,0'); session.submit('NaN,0'); session.submit('0,0');
    expect(entities()).toHaveLength(0); expect(store().redoStack).toBe(redo);
    expect(session.getSnapshot().points).toEqual([{ x: 0, y: 0 }]);
  });

  it('supports LINE local Undo and canceling CIRCLE preview before global Undo', () => {
    const session = createMiniCadSession(); line(session); session.submit('@0,50');
    session.undo(); expect(entities()).toHaveLength(1);
    expect(session.getSnapshot().points).toEqual([{ x: 100, y: 0 }]);
    session.start('circle'); session.submit('50,40'); session.undo();
    expect(entities()).toHaveLength(1); expect(session.getSnapshot().tool).toBe('select');
    session.undo(); expect(entities()).toHaveLength(0);
  });

  it('creates CIRCLE only with a finite positive radius in one history step', () => {
    const session = createMiniCadSession(); session.start('circle'); session.submit('50,40');
    for (const r of ['0', '-1', 'Infinity', '1000001']) session.submit(r);
    expect(entities()).toHaveLength(0);
    session.submit('15');
    expect(entities()[0]).toMatchObject({ type: 'CIRCLE', center: { x: 50, y: 40 }, radius: 15 });
    expect(store().undoStack).toHaveLength(1);
  });

  it('uses a base and destination for atomic Move, Copy and Delete with Undo/Redo', () => {
    const session = createMiniCadSession(); line(session); session.cancel();
    const original = entities(); const id = original[0].id; store().setSelection([id]);
    session.start('move'); session.submit('0,0'); session.submit('@10,20');
    expect(entities()[0]).toMatchObject({ id, start: { x: 10, y: 20 }, end: { x: 110, y: 20 } });
    session.undo(); expect(entities()).toEqual(original); session.redo();
    session.start('copy'); session.submit('0,0'); session.submit('10,0');
    const copied = entities(); expect(copied).toHaveLength(2); expect(copied[1].id).not.toBe(id);
    session.cancel(); session.undo(); expect(entities()).toHaveLength(1); session.redo(); expect(entities()).toEqual(copied);
    session.deleteSelection(); expect(entities()).toHaveLength(1); session.undo(); expect(entities()).toEqual(copied);
  });

  it('rejects the complete mixed locked batch, including Delete, without touching history', () => {
    const session = createMiniCadSession(); line(session); session.cancel();
    const first = entities()[0]; store().setEntities([first, { ...first, id: 'locked', locked: true }]);
    store().setSelection([first.id, 'locked']); const before = store().entities; const history = store().undoStack;
    session.start('move'); session.submit('0,0'); session.submit('5,5'); session.deleteSelection();
    expect(store().entities).toBe(before); expect(store().undoStack).toBe(history);
  });

  it('does not publish stale selection geometry if a target changes during Move', () => {
    const session = createMiniCadSession(); line(session); session.cancel();
    const id = entities()[0].id; store().setSelection([id]); session.start('move'); session.submit('0,0');
    store().updateEntity(id, { locked: true }); const before = store().entities;
    session.submit('10,0'); expect(store().entities).toBe(before);
  });

  it('keeps redo across camera/selection changes and a rejected zero move', () => {
    const session = createMiniCadSession(); line(session); session.cancel();
    store().setSelection([entities()[0].id]); session.start('move'); session.submit('0,0'); session.submit('10,0');
    session.undo(); const redo = store().redoStack;
    store().setCamera({ zoom: 3 }); store().toggleGrid(); store().toggleSnap();
    session.start('move'); session.submit('0,0'); session.submit('0,0'); session.cancel();
    expect(store().redoStack).toBe(redo); session.redo(); expect(entities()[0]).toMatchObject({ start: { x: 10, y: 0 } });
  });
});

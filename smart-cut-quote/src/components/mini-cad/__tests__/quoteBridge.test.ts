import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuoteStore } from '../../../stores/quoteStore';
import { createAddRequest, addDrawingToQuote } from '../quoteBridge';
import { attachCadWorkspace, cadIsDirty, getCadWorkspace, openCadFromQuote, resetCadDrawing } from '../workspaceSession';
import { useEditorStore } from '../../../lib/dxf-editor/store';

const entities = [{ id: 'c', type: 'CIRCLE' as const, layer: '0', color: '#a4e7c2', visible: true, locked: false, center: { x: 0, y: 0 }, radius: 10 }];
const quote = () => useQuoteStore.getState();
beforeEach(() => { quote().resetQuote(); resetCadDrawing(); });
describe('verified new drawing bridge', () => {
  it('mutates the quote only after persistence and byte/semantic readback, then retries once', async () => {
    const request = createAddRequest(entities, { draftId: quote().draftSessionId, route: '/upload' });
    let resolve!: (value: { path: string; content: string }) => void;
    const persist = vi.fn(() => new Promise<{ path: string; content: string }>(r => { resolve = r; }));
    const pending = addDrawingToQuote(request, persist); expect(quote().files).toHaveLength(0);
    resolve({ path: 'managed/test.dxf', content: request.content });
    const ids = await pending; expect(quote().files).toHaveLength(1);
    expect(quote().files[0].metadata?.area).toBeCloseTo(Math.PI * 100);
    expect(quote().files[0].partPolygon).toBeDefined();
    expect(await addDrawingToQuote(request, persist)).toEqual(ids); expect(persist).toHaveBeenCalledTimes(1);
  });
  it('keeps quote unchanged on write/readback errors and quote changes while awaiting disk', async () => {
    const request = createAddRequest(entities, { draftId: quote().draftSessionId, route: '/library' });
    await expect(addDrawingToQuote(request, async () => { throw new Error('disk'); })).rejects.toThrow('disk');
    await expect(addDrawingToQuote(request, async () => ({ path: 'x', content: request.content + 'changed' }))).rejects.toThrow();
    await expect(addDrawingToQuote(request, async () => { quote().resetQuote(); return { path: 'x', content: request.content }; })).rejects.toThrow();
    expect(quote().files).toHaveLength(0);
  });
  it('captures immutable geometry and rejects a changed document before commit', async () => {
    const source = structuredClone(entities);
    const request = createAddRequest(source, { draftId: quote().draftSessionId, route: '/upload' });
    source[0].radius = 20;
    expect(request.entities[0]).toMatchObject({ radius: 10 });
    await expect(addDrawingToQuote(request, async () => ({ path: 'x', content: request.content }), () => source)).rejects.toThrow();
    expect(quote().files).toHaveLength(0);
  });
  it('retains exact readback handle ownership for every part in a multi-part drawing', async () => {
    const request = createAddRequest([...entities, { ...entities[0], id: 'other', center: { x: 100, y: 0 } }], { draftId: quote().draftSessionId, route: '/upload' });
    await addDrawingToQuote(request, async () => ({ path: 'managed/multi.dxf', content: request.content }));
    const files = quote().files;
    expect(files).toHaveLength(2);
    expect(files.every(f => f.originalEntityIds?.length === 1 && f.sourceContourIndices?.length === 1)).toBe(true);
    expect(new Set(files.flatMap(f => f.originalEntityIds!)).size).toBe(2);
    expect(files.every(f => f.originalEntityIds![0].startsWith('handle-'))).toBe(true);
  });
});

describe('retained CAD workspace ownership', () => {
  it('treats removing every entity after Add as an unsaved change', () => {
    const detach = attachCadWorkspace(), cad = getCadWorkspace();
    cad.controller.submit('CIRCLE'); cad.controller.submit('0,0'); cad.controller.submit('10');
    cad.addedFingerprint = JSON.stringify([...useEditorStore.getState().entities.values()]);
    useEditorStore.getState().setSelection([...useEditorStore.getState().entities.keys()]); cad.controller.deleteSelection();
    expect(cadIsDirty()).toBe(true); detach();
  });
  it('retains document/history across routes while restoring the prior editor consumer', () => {
    useEditorStore.getState().reset();
    const prior = useEditorStore.getState();
    let detach = attachCadWorkspace();
    const cad = getCadWorkspace(); cad.controller.submit('CIRCLE'); cad.controller.submit('0,0'); cad.controller.submit('10');
    const document = useEditorStore.getState().entities, history = useEditorStore.getState().undoStack;
    detach(); expect(useEditorStore.getState().entities).toBe(prior.entities);
    // A legacy consumer can reset/change its document without destroying retained CAD.
    useEditorStore.getState().reset();
    detach = attachCadWorkspace();
    expect(useEditorStore.getState().entities).toBe(document);
    expect(useEditorStore.getState().undoStack).toBe(history);
    cad.controller.undo(); expect(useEditorStore.getState().entities.size).toBe(0); detach();
  });
  it('resumes a dirty document with notice when New Part is entered again', () => {
    const detach = attachCadWorkspace(); const cad = getCadWorkspace();
    cad.controller.submit('CIRCLE'); cad.controller.submit('0,0'); cad.controller.submit('10'); detach();
    cad.origin = { draftId: quote().draftSessionId, route: '/upload' };
    cad.request = createAddRequest([...entities], cad.origin);
    openCadFromQuote('/library');
    const cleanup = attachCadWorkspace();
    expect(useEditorStore.getState().entities.size).toBe(1);
    expect(getCadWorkspace().notice).toMatch(/giữ|khôi phục/);
    expect(getCadWorkspace().origin.route).toBe('/library'); cleanup();
    expect(getCadWorkspace().request?.origin.route ?? getCadWorkspace().origin.route).toBe('/library');
  });
});

import { useEditorStore } from '../../lib/dxf-editor/store';
import { useQuoteStore } from '../../stores/quoteStore';
import { createMiniCadSession } from './session';
import { documentFingerprint, type AddRequest, type CadOrigin } from './quoteBridge';
import type { DxfSource, DxfCopy } from './dxfFileSession';
import type { QuoteEditTarget } from './quoteEditTarget';
import type { ApplyRequest } from './quoteEditBridge';
import {bindLayerDocument,layerIsDirty,layerFingerprint} from './layerDocument';
import {getCadAuxDocument} from './cadEntities';

type Snapshot = ReturnType<typeof useEditorStore.getState>;
function auxIsDirty(map: Snapshot['entities']) {
  const aux = getCadAuxDocument(map);
  return aux.revision !== 0 || aux.blocks.size > 0;
}
function auxFingerprint(map: Snapshot['entities']) {
  const aux = getCadAuxDocument(map);
  return JSON.stringify({
    revision: aux.revision,
    units: aux.units,
    blocks: [...aux.blocks.entries()],
    cncIntents: [...aux.cncIntents.entries()],
  });
}
export interface CadExportReceipt extends DxfCopy {documentId:string;entities:Snapshot['entities'];fingerprint:string;layerFingerprint:string;auxFingerprint?:string}
interface CadWorkspace {
  id: string; drawingNumber: number; controller: ReturnType<typeof createMiniCadSession>;
  retained: Snapshot | null; initialEntities: Snapshot['entities'] | null; source: DxfSource | null; baseline: string | null; layerBaseline: string | null; auxBaseline: string | null; lastExport: CadExportReceipt | null;
  origin: CadOrigin | null; notice: string; request: AddRequest | null; addedFingerprint: string | null;
  editTarget: QuoteEditTarget | null; applyRequest: ApplyRequest | null;
}
export interface CadExternalOpenHandoff {
  handoffId: string;
  source: DxfSource;
  originRoute: CadOrigin['route'];
  notice?: string;
}
/** Keep state, not module functions, alive across dev dependency reloads. */
interface CadWorkspaceRuntime {
  attached: boolean; quoteHandoff: QuoteEditTarget | null; externalOpenHandoff: CadExternalOpenHandoff | null;
  nextDrawingNumber: number; version: number; contextToken: number;
  listeners: Set<() => void>; workspace: CadWorkspace; tabs: CadWorkspace[];
}
const retainedRuntime: CadWorkspaceRuntime | undefined = import.meta.hot?.data?.cadWorkspaceRuntime;
const runtime: CadWorkspaceRuntime = retainedRuntime ?? {
  attached: false, quoteHandoff: null, externalOpenHandoff: null, nextDrawingNumber: 1, version: 0, contextToken: 0,
  listeners: new Set<() => void>(), workspace: null as unknown as CadWorkspace, tabs: [],
};
if (import.meta.hot?.data) {
  // Propagated dependency updates need not call this module's dispose callback.
  import.meta.hot.data.cadWorkspaceRuntime = runtime;
  // Outstanding file/quote results belong to the previous module generation.
  if (retainedRuntime) { runtime.contextToken++; runtime.version++; }
}
function makeWorkspace(origin: CadOrigin | null = null): CadWorkspace {
  const number = runtime.nextDrawingNumber++;
  const document: CadWorkspace = {
    id: `cad-document-${number}`, drawingNumber: number,
    controller: createMiniCadSession(() => document.source?.document.layerColor ?? '#a4e7c2'),
    retained: null, initialEntities: null, source: null, baseline: null, layerBaseline: null, auxBaseline: null, lastExport: null, origin,
    notice: '', request: null, addedFingerprint: null, editTarget: null, applyRequest: null,
  };
  return document;
}
if (!runtime.workspace) { runtime.workspace = makeWorkspace(); runtime.tabs = [runtime.workspace]; }
function changed() { runtime.contextToken++; runtime.version++; runtime.listeners.forEach(listener => listener()); }
export const subscribeCadWorkspace = (listener: () => void) => { runtime.listeners.add(listener); return () => { runtime.listeners.delete(listener); }; };
export const getCadWorkspaceVersion = () => runtime.version;
export const getCadContextToken = () => runtime.contextToken;
export const getCadTabs = (): readonly CadWorkspace[] => runtime.tabs;
export function getCadWorkspace() {
  runtime.workspace.origin ??= { draftId: useQuoteStore.getState().draftSessionId, route: '/upload' };
  return runtime.workspace as typeof runtime.workspace & { origin: CadOrigin };
}
function initialize() {
  runtime.workspace.controller.layers.reset();
  runtime.workspace.controller.advanced.reset();
  const store = useEditorStore.getState(); store.reset(); store.updateSettings({ autoDetectErrors: false }); store.setCamera({ x: -20, y: -20, zoom: 4 });
  runtime.workspace.initialEntities = useEditorStore.getState().entities;
}
export function attachCadWorkspace() {
  if (runtime.attached) throw new Error('Mini CAD workspace is already attached');
  const previous = useEditorStore.getState();
  if (runtime.workspace.retained) useEditorStore.setState(runtime.workspace.retained); else initialize();
  runtime.attached = true;
  runtime.contextToken++;
  return () => { if (!runtime.attached) return; retainActive(); useEditorStore.setState(previous); runtime.attached = false; runtime.contextToken++; };
}
function retainActive() {
  // Cancel while the controller still owns the shared editor; never run an inactive controller against another tab.
  if (runtime.workspace.controller.transform.modal()) runtime.workspace.controller.transform.backFromErase();
  runtime.workspace.controller.cancel();
  useEditorStore.setState({ currentSnap: null, isDragging: false, selectionBox: null, drawingState: null });
  runtime.workspace.retained = useEditorStore.getState();
}
export function switchCadDrawing(id: string) {
  if (!runtime.attached) throw new Error('CAD workspace is detached');
  const target = runtime.tabs.find(tab => tab.id === id);
  if (!target || target === runtime.workspace) return;
  retainActive(); runtime.workspace = target;
  if (runtime.workspace.retained) useEditorStore.setState(runtime.workspace.retained); else initialize();
  changed();
}
export function createCadDrawing() {
  const origin = getCadWorkspace().origin;
  if (runtime.attached) retainActive();
  runtime.workspace = makeWorkspace({ ...origin, draftId: useQuoteStore.getState().draftSessionId });
  runtime.tabs = [...runtime.tabs, runtime.workspace]; if (runtime.attached) initialize(); changed();
  return runtime.workspace.id;
}
export function cadTabIsDirty(id: string) {
  const tab = runtime.tabs.find(item => item.id === id);
  if (!tab) return false;
  const map = tab === runtime.workspace && runtime.attached ? useEditorStore.getState().entities : tab.retained?.entities ?? new Map();
  if (tab.layerBaseline !== null ? layerFingerprint(map) !== tab.layerBaseline : layerIsDirty(map)) return true;
  const baseAuxFp = tab.auxBaseline ?? (tab.initialEntities ? auxFingerprint(tab.initialEntities) : null);
  if (baseAuxFp !== null ? auxFingerprint(map) !== baseAuxFp : auxIsDirty(map)) return true;
  const fingerprint = documentFingerprint([...map.values()]);
  return tab.baseline !== null ? fingerprint !== tab.baseline : tab.addedFingerprint !== null ? fingerprint !== tab.addedFingerprint : map.size > 0;
}
export function closeCadDrawing(id: string, discard = false) {
  if (!runtime.attached) throw new Error('CAD workspace is detached');
  const index = runtime.tabs.findIndex(tab => tab.id === id);
  if (index < 0) return false;
  if (!discard && cadTabIsDirty(id)) return false;
  const closingActive = runtime.tabs[index] === runtime.workspace;
  if (closingActive) retainActive();
  runtime.tabs = runtime.tabs.filter(tab => tab.id !== id);
  if (closingActive) {
    runtime.workspace = runtime.tabs[Math.min(index, runtime.tabs.length - 1)] ?? makeWorkspace(runtime.workspace.origin);
    if (!runtime.tabs.length) runtime.tabs = [runtime.workspace];
    if (runtime.workspace.retained) useEditorStore.setState(runtime.workspace.retained); else initialize();
  }
  changed(); return true;
}
/** Explicit Export-copy-then-close only. A receipt is not a native Saved marker. */
export function closeCadDrawingAfterExport(id: string) {
  const tab=runtime.tabs.find(item=>item.id===id),receipt=tab?.lastExport;
  const map=tab===runtime.workspace&&runtime.attached?useEditorStore.getState().entities:tab?.retained?.entities;
  if(!receipt||!map||receipt.documentId!==id||receipt.entities!==map||receipt.fingerprint!==documentFingerprint([...map.values()])||receipt.layerFingerprint!==layerFingerprint(map))return false;
  return closeCadDrawing(id,true);
}
export function markCadSaved(source: DxfSource) {
  const map = runtime.attached ? useEditorStore.getState().entities : runtime.workspace.retained?.entities;
  if (!map) return false;
  runtime.workspace.source = source; runtime.workspace.baseline = documentFingerprint([...map.values()]); runtime.workspace.layerBaseline = layerFingerprint(map); runtime.workspace.auxBaseline = auxFingerprint(map); runtime.workspace.lastExport = null; changed(); return true;
}
/** Normal Open preserves existing documents. Reuse only a genuinely untouched scratch. */
export function openCadSource(source: DxfSource, target: QuoteEditTarget | null = null) {
  const store = useEditorStore.getState();
  if (runtime.workspace.source || runtime.workspace.editTarget || cadIsDirty() || store.undoStack.length || store.redoStack.length || store.entities.size) createCadDrawing();
  replaceCadSource(source, target);
  changed();
}
/** Explicit workspace reset retained for tests and legacy New-Part entry; product New creates a tab. */
export function resetCadDrawing() {
  runtime.workspace.controller.layers.reset();
  runtime.workspace.controller.advanced.reset();
  runtime.workspace.editTarget = null; runtime.workspace.applyRequest = null;
  runtime.workspace.source = null; runtime.workspace.baseline = null; runtime.workspace.layerBaseline = null; runtime.workspace.auxBaseline = null; runtime.workspace.initialEntities = null; runtime.workspace.lastExport = null;
  runtime.workspace.controller.cancel(); runtime.workspace.retained = null; runtime.workspace.request = null; runtime.workspace.notice = ''; runtime.workspace.addedFingerprint = null; runtime.workspace.drawingNumber = runtime.nextDrawingNumber++;
  runtime.workspace.id = `cad-document-${runtime.workspace.drawingNumber}`; runtime.tabs = [runtime.workspace];
  if (runtime.attached) initialize();
  changed();
}
/** Strict tenant-isolation reset: clears all CAD tabs, handoffs, and editor store memory on logout or tenant switch. */
export function clearCadWorkspaceForTenantReset() {
  runtime.quoteHandoff = null;
  runtime.externalOpenHandoff = null;
  resetCadDrawing();
  if (!runtime.attached) {
    useEditorStore.getState().reset();
  }
}
export function cadIsDirty() {
  return cadTabIsDirty(runtime.workspace.id);
}
export function openCadFromQuote(route: CadOrigin['route']) {
  if (runtime.workspace.editTarget) { runtime.workspace.notice = 'Đã khôi phục bản vẽ đang sửa từ báo giá; New để vẽ part mới.'; return; }
  if (!cadIsDirty() && !runtime.workspace.source) {
    const map = runtime.attached ? useEditorStore.getState().entities : runtime.workspace.retained?.entities;
    if (map?.size) createCadDrawing();
    runtime.workspace.notice = '';
  }
  else runtime.workspace.notice = 'Đã khôi phục bản vẽ chưa thêm; hình học và Undo được giữ lại. New để tạo bản vẽ trống.';
  const origin = { draftId: useQuoteStore.getState().draftSessionId, route };
  if (runtime.workspace.origin?.draftId !== origin.draftId) runtime.workspace.request = null;
  else if (runtime.workspace.request) runtime.workspace.request.origin = { ...origin };
  runtime.workspace.origin = origin;
}

/** Confirmed replacement only; no quote mutation and no history inherited from another source. */
export function replaceCadSource(source: DxfSource, target: QuoteEditTarget | null = null) {
  runtime.workspace.controller.advanced.reset();
  if (!runtime.attached) throw new Error('CAD workspace is detached');
  runtime.workspace.controller.cancel();
  initialize();
  const entities = structuredClone(source.document.entities);
  runtime.workspace.source = source; runtime.workspace.baseline = documentFingerprint(entities); runtime.workspace.layerBaseline = null; runtime.workspace.auxBaseline = null; runtime.workspace.lastExport = null;
  runtime.workspace.request = null; runtime.workspace.addedFingerprint = null; runtime.workspace.notice = '';
  runtime.workspace.editTarget = target; runtime.workspace.applyRequest = null;
  if (target) runtime.workspace.origin = { draftId: target.draftId, route: target.route };
  useEditorStore.getState().setEntities(entities);
  if(source.document.layers)bindLayerDocument(useEditorStore.getState().entities,structuredClone(source.document.layers));
  runtime.workspace.layerBaseline = layerFingerprint(useEditorStore.getState().entities);
  runtime.workspace.auxBaseline = auxFingerprint(useEditorStore.getState().entities);
  if (target) {
    const row = target.files.find(f => f.id === target.fileId)!;
    const handles = new Set((row.originalEntityIds ?? []).map(h => h.replace(/^handle-/i, '').toUpperCase()));
    let matched = entities.filter(e => !row.isFromMultiPart || handles.has(e.id.slice(4).toUpperCase()));
    if (matched.length === 0 && row.isFromMultiPart && row.partPolygon?.boundingBox) {
      const bb = row.partPolygon.boundingBox;
      const pad = 0.5;
      const inBox = (x: number, y: number) =>
        x >= bb.minX - pad && x <= bb.maxX + pad && y >= bb.minY - pad && y <= bb.maxY + pad;
      matched = entities.filter(e => {
        if (e.type === 'LINE') return inBox(e.start.x, e.start.y) && inBox(e.end.x, e.end.y);
        if (e.type === 'CIRCLE' || e.type === 'ARC') return inBox(e.center.x, e.center.y);
        if (e.type === 'POLYLINE') return e.vertices.length > 0 && e.vertices.every(v => inBox(v.x, v.y));
        return false;
      });
    }
    useEditorStore.getState().setSelection(matched.map(e => e.id));
  }
  runtime.contextToken++;
}

export function queueQuoteEdit(target: QuoteEditTarget) { runtime.quoteHandoff = target; }
export function getQuoteEditHandoff(id?: string) { return id && runtime.quoteHandoff?.handoffId === id ? runtime.quoteHandoff : null; }
export function queueCadExternalOpen(handoff: CadExternalOpenHandoff) { runtime.externalOpenHandoff = handoff; }
export function consumeCadExternalOpenHandoff(id?: string): CadExternalOpenHandoff | null {
  if (!id || runtime.externalOpenHandoff?.handoffId !== id) return null;
  const handoff = runtime.externalOpenHandoff;
  runtime.externalOpenHandoff = null;
  return handoff;
}
export function openExternalCadHandoff(handoff: CadExternalOpenHandoff) {
  openCadSource(handoff.source, null);
  runtime.workspace.origin = { draftId: useQuoteStore.getState().draftSessionId, route: handoff.originRoute };
  if (handoff.notice) runtime.workspace.notice = handoff.notice;
  changed();
}
export function resumeQuoteEdit(target: QuoteEditTarget) {
  const matching = runtime.tabs.find(tab => tab.editTarget?.draftId === target.draftId && tab.editTarget?.fileId === target.fileId && tab.editTarget?.signature === target.signature && tab.source);
  if (matching && matching !== runtime.workspace && runtime.attached) switchCadDrawing(matching.id);
  const current = runtime.workspace.editTarget;
  if (!current || current.draftId !== target.draftId || current.fileId !== target.fileId || current.signature !== target.signature || !runtime.workspace.source) return false;
  runtime.workspace.editTarget = target; runtime.workspace.origin = { draftId: target.draftId, route: target.route };
  runtime.workspace.applyRequest = null;
  runtime.workspace.notice = 'Đã khôi phục chỉnh sửa đúng part; bản vẽ và Undo được giữ lại.';
  return true;
}

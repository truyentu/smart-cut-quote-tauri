import { useEffect, useRef, useState } from 'react';
import { getAppPlatform, isWebPlatform } from '../../platform';
import { useEditorStore } from '../../lib/dxf-editor/store';
import {
  confirmDxfSource,
  exportDxfCopy,
  loadDxf,
  nativeDxfIO,
  saveDxf,
  selectedDxfIO,
  sha256,
  type DxfSource,
  type LoadedDxf,
} from './dxfFileSession';
import { documentFingerprint } from './quoteBridge';
import {
  cadIsDirty,
  getCadContextToken,
  getCadWorkspace,
  markCadSaved,
  openCadSource,
  type CadExportReceipt,
} from './workspaceSession';
import { assertQuoteTarget, type QuoteEditTarget } from './quoteEditTarget';
import { useQuoteStore } from '../../stores/quoteStore';
import { getLayerDocument, layerFingerprint } from './layerDocument';
import { asStoreCadEntity, bindCadAuxDocument, getCadAuxDocument } from './cadEntities';
import {
  inspectForgivingDxf,
  writeForgivingDxf,
  type ForgivingDxfInspectResult,
} from './forgivingDxfCodec';
import { convertDwgPathToDxfPath } from '../../services/dwgConverterService';
import { ensureMultipleStepQuotasAuthorized } from '../../services/stepUnfoldService';
import { isWebGuestRestricted, openWebAuthModal } from '../../services/webGuestMode';

async function ensureCadWorkspaceStepQuotasAuthorized(): Promise<void> {
  if (!isWebPlatform() || isWebGuestRestricted()) return;
  const workspace = getCadWorkspace();
  const shas = new Set<string>();
  for (const f of workspace.editTarget?.files || []) {
    const sha = f.sheetMetalMeta?.sourceStepSha256?.trim();
    if (sha) shas.add(sha);
  }
  for (const sha of workspace.source?.stepShas || []) {
    if (sha?.trim()) shas.add(sha.trim());
  }
  if (workspace.source?.path) {
    const normSrc = workspace.source.path.replace(/\\/g, '/').toLowerCase();
    for (const f of useQuoteStore.getState().files) {
      const normPath = (f.path || '').replace(/\\/g, '/').toLowerCase();
      const normClean = (f.sheetMetalMeta?.cleanCutDxfPath || '').replace(/\\/g, '/').toLowerCase();
      if (normPath === normSrc || (normClean && normClean === normSrc)) {
        const sha = f.sheetMetalMeta?.sourceStepSha256?.trim();
        if (sha) shas.add(sha);
      }
    }
  }
  if (shas.size > 0) {
    await ensureMultipleStepQuotasAuthorized(shas);
  }
}

export type PendingDxfState = LoadedDxf & {
  target?: QuoteEditTarget;
  forgiving?: ForgivingDxfInspectResult | null;
  rawContent?: string;
};

export function useCadFiles(onOpen: () => void) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingDxfState | null>(null);
  const [error, setError] = useState('');
  const [operation, setOperation] = useState<'open' | 'export' | 'save' | 'save-as' | null>(null);
  const [, redraw] = useState(0);
  const lock = useRef(false);
  const alive = useRef(false);
  const epoch = useRef(0);
  const expected = useRef('');
  const expectedContext = useRef(0);
  const expectedMap = useRef(useEditorStore.getState().entities);
  const exporting = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      epoch.current++;
      lock.current = false;
    };
  }, []);

  const currentFingerprint = () =>
    documentFingerprint([...useEditorStore.getState().entities.values()]) +
    layerFingerprint(useEditorStore.getState().entities);

  function begin(kind: 'open' | 'export' | 'save' | 'save-as') {
    const workspace = getCadWorkspace();
    if (lock.current) return null;
    if (
      workspace.controller.getSnapshot().tool !== 'select' ||
      workspace.controller.layers.pending() ||
      workspace.controller.advanced.pending()
    ) {
      setError('Kết thúc lệnh bằng Enter hoặc Esc trước khi Open/Export.');
      return null;
    }
    lock.current = true;
    exporting.current = kind === 'export';
    setOperation(kind);
    setBusy(true);
    setError('');
    expectedMap.current = useEditorStore.getState().entities;
    expected.current = currentFingerprint();
    expectedContext.current = getCadContextToken();
    return ++epoch.current;
  }

  const valid = (id: number) => alive.current && id === epoch.current;

  function check(id: number) {
    if (
      !valid(id) ||
      expectedContext.current !== getCadContextToken() ||
      expectedMap.current !== useEditorStore.getState().entities ||
      expected.current !== currentFingerprint()
    ) {
      throw new Error('Bản vẽ/session đã thay đổi; không áp dụng kết quả cũ.');
    }
  }

  function finish(id: number) {
    if (valid(id)) {
      lock.current = false;
      setBusy(false);
      setOperation(null);
    }
  }

  async function requestOpen(path?: string, target?: QuoteEditTarget) {
    const id = begin('open');
    if (id === null) return;
    try {
      const selected =
        path ??
        ((await getAppPlatform().dialogs.openFiles({
          multiple: false,
          directory: false,
          filters: [{ name: 'CAD Drawings (DXF, DWG)', extensions: ['dxf', 'dwg'] }],
        }))?.[0] ?? null);
      if (!valid(id)) return;
      if (!selected || Array.isArray(selected)) {
        finish(id);
        return;
      }
      if (target) {
        const state = useQuoteStore.getState();
        assertQuoteTarget(target, state.draftSessionId, state.files);
      }
      const effectivePath = /\.dwg$/i.test(selected)
        ? (await convertDwgPathToDxfPath(selected)).dxfPath
        : selected;
      if (!valid(id)) return;
      // Read source DXF exactly once and share the buffer between strict inspectDxf and forgiving intake.
      const rawContent = await nativeDxfIO.read(effectivePath);
      if (typeof rawContent !== 'string') throw new Error('Không đọc được DXF');
      const cachedIo = { ...nativeDxfIO, read: async () => rawContent };
      const loaded = await loadDxf(effectivePath, cachedIo);
      check(id);
      let forgiving: ForgivingDxfInspectResult | null = null;
      if (!loaded.document) {
        const probe = inspectForgivingDxf(rawContent);
        if (!probe.framingError && probe.ok) {
          forgiving = probe;
        }
      }
      setPending({ ...loaded, forgiving, rawContent, target });
      setBusy(false);
      // Lock remains held until inventory is dismissed/confirmed.
    } catch (cause) {
      if (valid(id)) {
        setError(String(cause instanceof Error ? cause.message : cause));
        finish(id);
      }
    }
  }

  function dismiss() {
    if (exporting.current && lock.current) return;
    epoch.current++;
    lock.current = false;
    setPending(null);
    setBusy(false);
    setOperation(null);
  }

  async function confirm() {
    if (!pending?.document || busy) return;
    const id = epoch.current;
    setBusy(true);
    try {
      check(id);
      const source = await confirmDxfSource(pending);
      check(id);
      if (pending.target) {
        const state = useQuoteStore.getState();
        assertQuoteTarget(pending.target, state.draftSessionId, state.files);
      }
      openCadSource(source, pending.target ?? null);
      setPending(null);
      onOpen();
    } catch (cause) {
      if (valid(id)) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setPending(null);
      }
    } finally {
      finish(id);
    }
  }

  async function confirmForgiving() {
    if (!pending?.forgiving || !pending.forgiving.ok || pending.forgiving.framingError || busy) return;
    const id = epoch.current;
    setBusy(true);
    try {
      check(id);
      const currentDisk = await nativeDxfIO.read(pending.path);
      if (typeof currentDisk !== 'string' || (await sha256(currentDisk)) !== pending.sha256) {
        throw new Error('File nguồn đã thay đổi trên đĩa. Giữ bản vẽ hiện tại; mở lại file nguồn để kiểm tra.');
      }
      check(id);
      if (pending.target) {
        const state = useQuoteStore.getState();
        assertQuoteTarget(pending.target, state.draftSessionId, state.files);
      }
      const fg = pending.forgiving;
      const storeEntities = fg.entities.map(asStoreCadEntity);
      const rawContent = pending.rawContent ?? currentDisk;
      const forgivingSource: DxfSource = {
        path: pending.path,
        sha256: pending.sha256,
        document: {
          content: rawContent,
          inventory: fg.inventory,
          entities: storeEntities,
          layerColor: fg.layerDoc?.layers.get('0')?.color ?? '#ffffff',
          records: [],
          entityStart: 0,
          entityEnd: 0,
          headerEnd: 0,
          maxHandle: 0x100,
          newline: rawContent.includes('\r\n') ? '\r\n' : '\n',
          layers: fg.layerDoc ?? undefined,
        },
        managed: false,
        forgiving: true,
      };
      openCadSource(forgivingSource, pending.target ?? null);
      const loadedMap = useEditorStore.getState().entities;
      if (fg.auxDoc) {
        bindCadAuxDocument(loadedMap, {
          ...fg.auxDoc,
          dxfMeta: fg.dxfMeta ? { ...fg.dxfMeta, sourcePath: pending.path } : null,
        });
      }
      // Establish clean auxBaseline while preserving managed: false so original customer file is never overwritten directly.
      markCadSaved(forgivingSource);
      setPending(null);
      onOpen();
    } catch (cause) {
      if (valid(id)) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setPending(null);
      }
    } finally {
      finish(id);
    }
  }

  async function exportCopy() {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return null;
    }
    const id = begin('export');
    if (id === null) return null;
    const workspace = getCadWorkspace();
    const source = workspace.source;
    try {
      await ensureCadWorkspaceStepQuotasAuthorized();
      const map = useEditorStore.getState().entities;
      const captured = structuredClone([...map.values()]);
      const layers = structuredClone(getLayerDocument(map));
      const defaultPath = source
        ? source.path.replace(/\.dxf$/i, '') + '-copy.dxf'
        : `Drawing${workspace.drawingNumber}-copy.dxf`;
      const path = await getAppPlatform().dialogs.pickSaveTargetPath({
        title: 'Export DXF copy — chọn tên file mới',
        filters: [{ name: 'ASCII DXF', extensions: ['dxf'] }],
        defaultPath,
      });
      if (!path) return null;
      check(id);
      const copy = await exportDxfCopy(
        source,
        captured,
        selectedDxfIO(path),
        () => {
          check(id);
          if (workspace.source !== source) throw new Error('Source session đã thay đổi');
        },
        layers,
      );
      check(id);
      const receipt: CadExportReceipt = {
        ...copy,
        documentId: workspace.id,
        entities: map,
        fingerprint: documentFingerprint([...map.values()]),
        layerFingerprint: layerFingerprint(map),
      };
      workspace.lastExport = receipt;
      redraw(v => v + 1);
      return receipt;
    } catch (cause) {
      if (valid(id)) setError(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      finish(id);
    }
  }

  async function exportForgiving() {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return null;
    }
    const id = begin('export');
    if (id === null) return null;
    const workspace = getCadWorkspace();
    const source = workspace.source;
    try {
      await ensureCadWorkspaceStepQuotasAuthorized();
      const map = useEditorStore.getState().entities;
      const layers = structuredClone(getLayerDocument(map));
      const aux = getCadAuxDocument(map);
      const content = writeForgivingDxf(map, layers, aux, aux.dxfMeta);
      const verified = inspectForgivingDxf(content);
      if (!verified.ok || verified.framingError) {
        throw new Error('Forgiving DXF export: nội dung xuất không vượt qua kiểm tra framing.');
      }
      const defaultPath = source
        ? source.path.replace(/\.dxf$/i, '') + '-forgiving.dxf'
        : `Drawing${workspace.drawingNumber}-forgiving.dxf`;
      const path = await getAppPlatform().dialogs.pickSaveTargetPath({
        title: 'Export Forgiving DXF — chọn tên file mới',
        filters: [{ name: 'ASCII DXF', extensions: ['dxf'] }],
        defaultPath,
      });
      if (!path) return null;
      check(id);
      const result = await selectedDxfIO(path).create(crypto.randomUUID(), content);
      if (!result.path || result.content !== content) {
        throw new Error('Export Forgiving DXF: path/readback trả về không hợp lệ.');
      }
      const actual = await nativeDxfIO.read(result.path);
      if (actual !== content) {
        throw new Error('Export Forgiving DXF: nội dung trên đĩa khác nội dung đã ghi.');
      }
      check(id);
      const digest = await sha256(actual);
      const receipt: CadExportReceipt = {
        path: result.path,
        content: actual,
        sha256: digest,
        documentId: workspace.id,
        entities: map,
        fingerprint: documentFingerprint([...map.values()]),
        layerFingerprint: layerFingerprint(map),
      };
      workspace.lastExport = receipt;
      redraw(v => v + 1);
      return receipt;
    } catch (cause) {
      if (valid(id)) setError(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      finish(id);
    }
  }

  function shouldUseForgivingSave(
    source: DxfSource | null,
    map: Map<string, import('../../lib/dxf-editor/types').CADEntity>,
  ): boolean {
    if (source?.forgiving) return true;
    const aux = getCadAuxDocument(map);
    if (aux.dxfMeta !== null || aux.blocks.size > 0) return true;
    for (const e of map.values()) {
      if (!['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type)) return true;
      if (e.type === 'POLYLINE' && e.vertices.some(v => Math.abs(v.bulge ?? 0) > 1e-9)) return true;
    }
    return false;
  }

  async function persistForgivingSave(
    mode: 'save' | 'save-as',
    targetPath: string,
    source: DxfSource | null,
    map: Map<string, import('../../lib/dxf-editor/types').CADEntity>,
    id: number,
  ): Promise<DxfSource> {
    const layers = structuredClone(getLayerDocument(map));
    const aux = getCadAuxDocument(map);
    const content = writeForgivingDxf(map, layers, aux, aux.dxfMeta);
    const verified = inspectForgivingDxf(content);
    if (!verified.ok || verified.framingError) {
      throw new Error('Forgiving DXF save: nội dung xuất không vượt qua kiểm tra framing.');
    }
    if (mode === 'save' && source) {
      const diskNow = await nativeDxfIO.read(source.path);
      if (typeof diskNow !== 'string' || (await sha256(diskNow)) !== source.sha256) {
        throw new Error('File nguồn đã thay đổi trên đĩa. Giữ bản vẽ hiện tại; mở lại file nguồn để kiểm tra.');
      }
    }
    check(id);
    const requestId = crypto.randomUUID();
    let result: { path: string; content: string };
    if (mode === 'save') {
      if (!nativeDxfIO.replace) {
        throw new Error('Save cần backend replace an toàn; dùng Save As để tạo file mới.');
      }
      result = await nativeDxfIO.replace(targetPath, requestId, content);
    } else {
      result = await selectedDxfIO(targetPath).create(requestId, content);
    }
    if (
      !result.path ||
      result.path.replace(/\\/g, '/').toLowerCase() !== targetPath.replace(/\\/g, '/').toLowerCase() ||
      result.content !== content
    ) {
      throw new Error('Save: path/readback trả về không hợp lệ; bản vẽ trong bộ nhớ được giữ nguyên.');
    }
    check(id);
    const actual = await nativeDxfIO.read(result.path);
    if (actual !== content) {
      throw new Error('Save: nội dung trên đĩa khác revision đã ghi.');
    }
    const reParsed = inspectForgivingDxf(actual);
    if (!reParsed.ok || reParsed.framingError) {
      throw new Error('Save: không đọc lại được bản Forgiving DXF vừa ghi.');
    }
    const digest = await sha256(actual);
    check(id);
    return {
      path: result.path,
      sha256: digest,
      document: {
        content: actual,
        inventory: reParsed.inventory,
        entities: reParsed.entities.map(asStoreCadEntity),
        layerColor: reParsed.layerDoc?.layers.get('0')?.color ?? '#ffffff',
        records: [],
        entityStart: 0,
        entityEnd: 0,
        headerEnd: 0,
        maxHandle: 0x100,
        newline: actual.includes('\r\n') ? '\r\n' : '\n',
        layers: reParsed.layerDoc ?? undefined,
      },
      managed: true,
      forgiving: true,
    };
  }

  async function saveAs() {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return null;
    }
    const id = begin('save-as');
    if (id === null) return null;
    const workspace = getCadWorkspace();
    const source = workspace.source;
    try {
      await ensureCadWorkspaceStepQuotasAuthorized();
      const map = useEditorStore.getState().entities;
      const captured = structuredClone([...map.values()]);
      const layers = structuredClone(getLayerDocument(map));
      const defaultPath = source
        ? source.path.replace(/\.dxf$/i, '') + '-save-as.dxf'
        : `Drawing${workspace.drawingNumber}.dxf`;
      const path = await getAppPlatform().dialogs.pickSaveTargetPath({
        title: 'Save DXF As — chọn tên file mới',
        filters: [{ name: 'ASCII DXF', extensions: ['dxf'] }],
        defaultPath,
      });
      if (!path) return null;
      check(id);
      const next = shouldUseForgivingSave(source, map)
        ? await persistForgivingSave('save-as', path, source, map, id)
        : await saveDxf(source, captured, selectedDxfIO(path), {
            mode: 'save-as',
            targetPath: path,
            assertCurrent: () => check(id),
            layers,
          });
      check(id);
      if (getCadWorkspace() !== workspace) throw new Error('Session đã đổi; không áp dụng kết quả Save As cũ.');
      markCadSaved(next);
      redraw(v => v + 1);
      return next;
    } catch (cause) {
      if (valid(id)) setError(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      finish(id);
    }
  }

  async function saveDocument() {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return null;
    }
    const workspace = getCadWorkspace();
    const source = workspace.source;
    if (!source?.managed) return saveAs();
    const id = begin('save');
    if (id === null) return null;
    try {
      await ensureCadWorkspaceStepQuotasAuthorized();
      const map = useEditorStore.getState().entities;
      const captured = structuredClone([...map.values()]);
      const layers = structuredClone(getLayerDocument(map));
      const next = shouldUseForgivingSave(source, map)
        ? await persistForgivingSave('save', source.path, source, map, id)
        : await saveDxf(source, captured, nativeDxfIO, {
            mode: 'save',
            targetPath: source.path,
            assertCurrent: () => check(id),
            layers,
          });
      check(id);
      if (getCadWorkspace() !== workspace) throw new Error('Session đã đổi; không áp dụng kết quả Save cũ.');
      markCadSaved(next);
      redraw(v => v + 1);
      return next;
    } catch (cause) {
      if (valid(id)) setError(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      finish(id);
    }
  }

  return {
    busy,
    pending,
    error,
    operation,
    locked: () => lock.current,
    blocked: busy || pending !== null,
    requestOpen,
    exportCopy,
    exportForgiving,
    save: saveDocument,
    saveAs,
    dismiss,
    confirm,
    confirmForgiving,
    dirty: cadIsDirty(),
  };
}

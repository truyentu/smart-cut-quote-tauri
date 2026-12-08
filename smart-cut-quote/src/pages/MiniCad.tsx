import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEditorStore } from '../lib/dxf-editor/store';
import { type CadTool } from '../components/mini-cad/session';
import { attachCadWorkspace, getCadWorkspace, getCadContextToken, createCadDrawing, switchCadDrawing, closeCadDrawing, closeCadDrawingAfterExport, getCadTabs, cadTabIsDirty, subscribeCadWorkspace, getCadWorkspaceVersion, getQuoteEditHandoff, resumeQuoteEdit, consumeCadExternalOpenHandoff, openExternalCadHandoff } from '../components/mini-cad/workspaceSession';
import { CadTabs } from '../components/mini-cad/CadTabs';
import { CadRibbon } from '../components/mini-cad/CadRibbon';
import { CadIcon } from '../components/mini-cad/CadIcons';
import { CadCloseDialog } from '../components/mini-cad/CadCloseDialog';
import { applyDrawingToQuote, captureQuoteEdit, createApplyRequest, createForgivingApplyRequest, type ApplyRequest } from '../components/mini-cad/quoteEditBridge';
import { addDrawingToQuote, createAddRequest, documentFingerprint, type AddRequest } from '../components/mini-cad/quoteBridge';
import { MiniCadCanvas } from '../components/mini-cad/MiniCadCanvas';
import type { CADEntity, Point2D } from '../lib/dxf-editor/types';
import { useCadFiles } from '../components/mini-cad/useCadFiles';
import { CadFileDialogs } from '../components/mini-cad/CadFileDialogs';
import { SnapSettingsDialog, type ExtendedSnapSettings } from '../components/mini-cad/SnapSettingsDialog';
import { ModifyPanel, Pack2ToolPanel } from '../components/mini-cad/ModifyPanel';
import { InquiryOverlayPanel } from '../components/mini-cad/InquiryOverlayPanel';
import { OverkillDialog } from '../components/mini-cad/OverkillDialog';
import { ContourRepairDialog } from '../components/mini-cad/ContourRepairDialog';
import { CurvePanel } from '../components/mini-cad/CurvePanel';
import { TransformPanel, TransformEraseDialog } from '../components/mini-cad/TransformPanel';
import { AdvancedPropertiesPanel } from '../components/mini-cad/AdvancedPropertiesPanel';
import { PatternDrawPanel } from '../components/mini-cad/PatternDrawPanel';
import { AnnotationPanel } from '../components/mini-cad/AnnotationPanel';
import { BlockDialog } from '../components/mini-cad/BlockDialog';
import { PurgeUnitsModal } from '../components/mini-cad/PurgeUnitsModal';
import { PlotModal } from '../components/mini-cad/PlotModal';
import { QuickSelectModal } from '../components/mini-cad/QuickSelectModal';
import { AciColorLinetypeModal } from '../components/mini-cad/AciColorLinetypeModal';
import { extractPolylineGrips } from '../components/mini-cad/plineFenceBoundary';
import { isCurveTool, arcSweep } from '../components/mini-cad/curveGeometry';
import { pointSnapModes, type PointSnapMode } from '../components/mini-cad/pointSnap';
import { LayerManager } from '../components/mini-cad/LayerManager';
import { GeneralProperties } from '../components/mini-cad/GeneralProperties';
import { getLayerDocument, assertLayerPersistence, effectiveEntities, effectiveEntity } from '../components/mini-cad/layerDocument';
import { asAnyCadEntity, asStoreCadEntity, getCadAuxDocument } from '../components/mini-cad/cadEntities';
import { ellipseRadii, isFullEllipse } from '../components/mini-cad/ellipseSplineGeometry';
import { partitionCncCutInventory } from '../components/mini-cad/xlineRayGeometry';
import { computeDimensionGeometry } from '../components/mini-cad/annotationEngine';
import { expandInsertPrimitives } from '../components/mini-cad/blockEngine';
import './MiniCad.css';
import { fitCadCamera, cadZoomPercent } from '../components/mini-cad/viewportCamera';
import { POLAR_INCREMENTS, type PolarIncrementDeg } from '../components/mini-cad/otrackPolar';
import { classifySpacebarAction, resolveCanonicalAlias } from '../components/mini-cad/ddeInput';
import { PhotoToCadModal } from '../features/photo-to-cad/components/PhotoToCadModal';
import FeedbackDialog from '../components/Feedback/FeedbackDialog';
import MobileMiniCadRedirect from '../components/SaaS/MobileMiniCadRedirect';
import TrialLimitReachedDialog from '../components/SaaS/TrialLimitReachedDialog';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import {
  isWebAuthModalOpen,
  isWebGuestRestricted,
  openWebAuthModal,
  useWebAuthModalOpen,
  useWebGuestMode,
  useWebPendingZaloCode,
} from '../services/webGuestMode';

const PATTERN_DRAW_TOOLS = new Set<CadTool>([
  'arrayRect',
  'arrayPolar',
  'polygon',
  'slot',
  'ellipse',
  'spline',
  'xline',
  'ray',
  'polyline',
]);

const ANNOTATION_TOOLS = new Set<CadTool>([
  'text',
  'mtext',
  'dimension',
  'mleader',
  'hatch',
]);

const QUOTE_EXCLUDED_TYPES = new Set<string>([
  'XLINE',
  'RAY',
  'TEXT',
  'MTEXT',
  'DIMENSION',
  'MLEADER',
  'HATCH',
  'CENTERMARK',
  'CENTERLINE',
]);

function cutReadyEntitiesForQuote(map: Map<string, CADEntity>): CADEntity[] {
  const aux = getCadAuxDocument(map);
  const inv = partitionCncCutInventory(
    [...map.values()].map(asAnyCadEntity),
    aux.cncIntents,
    aux.blocks,
  );
  const out: CADEntity[] = [];
  for (const entity of inv.cutEntities) {
    if (entity.type === 'INSERT') {
      const expanded = expandInsertPrimitives(entity, aux.blocks);
      const subInv = partitionCncCutInventory(expanded, aux.cncIntents, aux.blocks);
      for (const prim of subInv.cutEntities) {
        if (!QUOTE_EXCLUDED_TYPES.has(prim.type) && prim.type !== 'INSERT') {
          out.push(asStoreCadEntity(prim));
        }
      }
    } else if (!QUOTE_EXCLUDED_TYPES.has(entity.type)) {
      out.push(asStoreCadEntity(entity));
    }
  }
  return out;
}

const toolNames: Record<CadTool, string> = {
  rotate: 'Rotate',
  mirror: 'Mirror',
  scale: 'Scale',
  arc3p: 'Arc 3P',
  circle2p: 'Circle 2P',
  circle3p: 'Circle 3P',
  select: 'Select',
  line: 'Line',
  polyline: 'Polyline',
  rectangle: 'Rectangle',
  circle: 'Circle',
  move: 'Move',
  copy: 'Copy',
  trim: 'Trim',
  extend: 'Extend',
  offset: 'Offset',
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  stretch: 'Stretch',
  break: 'Break',
  breakAtPoint: 'Break at Point',
  lengthen: 'Lengthen',
  pedit: 'Pedit',
  explode: 'Explode',
  inquiry: 'Measure',
  arrayRect: 'Rect Array',
  arrayPolar: 'Polar Array',
  polygon: 'Polygon',
  slot: 'Slot',
  ellipse: 'Ellipse',
  spline: 'Spline',
  xline: 'XLine',
  ray: 'Ray',
  text: 'Text',
  mtext: 'MText',
  dimension: 'Dimension',
  mleader: 'MLeader',
  hatch: 'Hatch',
  circleDia: 'Circle Ø',
  circleTtr: 'Circle TTR',
  arcCse: 'Arc CSE',
  arcSer: 'Arc SER',
  align: 'Align',
  trimFence: 'Trim Fence',
  extendFence: 'Extend Fence',
  boundary: 'Boundary',
  copybase: 'CopyBase',
  pasteclip: 'PasteClip',
  pasteblock: 'PasteBlock',
  centermark: 'Centermark',
  centerline: 'Centerline',
  dimContinue: 'DimContinue',
  dimBaseline: 'DimBaseline',
};
const fmt = (value: number) => value.toFixed(3).replace(/\.?0+$/, '') || '0';

/** Product CAD workspace. No Healing wrapper, repair lifecycle or legacy Save callback. */
export default function MiniCad() {
  const { isMobile } = useResponsiveLayout();
  if (isMobile) {
    return <MobileMiniCadRedirect />;
  }
  return <MiniCadWorkspace />;
}

function MiniCadWorkspace() {
  const navigate = useNavigate();
  const location = useLocation();
  const guestMode = useWebGuestMode();
  const pendingZaloCode = useWebPendingZaloCode();
  const guestRestricted = guestMode !== 'none';
  const authModalOpen = useWebAuthModalOpen();
  useSyncExternalStore(subscribeCadWorkspace, getCadWorkspaceVersion);
  const workspace = getCadWorkspace();
  const session = workspace.controller;
  const interaction = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const entities = useEditorStore(s => s.entities), selected = useEditorStore(s => s.selectedIds);
  const undoStack = useEditorStore(s => s.undoStack), redoStack = useEditorStore(s => s.redoStack);
  const camera = useEditorStore(s => s.camera), settings = useEditorStore(s => s.settings);
  const [inspector, setInspector] = useState(true), [input, setInput] = useState('');
  const [cursor, setCursor] = useState<Point2D>({ x: 0, y: 0 });
  const [size, setSize] = useState({ width: 640, height: 480 });
  const [closingId, setClosingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<AddRequest | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const adding = useRef(false);
  const alive = useRef(false), seenHandoff = useRef('');
  const [applyPreview, setApplyPreview] = useState<ApplyRequest | null>(null);
  const commandInput = useRef<HTMLInputElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const [snapSettings, setSnapSettings] = useState(false);
  const [overkillOpen, setOverkillOpen] = useState(false);
  const [contourRepairOpen, setContourRepairOpen] = useState(false);
  const pendingAutoRepairHandoff = useRef<string | null>(null);
  const [blockDialogTab, setBlockDialogTab] = useState<'define' | 'insert' | null>(null);
  const [purgeUnitsTab, setPurgeUnitsTab] = useState<'purge' | 'units' | null>(null);
  const [plotOpen, setPlotOpen] = useState(false);
  const [qselectOpen, setQselectOpen] = useState(false);
  const [aciColorOpen, setAciColorOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [cmdHelpOpen, setCmdHelpOpen] = useState(false);
  const [canvasTheme, setCanvasTheme] = useState<'light' | 'dark'>(() => {
    try {
      const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
      return typeof storage?.getItem === 'function' && storage.getItem('smartcut.minicad.canvasTheme') === 'dark'
        ? 'dark'
        : 'light';
    } catch {
      return 'light';
    }
  });
  const toggleCanvasTheme = () => {
    setCanvasTheme(prev => {
      const next: 'light' | 'dark' = prev === 'light' ? 'dark' : 'light';
      try {
        const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
        if (typeof storage?.setItem === 'function') {
          storage.setItem('smartcut.minicad.canvasTheme', next);
        }
      } catch {
        // Ignore storage errors in restricted environments
      }
      return next;
    });
  };
  const [dismissedIntakeKey, setDismissedIntakeKey] = useState<string | null>(null);
  const files = useCadFiles(() => {
    setInput('');
    setError('');
    setPreview(null);
    setDismissedIntakeKey(null);
    const autoRepairId = pendingAutoRepairHandoff.current;
    if (autoRepairId && getCadWorkspace().editTarget?.handoffId === autoRepairId) {
      pendingAutoRepairHandoff.current = null;
      setContourRepairOpen(true);
    }
    const token = getCadContextToken();
    requestAnimationFrame(() => {
      if (token === getCadContextToken()) {
        fit();
        commandInput.current?.focus();
      }
    });
  });
  const cutEntities = cutReadyEntitiesForQuote(entities);
  const fingerprint = documentFingerprint([...entities.values()]);
  const cutFingerprint = documentFingerprint(cutEntities);
  const dirty = cadTabIsDirty(workspace.id);
  const layerDoc = getLayerDocument(entities);
  const auxDoc = getCadAuxDocument(entities);
  const cncInventory = partitionCncCutInventory(
    effectiveEntities(entities).filter(session.isVisible).map(asAnyCadEntity),
    auxDoc.cncIntents,
    auxDoc.blocks,
  );
  const blocked =
    busy ||
    authModalOpen ||
    preview !== null ||
    applyPreview !== null ||
    closingId !== null ||
    snapSettings ||
    overkillOpen ||
    contourRepairOpen ||
    blockDialogTab !== null ||
    purgeUnitsTab !== null ||
    plotOpen ||
    qselectOpen ||
    aciColorOpen ||
    photoModalOpen ||
    feedbackOpen ||
    files.blocked ||
    !!interaction.layers.deleteId ||
    !!interaction.transform?.confirming;
  const intakeKey = auxDoc.dxfMeta
    ? `${workspace.id}:${auxDoc.dxfMeta.sourcePath ?? ''}:${auxDoc.dxfMeta.version ?? ''}`
    : null;
  const showIntakeBanner = auxDoc.dxfMeta !== null && intakeKey !== dismissedIntakeKey;
  const inputCandidate = session.getInputCandidate();
  const shownCursor = inputCandidate?.point ?? cursor;
  const drawingName = workspace.source?.path.split(/[\\/]/).pop() ?? `Drawing${workspace.drawingNumber}`;
  const activeEntity = selected.size === 1 ? entities.get([...selected][0]) : undefined;
  const activeAnyEntity = activeEntity ? asAnyCadEntity(activeEntity) : undefined;
  useLayoutEffect(attachCadWorkspace, []);
  useLayoutEffect(() => session.layers.sync(), [entities, selected, session]);
  useLayoutEffect(() => session.transform.sync(), [entities, selected, session]);
  useLayoutEffect(() => { session.advanced.prune(); session.advanced.sync(); session.syncPatternSelection(); }, [entities, selected, session]);
  useEffect(() => { if (blocked) { session.clearInputPreview(true); session.cancelGrip(); setInput(''); } }, [blocked, session]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const openId = location.state?.cadOpenId;
    if (openId && seenHandoff.current !== openId) {
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled || seenHandoff.current === openId) return;
        seenHandoff.current = openId;
        const handoff = consumeCadExternalOpenHandoff(openId);
        if (!handoff) { setError('Phiên mở sơ đồ nesting đã hết hạn; quay về Nesting và mở lại.'); return; }
        openExternalCadHandoff(handoff);
        setInput(''); setError(''); setPreview(null); setDismissedIntakeKey(null);
        const token = getCadContextToken();
        requestAnimationFrame(() => { if (token === getCadContextToken()) { fit(); commandInput.current?.focus(); } });
      });
      return () => { cancelled = true; };
    }

    const id = location.state?.cadEditId;
    const autoOpenContourRepair = Boolean(location.state?.autoOpenContourRepair);
    if (!id || seenHandoff.current === id) return;
    let cancelled = false;
    // StrictMode replays mount effects. Start only after that replay so its
    // cleanup cannot invalidate the request while consuming the handoff ID.
    queueMicrotask(() => {
      if (cancelled || seenHandoff.current === id) return;
      seenHandoff.current = id;
      const target = getQuoteEditHandoff(id);
      if (!target) { setError('Session mở part đã hết hạn; quay về và mở lại đúng dòng.'); return; }
      if (!resumeQuoteEdit(target)) {
        pendingAutoRepairHandoff.current = autoOpenContourRepair ? id : null;
        void files.requestOpen(target.sourcePath, target);
      } else if (autoOpenContourRepair) {
        setContourRepairOpen(true);
      }
    });
    return () => { cancelled = true; };
  }, [location.key]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (getCadTabs().some(tab => cadTabIsDirty(tab.id))) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload); return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  function fit() {
    const store = useEditorStore.getState();
    if (!store.entities.size) { store.zoomToFit(size.width, size.height); return; }
    const next = fitCadCamera(store.entities.values(), size.width, size.height);
    if (next) store.setCamera(next);
  }
  function focusProperties() {
    setInspector(true);
    requestAnimationFrame(() => inspectorRef.current?.focus({ preventScroll: true }));
  }
  function openOverkill() {
    if (blocked || files.locked()) return;
    session.cancel();
    setOverkillOpen(true);
    setInput('');
  }
  function closeOverkill() {
    session.setOverkillHighlights([]);
    setOverkillOpen(false);
  }
  function openContourRepair() {
    if (blocked || files.locked()) return;
    session.cancel();
    setContourRepairOpen(true);
    setInput('');
  }
  function closeContourRepair() {
    session.setContourRepairOverlay([], []);
    setContourRepairOpen(false);
  }
  function openBlockDialog(tab: 'define' | 'insert') {
    if (blocked || files.locked()) return;
    session.cancel();
    setBlockDialogTab(tab);
    setInput('');
  }
  function openPurgeUnits(tab: 'purge' | 'units') {
    if (blocked || files.locked()) return;
    session.cancel();
    setPurgeUnitsTab(tab);
    setInput('');
  }
  function openPlot() {
    if (blocked || files.locked()) return;
    setPlotOpen(true);
    setInput('');
  }

  useEffect(() => {
    const req = interaction.uiActionRequest;
    if (!req) return;
    session.clearUiAction();
    if (req.kind === 'open-osnap') setSnapSettings(true);
    else if (req.kind === 'zoom-extents') fit();
    else if (req.kind === 'focus-properties') focusProperties();
    else if (req.kind === 'open-overkill') setOverkillOpen(true);
    else if (req.kind === 'open-contour-repair') setContourRepairOpen(true);
    else if (req.kind === 'open-block-define') setBlockDialogTab('define');
    else if (req.kind === 'open-block-insert') setBlockDialogTab('insert');
    else if (req.kind === 'open-purge') setPurgeUnitsTab('purge');
    else if (req.kind === 'open-units') setPurgeUnitsTab('units');
    else if (req.kind === 'open-plot') setPlotOpen(true);
    else if (req.kind === 'open-qselect') setQselectOpen(true);
    else if (req.kind === 'open-aci-color') setAciColorOpen(true);
    else if (req.kind === 'export-forgiving') void files.exportForgiving();
  }, [interaction.uiActionRequest, session, size, files]);

  function freshDrawing() {
    createCadDrawing(); clearTabUi();
  }
  function clearTabUi() { setInput(''); setError(''); setPreview(null); setApplyPreview(null); setClosingId(null); setOverkillOpen(false); setContourRepairOpen(false); setBlockDialogTab(null); setPurgeUnitsTab(null); setPlotOpen(false); setQselectOpen(false); setAciColorOpen(false); session.setOverkillHighlights([]); session.setContourRepairOverlay([], []); commandInput.current?.focus(); }
  function switchDrawing(id: string) { if (blocked || files.locked()) return; switchCadDrawing(id); clearTabUi(); }
  function closeDrawing(id: string) { if (blocked || files.locked()) return; if (closeCadDrawing(id)) clearTabUi(); else setClosingId(id); }
  async function exportAndClose() {
    if (isWebGuestRestricted()) {
      setClosingId(null);
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return;
    }
    if (!closingId || files.locked()) return;
    const id = closingId; switchCadDrawing(id);
    const receipt = await files.exportCopy();
    if (receipt && alive.current) {
      if (closeCadDrawingAfterExport(id)) { getCadWorkspace().notice = `Đã xuất và đóng: ${receipt.path}`; clearTabUi(); }
      else setError('Bản vẽ đã đổi sau khi Export; giữ tab để kiểm tra và xuất lại.');
    }
  }
  async function saveAndClose() {
    if (isWebGuestRestricted()) {
      setClosingId(null);
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return;
    }
    if (!closingId || files.locked()) return;
    const id = closingId; switchCadDrawing(id);
    const saved = await files.save();
    if (saved && alive.current && getCadWorkspace().id === id && !cadTabIsDirty(id)) {
      if (closeCadDrawing(id)) { getCadWorkspace().notice = `Đã lưu và đóng: ${saved.path}`; clearTabUi(); }
      else setError('Bản vẽ đã đổi sau khi Save; giữ tab để kiểm tra và lưu lại.');
    }
  }
  function assertCutQuoteLayerPersistence(map: Map<string, CADEntity>, quoteEntities: CADEntity[]) {
    const doc = getLayerDocument(map);
    const autoNonCutNames = new Set(['dim', 'note', 'hatch', 'etch', 'construct']);
    const cutLayerIds = new Set(quoteEntities.map(e => e.layer));
    const hasUnsupportedCutStyle = quoteEntities.some(e => {
      const s = e as CADEntity & { lineType?: string; lineWeight?: string };
      return s.lineType !== undefined || s.lineWeight !== undefined || ['ByLayer', 'ByBlock'].includes(e.color);
    });
    const hasNonAutoDirtyLayer =
      doc.revision !== 0 &&
      [...doc.layers.values()].some(layer => {
        if (layer.id === '0') return layer.lineType !== 'Continuous' || layer.lineWeight !== '0.25' || !layer.on || layer.frozen || layer.locked;
        if (cutLayerIds.has(layer.id)) return true;
        return !autoNonCutNames.has(layer.name.trim().toLowerCase());
      });
    if (hasUnsupportedCutStyle || hasNonAutoDirtyLayer) {
      throw new Error('Lưu layer/style chưa hỗ trợ trong DXF profile hiện tại. Undo thay đổi layer/style trước khi Export/Apply.');
    }
  }
  function reviewParts() {
    if (blocked || workspace.source) return;
    setError('');
    if (interaction.tool !== 'select' || interaction.hotGrip) { setError('Kết thúc lệnh hiện tại bằng Enter hoặc Esc trước khi kiểm tra part.'); return; }
    try {
      const quoteEntities = cutReadyEntitiesForQuote(entities);
      assertCutQuoteLayerPersistence(entities, quoteEntities);
      const quoteFp = documentFingerprint(quoteEntities);
      const previous = workspace.request;
      const request = previous && previous.fingerprint === quoteFp && previous.origin.draftId === workspace.origin.draftId ? previous : createAddRequest(quoteEntities, workspace.origin);
      workspace.request = request; setPreview(request);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }
  async function addToQuote() {
    if (!preview || adding.current) return;
    adding.current = true; setBusy(true); setError('');
    const token = getCadContextToken(), map = useEditorStore.getState().entities;
    try {
      const ids = await addDrawingToQuote(preview, undefined, () => {
        if (!alive.current || getCadWorkspace() !== workspace || getCadContextToken() !== token || useEditorStore.getState().entities !== map) throw Error('Session đã đổi; không thêm kết quả cũ vào báo giá.');
        return cutReadyEntitiesForQuote(useEditorStore.getState().entities);
      });
      workspace.addedFingerprint = preview.fingerprint;
      navigate(preview.origin.route, { state: { cadAddedIds: ids, cadDraftId: preview.origin.draftId } });
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { adding.current = false; setBusy(false); }
  }
  function backToQuote() {
    const target = workspace.editTarget;
    navigate(workspace.origin.route, { state: target ? { cadSelectedId: target.fileId, cadDraftId: target.draftId } : undefined });
  }
  async function reviewChanges() {
    if (blocked || !workspace.source || !workspace.editTarget) return;
    setError('');
    if (interaction.tool !== 'select' || interaction.hotGrip) { setError('Kết thúc lệnh hiện tại trước khi kiểm tra thay đổi.'); return; }
    try {
      const old = workspace.applyRequest;
      if (workspace.source.forgiving) {
        setBusy(true);
        const token = getCadContextToken();
        const request =
          old && old.mode === 'forgiving' && old.fingerprint === fingerprint && old.target.signature === workspace.editTarget.signature
            ? old
            : await createForgivingApplyRequest(workspace.editTarget, workspace.source, entities, layerDoc, auxDoc);
        if (!alive.current || token !== getCadContextToken()) return;
        workspace.applyRequest = request;
        setApplyPreview(request);
      } else {
        assertLayerPersistence(entities);
        const request = old && old.fingerprint === fingerprint && old.target.signature === workspace.editTarget.signature ? old : createApplyRequest(workspace.editTarget, workspace.source, [...entities.values()]);
        workspace.applyRequest = request; setApplyPreview(request);
      }
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (alive.current) setBusy(false); }
  }
  async function applyToQuote() {
    if (!applyPreview || adding.current) return;
    const request = applyPreview;
    adding.current = true; setBusy(true); setError('');
    const token = getCadContextToken(), map = useEditorStore.getState().entities;
    try {
      const ids = await applyDrawingToQuote(request, undefined, () => [...useEditorStore.getState().entities.values()], () => {
        if (!alive.current || getCadWorkspace() !== workspace || getCadContextToken() !== token || useEditorStore.getState().entities !== map || workspace.editTarget?.handoffId !== request.target.handoffId || workspace.source !== request.source) throw new Error('Session đã đổi; không Apply kết quả cũ.');
      });
      const focusId = ids.includes(request.target.fileId) ? request.target.fileId : ids[0];
      workspace.source = request.verifiedSource!; workspace.baseline = request.fingerprint; workspace.lastExport = null;
      workspace.editTarget = captureQuoteEdit(focusId, request.target.route); workspace.applyRequest = null;
      navigate(request.target.route, { state: { cadUpdatedIds: [focusId, ...ids.filter(id => id !== focusId)], cadSelectedId: focusId, cadDraftId: request.target.draftId } });
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { adding.current = false; if (alive.current) setBusy(false); }
  }
  function newDrawing() { if (blocked || files.locked()) return; freshDrawing(); }
  function openLayers() { session.cancel(); session.layers.open(); setInput(''); }
  function choose(tool: CadTool) { session.start(tool); setInput(''); commandInput.current?.focus(); }

  function executeCommandString(rawInput: string) {
    if (blocked || files.locked()) return;
    const trimmed = rawInput.trim();
    const upper = trimmed.toUpperCase();
    const snap = session.getSnapshot();
    if (!trimmed) {
      if (snap.tool === 'select' && !snap.hotGrip && !snap.layers.manager && !snap.advanced.open && snap.lastRepeatableCommand) {
        session.repeatLastCommand();
      } else {
        session.submitInput('');
      }
      session.clearInputPreview();
      setInput('');
      return;
    }
    if (upper === 'ALL' || upper === 'SELECT ALL') {
      session.cancel();
      useEditorStore.getState().setSelection(session.viewEntities().filter(e => e.visible).map(e => e.id));
    } else if (upper === 'LA' || upper === 'LAYER') {
      openLayers();
    } else if (upper === 'OVERKILL') {
      openOverkill();
    } else if (upper === 'REPAIR' || upper === 'HEAL' || upper === 'CHECKCONTOUR') {
      openContourRepair();
    } else if (upper === 'NEW') {
      newDrawing();
    } else if (upper === 'OPEN') {
      void files.requestOpen();
    } else if (upper === 'SAVE' || upper === 'QSAVE') {
      void files.save();
    } else if (upper === 'SAVEAS') {
      void files.saveAs();
    } else if (upper === 'EXPORTCOPY') {
      void files.exportCopy();
    } else if (upper === 'EXPORTFORGIVING' || upper === 'EXPORTDXF') {
      void files.exportForgiving();
    } else if (upper === 'APPLY' && snap.tool !== 'arrayRect' && snap.tool !== 'arrayPolar' && snap.tool !== 'align' && snap.tool !== 'trimFence' && snap.tool !== 'extendFence') {
      reviewChanges();
    } else if (upper === 'FIT' || upper === 'ZOOM EXTENTS') {
      fit();
    } else {
      const bypassAlias =
        (snap.tool === 'polyline' && ['A', 'ARC', 'L', 'LINE', 'C', 'CLOSE', 'FINISH', 'U'].includes(upper)) ||
        (snap.tool === 'polygon' && ['I', 'INSCRIBED', 'C', 'CIRCUMSCRIBED', 'E', 'EDGE'].includes(upper)) ||
        (snap.tool === 'ellipse' && ['C', 'CENTER', 'A', 'ARC', 'AXIS', 'AXISEND'].includes(upper)) ||
        (snap.tool === 'spline' && ['FIT', 'CV', 'C', 'CLOSE', 'U', 'FINISH'].includes(upper)) ||
        (snap.tool === 'xline' && /^(?:H|HOR|V|VER|A|ANG|O|OFFSET|2P|TWOPOINT)(?:\s+\S+)?$/i.test(trimmed)) ||
        (snap.tool === 'circle' && /^(?:D|DIAMETER|TTR)(?:\s+\S+)?$/i.test(trimmed)) ||
        (snap.tool === 'arcCse' && ['CW', 'CCW'].includes(upper)) ||
        (snap.tool === 'align' && ['Y', 'YES', 'N', 'NO', 'APPLY'].includes(upper)) ||
        ((snap.tool === 'trim' || snap.tool === 'extend') && ['F', 'FENCE'].includes(upper)) ||
        ((snap.tool === 'trimFence' || snap.tool === 'extendFence') && ['APPLY', 'FINISH'].includes(upper)) ||
        (snap.pack5.awaitingMirrtext && (trimmed === '0' || trimmed === '1'));
      const alias = bypassAlias ? null : resolveCanonicalAlias(trimmed);
      if (alias === 'osnap-settings') {
        setSnapSettings(true);
      } else if (alias === 'zoom-extents') {
        fit();
      } else if (alias === 'properties') {
        focusProperties();
      } else if (alias === 'matchprop') {
        session.cancel();
        session.advanced.open('match');
      } else if (alias === 'layiso') {
        session.advanced.isolate();
      } else if (alias === 'layuniso') {
        session.advanced.restore();
      } else {
        session.submitInput(rawInput);
      }
    }
    session.clearInputPreview();
    setInput('');
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (isWebAuthModalOpen()) return;
      if (session.transform.modal()) { if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')) { event.preventDefault(); session.transform.backFromErase(); } return; }
      if (session.layers.modal()) { if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')) { event.preventDefault(); session.layers.cancelPending(); } return; }
      if (snapSettings) { if (event.key === 'Escape') { event.preventDefault(); setSnapSettings(false); } return; }
      if (overkillOpen) { if (event.key === 'Escape') { event.preventDefault(); closeOverkill(); } return; }
      if (blockDialogTab) { if (event.key === 'Escape') { event.preventDefault(); setBlockDialogTab(null); } return; }
      if (purgeUnitsTab) { if (event.key === 'Escape') { event.preventDefault(); setPurgeUnitsTab(null); } return; }
      if (plotOpen) { if (event.key === 'Escape') { event.preventDefault(); setPlotOpen(false); } return; }
      if (qselectOpen) { if (event.key === 'Escape') { event.preventDefault(); setQselectOpen(false); } return; }
      if (aciColorOpen) { if (event.key === 'Escape') { event.preventDefault(); setAciColorOpen(false); } return; }
      if (files.locked()) { if (event.key === 'Escape' && files.operation === 'open') { event.preventDefault(); files.dismiss(); } return; }
      if (busy || preview || applyPreview) { if (event.key === 'Escape' && !busy) { setPreview(null); setApplyPreview(null); setError(''); } return; }
      if (closingId) { if (event.key === 'Escape') { event.preventDefault(); setClosingId(null); } return; }
      if (event.key === 'F2') { event.preventDefault(); commandInput.current?.focus(); return; }
      if (!event.ctrlKey && !event.altKey && !event.metaKey && ['F3', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'].includes(event.key)) {
        event.preventDefault(); if (event.repeat) return;
        if (event.key === 'F3') useEditorStore.getState().toggleSnap();
        else if (event.key === 'F7') useEditorStore.getState().toggleGrid();
        else if (event.key === 'F8') session.toggleDirection('ortho');
        else if (event.key === 'F10') session.toggleDirection('polar');
        else if (event.key === 'F11') session.toggleOtrack();
        else if (event.key === 'F12') session.toggleDynHud();
        else session.setGridSnap(!session.getSnapshot().precision.gridSnap);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '1') { event.preventDefault(); setInspector(v => !v); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') { event.preventDefault(); openPlot(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); void files.requestOpen(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void (event.shiftKey ? files.saveAs() : files.save()); return; }
      const targetEl = event.target instanceof HTMLElement ? event.target : null;
      const inCommandInput = targetEl === commandInput.current;
      const typing = targetEl !== null && (['INPUT', 'TEXTAREA', 'SELECT'].includes(targetEl.tagName) || targetEl.isContentEditable);

      if (event.key === 'Escape') { event.preventDefault(); session.escape(); setInput(''); return; }
      if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        if (event.key.toLowerCase() === 'y' || event.shiftKey) session.redo();
        else { session.undo(); setInput(''); }
        return;
      }

      // Cross-tab CAD Clipboard shortcuts (Ctrl+C, Ctrl+Shift+C, Ctrl+V, Ctrl+Shift+V)
      if ((event.ctrlKey || event.metaKey) && ['c', 'v'].includes(event.key.toLowerCase())) {
        const isEditingTextField =
          typing &&
          (!inCommandInput ||
            (commandInput.current &&
              (commandInput.current.value.trim().length > 0 ||
                (commandInput.current.selectionStart ?? 0) !== (commandInput.current.selectionEnd ?? 0))));
        if (!isEditingTextField) {
          event.preventDefault();
          const k = event.key.toLowerCase();
          if (k === 'c') {
            if (event.shiftKey) choose('copybase');
            else session.runCopyClip();
          } else {
            choose(event.shiftKey ? 'pasteblock' : 'pasteclip');
          }
          return;
        }
      }

      // Spacebar dual-mode ergonomics (F-DIRECT-DISTANCE-REPEAT)
      if ((event.key === ' ' || event.code === 'Space') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        const allowSpace = inCommandInput || (!typing && !(targetEl instanceof HTMLButtonElement));
        if (allowSpace) {
          const snap = session.getSnapshot();
          const currentInput = inCommandInput ? (commandInput.current?.value ?? input) : input;
          const trimmedInput = currentInput.trim();
          // Preserve spaces inside multi-word drafts while submitting single tokens immediately.
          if (inCommandInput && trimmedInput.length > 0 && trimmedInput.includes(' ')) {
            return;
          }
          if (!trimmedInput && snap.tool === 'spline' && snap.points.length >= 3 && !blocked && !files.locked()) {
            event.preventDefault();
            session.finishSpline();
            setInput('');
            return;
          }
          const action = classifySpacebarAction({
            idleInSelect: snap.tool === 'select' && !snap.hotGrip && !snap.layers.manager && !snap.advanced.open,
            modalOpen: blocked || files.locked() || session.layers.modal() || session.transform.modal(),
            inputText: currentInput,
            activeTool: snap.tool,
            pointCount: session.spacebarPointCount(),
            hotGripActive: !!snap.hotGrip,
            lastRepeatableCommand: snap.lastRepeatableCommand,
          });
          if (action === 'submit-token') {
            event.preventDefault();
            executeCommandString(currentInput);
            return;
          }
          if (action === 'finish-path') {
            event.preventDefault();
            session.finishActivePath();
            setInput('');
            return;
          }
          if (action === 'cancel-tool') {
            event.preventDefault();
            session.cancel();
            setInput('');
            return;
          }
          if (action === 'repeat-last') {
            event.preventDefault();
            if (session.repeatLastCommand()) {
              setInput('');
              commandInput.current?.focus();
            }
            return;
          }
        }
      }

      if (typing) return;
      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 'a') { event.preventDefault(); useEditorStore.getState().setSelection(session.viewEntities().filter(e => e.visible).map(e => e.id)); }
        return;
      }
      const tools: Record<string, CadTool> = { a: 'arc3p', l: 'line', c: 'circle', m: 'move', v: 'select' };
      const lower = event.key.toLowerCase();
      if (tools[lower]) choose(tools[lower]);
      else if (lower === 'delete') { event.preventDefault(); session.deleteSelection(); }
      else if (lower === 'g') useEditorStore.getState().toggleGrid();
      else if (lower === 's') useEditorStore.getState().toggleSnap();
      else if (lower === 'f') fit();
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [session, closingId, size, busy, preview, applyPreview, snapSettings, overkillOpen, contourRepairOpen, blockDialogTab, purgeUnitsTab, plotOpen, qselectOpen, aciColorOpen, photoModalOpen, files, input, blocked]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    executeCommandString(input);
  }

  return (
    <main className="mini-cad" aria-label="Mini CAD workspace">
      <header className="cad-header acad-top-chrome" inert={blocked}>
        <div className="cad-brand acad-brand-compact">
          <b className="cad-logo acad-app-badge">S</b>
          <h1 className="acad-brand-title">SmartCut · CAD Workspace</h1>
        </div>
        <div className="acad-qat" role="group" aria-label="Quick Access Toolbar">
          <button type="button" className="acad-qat-btn" onClick={newDrawing} title="New Drawing (NEW)">
            <CadIcon name="new" size={15} />
            <span className="sr-only">New</span>
          </button>
          <button type="button" className="acad-qat-btn" aria-label="Open DXF" disabled={blocked} onClick={() => void files.requestOpen()} title="Open ASCII DXF (Ctrl+O)">
            <CadIcon name="open" size={15} />
          </button>
          <SmartHintTooltip
            hintId="cad.saveDxf"
            fallbackTitle={guestRestricted ? 'Đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm) để lưu DXF (Ctrl+S)' : 'Save DXF (Ctrl+S)'}
            wrapDisabled
            tone="dark"
            placement="bottom"
          >
            <button type="button" className={`acad-qat-btn ${guestRestricted ? 'is-guest-locked' : ''}`} aria-label="Save DXF" disabled={blocked || (!guestRestricted && !dirty)} onClick={() => void files.save()}>
              <CadIcon name="save" size={15} />
            </button>
          </SmartHintTooltip>
          <SmartHintTooltip
            hintId="cad.saveDxfAs"
            fallbackTitle={guestRestricted ? 'Đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm) để lưu DXF As (Ctrl+Shift+S)' : 'Save DXF As (Ctrl+Shift+S)'}
            wrapDisabled
            tone="dark"
            placement="bottom"
          >
            <button type="button" className={`acad-qat-btn ${guestRestricted ? 'is-guest-locked' : ''}`} aria-label="Save DXF As" disabled={blocked} onClick={() => void files.saveAs()}>
              <CadIcon name="saveAs" size={15} />
            </button>
          </SmartHintTooltip>
          <span className="acad-qat-sep" aria-hidden="true" />
          <SmartHintTooltip
            hintId="cad.exportDxfCopy"
            fallbackTitle={guestRestricted ? 'Đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm) để xuất DXF copy' : 'Export DXF copy'}
            wrapDisabled
            tone="dark"
            placement="bottom"
          >
            <button type="button" className={`acad-qat-btn ${guestRestricted ? 'is-guest-locked' : ''}`} aria-label="Export DXF copy" disabled={blocked} onClick={() => void files.exportCopy()}>
              <CadIcon name="export" size={15} />
            </button>
          </SmartHintTooltip>
          <SmartHintTooltip
            hintId="cad.exportForgivingDxf"
            fallbackTitle={guestRestricted ? 'Đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm) để xuất Forgiving DXF+' : 'Export Forgiving DXF+ (R12..2018+ passthrough)'}
            wrapDisabled
            tone="dark"
            placement="bottom"
          >
            <button type="button" className={`acad-qat-btn acad-qat-dxfplus ${guestRestricted ? 'is-guest-locked' : ''}`} aria-label="Export Forgiving DXF" disabled={blocked} onClick={() => void files.exportForgiving()}>
              <CadIcon name="dxfPlus" size={15} />
              <span>DXF+</span>
            </button>
          </SmartHintTooltip>
          <span className="acad-qat-sep" aria-hidden="true" />
          <button type="button" className="acad-qat-btn" aria-label="Undo" disabled={!undoStack.length && interaction.tool === 'select' && !interaction.selectionBox && !interaction.hotGrip && !interaction.inputText && interaction.angleLockDeg === null && !interaction.otrackPoints.length && !session.layers.pending() && !session.advanced.pending()} onClick={() => { session.undo(); setInput(''); }} title="Undo (Ctrl+Z)">
            <CadIcon name="undo" size={15} />
          </button>
          <button type="button" className="acad-qat-btn" aria-label="Redo" disabled={!redoStack.length || interaction.tool !== 'select' || !!interaction.selectionBox || !!interaction.hotGrip || session.layers.pending() || session.advanced.pending()} onClick={session.redo} title="Redo (Ctrl+Y)">
            <CadIcon name="redo" size={15} />
          </button>
        </div>
        <span className="acad-context-pill" title={workspace.editTarget ? `Đang sửa ${workspace.editTarget.files.find(f => f.id === workspace.editTarget!.fileId)?.name}` : `Part mới · mm · draft ${workspace.origin.draftId.slice(0, 8)}`}>
          {workspace.editTarget
            ? `Sửa ${workspace.editTarget.files.find(f => f.id === workspace.editTarget!.fileId)?.name} (${workspace.editTarget.files.length} part)`
            : workspace.source
              ? `DXF độc lập · ${workspace.source.document.inventory.version}`
              : `Part mới · mm · ${workspace.origin.route === '/library' ? 'Library' : 'Upload'}`}
        </span>
        <div className="cad-quote-actions acad-quote-strip">
          {guestRestricted && (
            <button
              type="button"
              className="acad-btn-guest-unlock"
              data-testid="minicad-guest-auth-btn"
              onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' })}
            >
              {guestMode === 'pending_zalo'
                ? `⏳ Chờ duyệt Zalo • ${pendingZaloCode || 'SC-XXXX'}`
                : '🔒 Guest (Khóa xuất DXF) · Mở Full miễn phí qua Zalo'}
            </button>
          )}
          <button type="button" className="acad-btn-subtle" disabled={busy} onClick={() => setFeedbackOpen(true)}>💬 Góp ý</button>
          <SmartHintTooltip hintId="cad.backToQuote" wrapDisabled tone="dark" placement="bottom">
            <button type="button" className="acad-btn-subtle" disabled={busy} onClick={backToQuote}>Quay về báo giá</button>
          </SmartHintTooltip>
          {workspace.editTarget
            ? (
              <SmartHintTooltip hintId="cad.reviewParts" wrapDisabled tone="dark" placement="bottom">
                <button type="button" className="acad-btn-primary" disabled={blocked || !entities.size || !dirty} onClick={reviewChanges}>Kiểm tra thay đổi</button>
              </SmartHintTooltip>
            )
            : (
              <SmartHintTooltip hintId="cad.reviewParts" wrapDisabled tone="dark" placement="bottom">
                <button type="button" className="acad-btn-primary" disabled={blocked || !!workspace.source || !cutEntities.length || cutFingerprint === workspace.addedFingerprint} onClick={reviewParts}>Kiểm tra part</button>
              </SmartHintTooltip>
            )}
        </div>
      </header>
      <CadRibbon
        blocked={blocked}
        guestRestricted={guestRestricted}
        activeTool={interaction.tool}
        selectedCount={selected.size}
        layerDoc={layerDoc}
        overkillOpen={overkillOpen}
        contourRepairOpen={contourRepairOpen}
        blockDialogTab={blockDialogTab}
        purgeUnitsTab={purgeUnitsTab}
        plotOpen={plotOpen}
        qselectOpen={qselectOpen}
        aciColorOpen={aciColorOpen}
        inspectorOpen={inspector}
        profileLabel={`${workspace.source ? `DXF ${workspace.source.document.inventory.version}` : 'Scratch'} · ${auxDoc.units.unit}`}
        onChooseTool={choose}
        onRunJoin={() => { session.runJoin('selected'); setInput(''); commandInput.current?.focus(); }}
        onRunExplode={() => { session.runExplode(); setInput(''); commandInput.current?.focus(); }}
        onStartInquiry={() => { session.startInquiry('quick'); setInput(''); commandInput.current?.focus(); }}
        onOpenOverkill={openOverkill}
        onOpenContourRepair={openContourRepair}
        onRunCopyClip={() => session.runCopyClip()}
        onRunSelectSimilar={session.runSelectSimilar}
        onOpenQSelect={() => { session.cancel(); setQselectOpen(true); setInput(''); }}
        onDeleteSelection={session.deleteSelection}
        onChangeCurrentLayer={layerId => session.layers.current(layerId)}
        onOpenLayers={openLayers}
        onOpenAciColor={() => { session.cancel(); setAciColorOpen(true); setInput(''); }}
        onOpenMatchProp={() => { session.cancel(); session.advanced.open('match'); }}
        onLayerIsolate={session.advanced.isolate}
        onLayerUnisolate={session.advanced.restore}
        onOpenLayerView={() => { session.cancel(); session.advanced.open('view'); }}
        onOpenBlockDialog={openBlockDialog}
        onOpenPurgeUnits={openPurgeUnits}
        onOpenPlot={openPlot}
        onToggleInspector={() => setInspector(v => !v)}
        onExportCopy={() => void files.exportCopy()}
        onExportForgiving={() => void files.exportForgiving()}
        onOpenPhotoImport={() => {
          if (blocked || files.locked()) return;
          session.cancel();
          setPhotoModalOpen(true);
          setInput('');
        }}
      />
      <CadTabs blocked={blocked} onNew={newDrawing} onSwitch={switchDrawing} onClose={closeDrawing} />
      {workspace.notice && <p className="cad-bridge-notice">{workspace.notice}</p>}
      {files.busy && <p role="status" className="cad-bridge-notice">Đang đọc/ghi và kiểm tra DXF… {files.operation === 'open' && <button aria-label="Cancel DXF Open" onClick={files.dismiss}>Cancel Open</button>}</p>}
      {files.error && !closingId && <p role="alert" className="cad-bridge-error">{files.error}</p>}
      {workspace.lastExport && <div className="cad-export-result"><span>Đã xuất và kiểm tra: <span className="cad-file-path">{workspace.lastExport.path}</span></span><button disabled={blocked} onClick={() => void files.requestOpen(workspace.lastExport!.path)}>Mở lại bản copy</button></div>}
      {showIntakeBanner && auxDoc.dxfMeta && (
        <div role="region" aria-label="Forgiving DXF Intake Inventory" className="cad-intake-banner">
          <span>
            <strong>Forgiving DXF ({auxDoc.dxfMeta.version ?? 'DXF'})</strong> · {entities.size} entities · {layerDoc.layers.size} layers · {auxDoc.blocks.size} blocks
            {auxDoc.dxfMeta.preservedRawEntities && auxDoc.dxfMeta.preservedRawEntities.length > 0
              ? ` · Passthrough: ${auxDoc.dxfMeta.preservedRawEntities.length} (${Object.entries(auxDoc.dxfMeta.unsupportedCounts).map(([k, v]) => `${k}×${v}`).join(', ')})`
              : ''}
            {auxDoc.dxfMeta.warnings.length > 0 ? ` · ${auxDoc.dxfMeta.warnings[0]}` : ''}
          </span>
          <button type="button" aria-label="Dismiss intake banner" onClick={() => setDismissedIntakeKey(intakeKey)}>
            Đóng ×
          </button>
        </div>
      )}
      {error && !preview && !applyPreview && <p role="alert" className="cad-bridge-error">{error}</p>}
      <div className={`cad-body ${inspector ? '' : 'cad-inspector-hidden'}`} inert={blocked}>
        <aside className="cad-rail" aria-label="Viewport tools">
          <button type="button" aria-label="Select tool" aria-pressed={interaction.tool === 'select'} onClick={() => choose('select')} title="Select (Esc / V)"><CadIcon name="select" size={17} /></button>
          <button type="button" aria-label="Zoom to fit" onClick={fit} title="Zoom Extents (Z / F)"><CadIcon name="zoomFit" size={17} /></button>
          <button type="button" aria-label="Toggle Properties" aria-expanded={inspector} onClick={() => setInspector(v => !v)} title="Properties Palette (Ctrl+1)"><CadIcon name="properties" size={17} /></button>
          <button type="button" aria-label="Advanced Properties" aria-expanded={interaction.advanced.open} onClick={() => session.advanced.open()} title="Match Properties / Isolate / Geometry"><CadIcon name="advanced" size={17} /></button>
        </aside>
        <div className="cad-center">
          <div className="cad-canvas-row">
            {interaction.advanced.open && <AdvancedPropertiesPanel state={interaction.advanced} session={session} entities={entities} selected={selected} />}
            {interaction.transform && <TransformPanel state={interaction.transform} session={session} entities={entities} selected={selected} onPick={() => { setInput(''); commandInput.current?.focus(); }} />}
            {isCurveTool(interaction.tool) && <CurvePanel session={session} tool={interaction.tool} input={input} onChange={text => { setInput(text); session.previewInput(text); }} onClear={() => setInput('')} />}
            <MiniCadCanvas
              session={session}
              onCursor={setCursor}
              onSize={setSize}
              onPointAccepted={() => setInput('')}
              inputText={input}
              blocked={blocked}
              onGripFocus={() => { setInput(''); commandInput.current?.focus(); }}
              canvasTheme={canvasTheme}
            />
            {interaction.inquiry && (
              <div className="cad-inquiry-anchor">
                <InquiryOverlayPanel
                  mode={interaction.inquiry.mode}
                  onModeChange={session.setInquiryMode}
                  onClose={session.closeInquiry}
                  quickResult={interaction.inquiry.quickResult}
                  distanceResult={interaction.inquiry.distanceResult}
                  areaResult={interaction.inquiry.areaResult}
                  radiusResult={interaction.inquiry.radiusResult}
                  listReport={interaction.inquiry.listReport}
                  idResult={interaction.inquiry.idResult}
                  errorMessage={interaction.inquiry.errorMessage}
                />
              </div>
            )}
          </div>
          {interaction.modify && <ModifyPanel state={interaction.modify} session={session} entities={entities} />}
          {interaction.modify && (interaction.modify.tool === 'trim' || interaction.modify.tool === 'extend') && (
            <div className="cad-fence-switch-bar" aria-label="Trim/Extend Fence Mode">
              <span>Cắt / kéo hàng loạt nhiều đường cùng lúc:</span>
              <button type="button" aria-label="Switch to Fence mode" onClick={session.switchToFenceFromModify}>
                Chế độ Fence (F)
              </button>
            </div>
          )}
          {!interaction.modify && (interaction.tool === 'trimFence' || interaction.tool === 'extendFence') && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Fence Trim/Extend">
              <div className="cad-modify-heading">
                <strong>{interaction.tool === 'extendFence' ? 'EXTEND FENCE (EXF)' : 'TRIM FENCE (TRF)'}</strong>
                <span>Đã chọn {interaction.points.length} điểm Fence (cần ≥ 2 điểm)</span>
              </div>
              {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
              <div className="cad-modify-actions">
                <button type="button" aria-pressed={interaction.tool === 'trimFence'} onClick={() => choose('trimFence')}>Trim Fence</button>
                <button type="button" aria-pressed={interaction.tool === 'extendFence'} onClick={() => choose('extendFence')}>Extend Fence</button>
                <button type="button" aria-label="Apply Fence" disabled={interaction.points.length < 2} onClick={session.applyFence}>Apply Fence</button>
                <button type="button" onClick={session.cancel}>Hủy Fence</button>
              </div>
            </section>
          )}
          {!interaction.modify && interaction.tool === 'circleTtr' && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Circle TTR">
              <div className="cad-modify-heading">
                <strong>CIRCLE · Tan-Tan-Radius (TTR)</strong>
                <span>
                  Curve 1: {interaction.pack5.ttr.entity1Id ? interaction.pack5.ttr.entity1Id.slice(0, 8) : 'Chưa chọn'} · Curve 2: {interaction.pack5.ttr.entity2Id ? interaction.pack5.ttr.entity2Id.slice(0, 8) : 'Chưa chọn'}
                </span>
              </div>
              <div className="cad-modify-inputs">
                <label>
                  Bán kính R (mm)
                  <input aria-label="TTR radius (mm)" value={interaction.pack5.ttr.radiusText} onChange={e => session.setPack5TtrRadius(e.target.value)} autoComplete="off" />
                </label>
              </div>
              {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
              <div className="cad-modify-actions">
                <button type="button" aria-label="Create Circle TTR" onClick={session.commitCircleTtrFromPanel}>Tạo Circle TTR</button>
                <button type="button" onClick={session.cancel}>Hủy</button>
              </div>
            </section>
          )}
          {!interaction.modify && interaction.tool === 'arcCse' && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Arc CSE">
              <div className="cad-modify-heading">
                <strong>ARC · Center-Start-End (CSE)</strong>
                <span>Bước {interaction.points.length + 1}/3 · {interaction.points.length === 0 ? 'Center' : interaction.points.length === 1 ? 'Start' : 'End ray'}</span>
              </div>
              <div className="cad-modify-inputs">
                <label className="cad-pack2-checkbox">
                  <input type="checkbox" aria-label="ARC CSE clockwise" checked={interaction.pack5.arcCse.clockwise} onChange={e => session.setArcCseClockwise(e.target.checked)} />
                  CW (Cùng chiều kim đồng hồ)
                </label>
              </div>
              {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
              <div className="cad-modify-actions">
                <button type="button" onClick={session.cancel}>Hủy</button>
              </div>
            </section>
          )}
          {!interaction.modify && interaction.tool === 'arcSer' && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Arc SER">
              <div className="cad-modify-heading">
                <strong>ARC · Start-End-Radius (SER)</strong>
                <span>Bước {Math.min(interaction.points.length + 1, 3)}/3 · {interaction.points.length === 0 ? 'Start P1' : interaction.points.length === 1 ? 'End P2' : 'Nhập bán kính R (+ minor / - major)'}</span>
              </div>
              <div className="cad-modify-inputs">
                <label>
                  Bán kính có dấu R (mm)
                  <input aria-label="ARC SER radius (mm)" value={interaction.pack5.arcSer.radiusText} onChange={e => session.setArcSerRadius(e.target.value)} autoComplete="off" />
                </label>
              </div>
              {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
              <div className="cad-modify-actions">
                <button type="button" aria-label="Create Arc SER" onClick={session.commitArcSerFromPanel}>Tạo Arc SER</button>
                <button type="button" onClick={session.cancel}>Hủy</button>
              </div>
            </section>
          )}
          {!interaction.modify && interaction.tool === 'align' && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Align 2-Point">
              <div className="cad-modify-heading">
                <strong>ALIGN (AL) · 2 cặp điểm S1→D1, S2→D2</strong>
                <span>{selected.size} đối tượng đã chọn · mọi loại đối tượng</span>
              </div>
              <div className="cad-modify-inputs">
                <label>S1<input aria-label="Align S1" placeholder="x,y" value={interaction.pack5.align.s1Text} onChange={e => session.editAlign({ s1Text: e.target.value })} autoComplete="off" /></label>
                <label>D1<input aria-label="Align D1" placeholder="x,y" value={interaction.pack5.align.d1Text} onChange={e => session.editAlign({ d1Text: e.target.value })} autoComplete="off" /></label>
                <label>S2<input aria-label="Align S2" placeholder="x,y" value={interaction.pack5.align.s2Text} onChange={e => session.editAlign({ s2Text: e.target.value })} autoComplete="off" /></label>
                <label>D2<input aria-label="Align D2" placeholder="x,y" value={interaction.pack5.align.d2Text} onChange={e => session.editAlign({ d2Text: e.target.value })} autoComplete="off" /></label>
                <label className="cad-pack2-checkbox"><input type="checkbox" aria-label="Align scale to fit" checked={interaction.pack5.align.scaleToFit} onChange={e => session.editAlign({ scaleToFit: e.target.checked })} />Scale to fit</label>
                <label className="cad-pack2-checkbox"><input type="checkbox" aria-label="Align copy" checked={interaction.pack5.align.copy} onChange={e => session.editAlign({ copy: e.target.checked })} />Copy</label>
              </div>
              {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
              <div className="cad-modify-actions">
                <button type="button" aria-label="Apply Align" onClick={() => session.applyAlign()}>Áp dụng Align</button>
                <button type="button" onClick={session.cancel}>Hủy Align</button>
              </div>
            </section>
          )}
          {!interaction.modify && interaction.tool === 'boundary' && (
            <section className="cad-modify-panel cad-pack5-panel" aria-label="Boundary Contour">
              <div className="cad-modify-heading">
                <strong>BOUNDARY (BO / BPOLY) · [CUT]</strong>
                <span>Nhấp điểm bên trong vùng kín hoặc nhập x,y để tạo POLYLINE khép kín (giữ nguyên nét dựng)</span>
              </div>
              <div className="cad-modify-inputs">
                <label className="cad-pack2-checkbox">
                  <input type="checkbox" aria-label="Boundary island detection" checked={interaction.pack5.boundary.detectIslands} onChange={e => session.editBoundary({ detectIslands: e.target.checked })} />
                  Island detection (tách cả lỗ bên trong)
                </label>
              </div>
              {interaction.pack5.errorMessage && (
                <p role="alert" className="cad-bridge-error">
                  {interaction.pack5.errorMessage}
                  {interaction.pack5.boundary.gapPoints.length > 0 ? ` (${interaction.pack5.boundary.gapPoints.length} điểm hở được đánh dấu đỏ)` : ''}
                </p>
              )}
              <div className="cad-modify-actions">
                <button type="button" onClick={session.cancel}>Hủy Boundary</button>
              </div>
            </section>
          )}
          {!interaction.modify && (interaction.tool === 'select' || interaction.tool === 'pedit') && activeEntity?.type === 'POLYLINE' && !effectiveEntity(activeEntity, layerDoc).locked && !activeEntity.locked && (() => {
            const grips = extractPolylineGrips(activeEntity);
            const vertexGrips = grips.filter(g => g.kind === 'vertex');
            const safeIdx = Math.min(interaction.pack5.plineGrip.index, Math.max(0, activeEntity.vertices.length - 1));
            return (
              <section className="cad-modify-panel cad-pack5-panel" aria-label="Polyline Vertex & Arc Grips">
                <div className="cad-modify-heading">
                  <strong>POLYLINE GRIPS</strong>
                  <span>{activeEntity.vertices.length} đỉnh · {activeEntity.closed ? 'Closed' : 'Open'} · 1 Undo/thao tác</span>
                </div>
                <div className="cad-modify-inputs">
                  <label>
                    Đỉnh / Đoạn
                    <select aria-label="Polyline vertex/segment index" value={String(safeIdx)} onChange={e => session.editPlineGrip({ index: Number(e.target.value) })}>
                      {vertexGrips.map(g => (
                        <option key={g.index} value={String(g.index)}>
                          #{g.index} ({fmt(g.point.x)}, {fmt(g.point.y)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tọa độ / Đỉnh cung (x,y hoặc bulge)
                    <input aria-label="Polyline grip target (mm)" placeholder="x,y hoặc bulge" value={interaction.pack5.plineGrip.targetText} onChange={e => session.editPlineGrip({ targetText: e.target.value })} autoComplete="off" />
                  </label>
                </div>
                {interaction.pack5.errorMessage && <p role="alert" className="cad-bridge-error">{interaction.pack5.errorMessage}</p>}
                <div className="cad-modify-actions">
                  <button type="button" aria-label="Pick polyline grip point" aria-pressed={interaction.pack5.plineGrip.pickingPoint} onClick={() => session.editPlineGrip({ pickingPoint: !interaction.pack5.plineGrip.pickingPoint })}>Nhặt điểm</button>
                  <button type="button" aria-label="Add Vertex" onClick={() => session.runPlineGripAction('add-vertex', undefined, safeIdx)}>+ Add Vertex</button>
                  <button type="button" aria-label="Remove Vertex" onClick={() => session.runPlineGripAction('remove-vertex', undefined, safeIdx)}>− Remove Vertex</button>
                  <button type="button" aria-label="Convert segment to arc (bulge)" onClick={() => session.runPlineGripAction('convert-to-arc', undefined, safeIdx)}>Convert Seg → Arc</button>
                  <button type="button" aria-label="Convert segment to straight (Line)" onClick={() => session.runPlineGripAction('convert-to-line', undefined, safeIdx)}>Convert Seg → Line</button>
                </div>
              </section>
            );
          })()}
          {!interaction.modify && <Pack2ToolPanel session={session} entities={entities} />}
          {!interaction.modify && PATTERN_DRAW_TOOLS.has(interaction.tool) && (
            <PatternDrawPanel
              tool={interaction.tool}
              errorMessage={interaction.pack3.errorMessage}
              onCancel={session.cancel}
              arrayRect={interaction.pack3.arrayRect}
              onArrayRectChange={session.editArrayRect}
              onArrayRectPreview={session.previewArrayRect}
              onArrayRectApply={session.applyArrayRect}
              arrayPolar={interaction.pack3.arrayPolar}
              onArrayPolarChange={session.editArrayPolar}
              onArrayPolarPickCenter={session.toggleArrayPolarPickCenter}
              onArrayPolarPreview={session.previewArrayPolar}
              onArrayPolarApply={session.applyArrayPolar}
              polygon={interaction.pack3.polygon}
              onPolygonChange={session.editPolygon}
              onPolygonCreate={session.createPolygonFromPanel}
              slot={interaction.pack3.slot}
              onSlotChange={session.editSlot}
              onSlotCreate={session.createSlotFromPanel}
              ellipse={interaction.pack3.ellipse}
              onEllipseChange={session.editEllipse}
              spline={interaction.pack3.spline}
              onSplineChange={session.editSpline}
              onSplineFinish={() => session.finishSpline()}
              onSplineUndoPoint={session.undoSplinePoint}
              xlineRay={interaction.pack3.xlineRay}
              onXLineRayChange={session.editXLineRay}
              polylineSubMode={{
                segmentMode: interaction.pack3.plineMode,
                vertexCount: interaction.points.length,
              }}
              onPolylineModeChange={session.setPlineSegmentMode}
              onPolylineUndoVertex={session.undoPlineVertex}
              onPolylineClose={() => session.finishPath(true)}
            />
          )}
          {!interaction.modify && ANNOTATION_TOOLS.has(interaction.tool) && (
            <AnnotationPanel
              tool={interaction.tool}
              errorMessage={interaction.pack4.errorMessage}
              onCancel={session.cancel}
              textState={interaction.pack4.text}
              onTextChange={session.editTextAnnotation}
              onTextApply={() => session.commitTextAnnotation()}
              dimensionState={{ ...interaction.pack4.dimension, precision: auxDoc.units.precision }}
              onDimensionChange={session.editDimension}
              mleaderState={interaction.pack4.mleader}
              onMLeaderChange={session.editMLeader}
              onMLeaderApply={session.applyMLeaderFromPanel}
              hatchState={interaction.pack4.hatch}
              onHatchChange={session.editHatch}
              onHatchApply={session.applyHatchFromSelection}
            />
          )}
          <div className="cad-command-area acad-command-bar">
            <div className="acad-command-toprow">
              <p role="status" className="cad-prompt">{interaction.message}</p>
              <span className="cad-document-note">{drawingName} · Đơn vị: {auxDoc.units.unit} · {entities.size} obj · {selected.size} sel</span>
            </div>
            {inputCandidate && <div className="cad-point-preview" aria-label="Point preview"><span>{inputCandidate.radius !== undefined ? `Bán kính xem trước: ${fmt(inputCandidate.radius)} mm` : `Điểm xem trước: ${fmt(inputCandidate.point.x)}, ${fmt(inputCandidate.point.y)} mm`} · Enter để nhận</span><button type="button" onClick={() => { session.acceptInput(); setInput(''); commandInput.current?.focus(); }}>Nhận điểm</button><button type="button" onClick={() => { session.clearInputPreview(true); setInput(''); commandInput.current?.focus(); }}>Hủy điểm</button></div>}
            <form className="acad-command-form" onSubmit={submit}>
              <span className="acad-cmd-glyph" aria-hidden="true">›_</span>
              <input ref={commandInput} aria-label="CAD command" value={input} onChange={event => { setInput(event.target.value); session.previewInput(event.target.value); }} placeholder="Type a command (L, PL, C, REC, F, TR, O, AR, H, DIM, PLOT) hoặc tọa độ…" autoComplete="off" spellCheck={false} />
              <button type="submit" className="acad-cmd-submit" title="Thực thi lệnh (Enter / Space)">↵</button>
              <button type="button" className={`acad-cmd-help-btn ${cmdHelpOpen ? 'is-active' : ''}`} aria-label="Command aliases reference" aria-expanded={cmdHelpOpen} onClick={() => setCmdHelpOpen(v => !v)} title="Danh sách lệnh tắt AutoCAD">?</button>
            </form>
            {cmdHelpOpen && (
              <div className="acad-cmd-cheatsheet" role="note">
                LINE(L) · PLINE(PL) · RECTANG(REC) · CIRCLE(C/Ø/TTR) · ARC(A/CSE/SER) · POL · EL · SPL · SLOT · XL · RAY · M · CO · RO · MI · SC · AL · TR/EX(FENCE) · O · F · CHA · S · J · X · BR · LEN · AR · BO · MEA · OVERKILL · DT/MT · DIM/DCO/DBA · CM/CL · MLD · H · B/I · PU/UN · PLOT · SS/QS · COL · Ctrl+C/Shift+C/V/Shift+V
              </div>
            )}
          </div>
        </div>
        {inspector && <aside ref={inspectorRef} tabIndex={-1} className="cad-inspector acad-properties-palette" aria-label="Properties and Layers">
          <div className="acad-palette-header">
            <h2>PROPERTIES <span>{selected.size} đối tượng</span></h2>
          </div>
          <div className="cad-cnc-inventory" aria-label="CNC cut inventory">
            <span className="cad-cnc-badge-cut">[CUT: {cncInventory.cutReadyCount} · NON-CUT: {cncInventory.nonCutCount}]</span>
            {cncInventory.etchCount > 0 && <span className="cad-cnc-badge-etch">ETCH: {cncInventory.etchCount}</span>}
          </div>
          <div className="cad-selection-kind">{activeEntity?.type ?? (selected.size ? `Multiple (${selected.size})` : 'No selection')}</div>
          <GeneralProperties entities={entities} selected={selected} session={session} state={interaction.layers} />
          <section className="acad-prop-section"><h3>GEOMETRY <span>{auxDoc.units.unit.toUpperCase()}</span></h3>{activeAnyEntity?.type === 'LINE' ? <dl className="acad-geom-dl"><dt>Start</dt><dd>{fmt(activeAnyEntity.start.x)}, {fmt(activeAnyEntity.start.y)}</dd><dt>End</dt><dd>{fmt(activeAnyEntity.end.x)}, {fmt(activeAnyEntity.end.y)}</dd></dl> : activeAnyEntity?.type === 'CIRCLE' ? <dl className="acad-geom-dl"><dt>Center</dt><dd>{fmt(activeAnyEntity.center.x)}, {fmt(activeAnyEntity.center.y)}</dd><dt>Radius</dt><dd>{fmt(activeAnyEntity.radius)}</dd><dt>Diameter</dt><dd>Ø{fmt(activeAnyEntity.radius * 2)}</dd></dl> : activeAnyEntity?.type === 'ARC' ? <dl className="acad-geom-dl"><dt>Center</dt><dd>{fmt(activeAnyEntity.center.x)}, {fmt(activeAnyEntity.center.y)}</dd><dt>Radius</dt><dd>{fmt(activeAnyEntity.radius)}</dd><dt>Native CCW</dt><dd>{fmt(activeAnyEntity.startAngle * 180 / Math.PI)}° → {fmt(activeAnyEntity.endAngle * 180 / Math.PI)}°</dd><dt>Sweep</dt><dd>{fmt(arcSweep(activeAnyEntity) * 180 / Math.PI)}°</dd></dl> : activeAnyEntity?.type === 'POLYLINE' ? <dl className="acad-geom-dl"><dt>Vertices</dt><dd>{activeAnyEntity.vertices.length}</dd><dt>Closed</dt><dd>{activeAnyEntity.closed ? 'Yes' : 'No'}</dd><dt>First</dt><dd>{fmt(activeAnyEntity.vertices[0].x)}, {fmt(activeAnyEntity.vertices[0].y)}</dd></dl> : activeAnyEntity?.type === 'ELLIPSE' ? (() => { const r = ellipseRadii(activeAnyEntity); return <dl className="acad-geom-dl"><dt>Center</dt><dd>{fmt(activeAnyEntity.center.x)}, {fmt(activeAnyEntity.center.y)}</dd><dt>Major / Minor</dt><dd>{fmt(r.a)} / {fmt(r.b)}</dd><dt>Ratio</dt><dd>{fmt(activeAnyEntity.ratio)}</dd><dt>Span</dt><dd>{isFullEllipse(activeAnyEntity) ? 'Full 360°' : `${fmt(activeAnyEntity.startParam * 180 / Math.PI)}° → ${fmt(activeAnyEntity.endParam * 180 / Math.PI)}°`}</dd></dl>; })() : activeAnyEntity?.type === 'SPLINE' ? <dl className="acad-geom-dl"><dt>Degree</dt><dd>{activeAnyEntity.degree}</dd><dt>Method</dt><dd>{activeAnyEntity.fitPoints?.length ? `Fit (${activeAnyEntity.fitPoints.length})` : `CV (${activeAnyEntity.controlPoints.length})`}</dd><dt>Closed</dt><dd>{activeAnyEntity.closed ? 'Yes' : 'No'}</dd></dl> : activeAnyEntity?.type === 'XLINE' || activeAnyEntity?.type === 'RAY' ? <dl className="acad-geom-dl"><dt>Origin</dt><dd>{fmt(activeAnyEntity.origin.x)}, {fmt(activeAnyEntity.origin.y)}</dd><dt>Angle</dt><dd>{fmt(Math.atan2(activeAnyEntity.direction.y, activeAnyEntity.direction.x) * 180 / Math.PI)}°</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : activeAnyEntity?.type === 'TEXT' || activeAnyEntity?.type === 'MTEXT' ? <dl className="acad-geom-dl"><dt>Position</dt><dd>{fmt(activeAnyEntity.position.x)}, {fmt(activeAnyEntity.position.y)}</dd><dt>Text</dt><dd>{activeAnyEntity.text}</dd><dt>Height</dt><dd>{fmt(activeAnyEntity.height)}</dd>{activeAnyEntity.type === 'MTEXT' && <><dt>Width</dt><dd>{fmt(activeAnyEntity.width)}</dd></>}<dt>CNC</dt><dd>{activeAnyEntity.cncIntent === 'etch' ? '[ETCH-MARK]' : '[NON-CUT]'}</dd></dl> : activeAnyEntity?.type === 'DIMENSION' ? <dl className="acad-geom-dl"><dt>Kind</dt><dd>{activeAnyEntity.kind.toUpperCase()}</dd><dt>Value</dt><dd>{computeDimensionGeometry(activeAnyEntity, auxDoc.units.precision).labelText}</dd><dt>Style</dt><dd>{activeAnyEntity.style ?? 'ISO-25'}</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : activeAnyEntity?.type === 'MLEADER' ? <dl className="acad-geom-dl"><dt>Note</dt><dd>{activeAnyEntity.text}</dd><dt>Arrow</dt><dd>{activeAnyEntity.vertices[0] ? `${fmt(activeAnyEntity.vertices[0].x)}, ${fmt(activeAnyEntity.vertices[0].y)}` : '-'}</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : activeAnyEntity?.type === 'HATCH' ? <dl className="acad-geom-dl"><dt>Pattern</dt><dd>{activeAnyEntity.pattern}</dd><dt>Scale</dt><dd>{fmt(activeAnyEntity.scale)}</dd><dt>Islands</dt><dd>{Math.max(0, activeAnyEntity.loops.length - 1)}</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : activeAnyEntity?.type === 'INSERT' ? <dl className="acad-geom-dl"><dt>Block</dt><dd>{activeAnyEntity.blockName}</dd><dt>Position</dt><dd>{fmt(activeAnyEntity.position.x)}, {fmt(activeAnyEntity.position.y)}</dd><dt>Scale</dt><dd>{fmt(activeAnyEntity.scaleX)} × {fmt(activeAnyEntity.scaleY)}</dd><dt>Rotation</dt><dd>{fmt(activeAnyEntity.rotation * 180 / Math.PI)}°</dd></dl> : activeAnyEntity?.type === 'CENTERMARK' ? <dl className="acad-geom-dl"><dt>Center</dt><dd>{fmt(activeAnyEntity.center.x)}, {fmt(activeAnyEntity.center.y)}</dd><dt>Radius</dt><dd>{fmt(activeAnyEntity.radius)}</dd><dt>Extension</dt><dd>{fmt(activeAnyEntity.extension ?? 2.5)}</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : activeAnyEntity?.type === 'CENTERLINE' ? <dl className="acad-geom-dl"><dt>Start</dt><dd>{fmt(activeAnyEntity.start.x)}, {fmt(activeAnyEntity.start.y)}</dd><dt>End</dt><dd>{fmt(activeAnyEntity.end.x)}, {fmt(activeAnyEntity.end.y)}</dd><dt>CNC</dt><dd>[NON-CUT]</dd></dl> : <p>Chọn một đối tượng để xem geometry.</p>}</section>
          <section className="acad-prop-section">
            <h3>LAYERS <span>{layerDoc.layers.size} LAYERS</span></h3>
            <div className="acad-mini-layer-list">
              {[...layerDoc.layers.values()].map(layer => (
                <div key={layer.id} className={`acad-mini-layer-row ${layerDoc.current === layer.id ? 'is-current' : ''}`}>
                  <span className="acad-swatch-dot" style={{ backgroundColor: layer.color }} />
                  <span className="acad-mini-layer-name">{layer.name}{layerDoc.current === layer.id ? ' ✓' : ''}</span>
                  <span className="acad-mini-layer-flags">
                    <CadIcon name={layer.on ? 'layerOn' : 'layerOff'} size={12} />
                    <CadIcon name={layer.frozen ? 'layerFreeze' : 'layerThaw'} size={12} />
                    <CadIcon name={layer.locked ? 'layerLock' : 'layerUnlock'} size={12} />
                  </span>
                </div>
              ))}
            </div>
            <p className="acad-drawing-stats">Blocks: {auxDoc.blocks.size} · Units: {auxDoc.units.unit} ({auxDoc.units.precision} dec) · MIRRTEXT={auxDoc.units.mirrtext}</p>
          </section>
          <details className="cad-availability acad-prop-details">
            <summary>Thông tin bản vẽ &amp; profile DXF</summary>
            <p>Hỗ trợ đầy đủ 35 hợp đồng AutoCAD 2D phổ thông + Forgiving DXF (R12..2018+) + tách biên cắt CNC [CUT] / [ETCH-MARK] / [NON-CUT]. Native DWG chưa tích hợp.</p>
          </details>
        </aside>}
      </div>
      <footer className="cad-status acad-status-bar" inert={blocked}>
        <span className="acad-status-coords">X: {fmt(shownCursor.x)}  Y: {fmt(shownCursor.y)}  Z: 0</span>
        <span className="cad-status-tool acad-status-tool">{toolNames[interaction.tool]} · {cadZoomPercent(camera.zoom)}%</span>
        <span className="cad-status-actions acad-status-tray">
          <span className="acad-status-model">MODEL</span>
          <button type="button" className="acad-sb-btn" aria-label="Grid" title="Display drawing grid (F7)" aria-pressed={settings.showGrid} onClick={() => useEditorStore.getState().toggleGrid()}>
            <CadIcon name="grid" size={14} />
          </button>
          <button type="button" className="acad-sb-btn" aria-label="Grid Snap" title={`Snap mode ${settings.gridSize} mm (F9)`} aria-pressed={interaction.precision.gridSnap} onClick={() => session.setGridSnap(!interaction.precision.gridSnap)}>
            <CadIcon name="gridSnap" size={14} />
          </button>
          <span className="acad-sb-sep" aria-hidden="true" />
          <button type="button" className="acad-sb-btn" aria-label="Ortho" title="Restrict cursor orthogonally (F8)" aria-pressed={interaction.precision.direction === 'ortho'} onClick={() => session.toggleDirection('ortho')}>
            <CadIcon name="ortho" size={14} />
          </button>
          <span className="acad-sb-polar-group">
            <button type="button" className="acad-sb-btn acad-sb-polar-btn" aria-label={`Polar ${interaction.polarAngle}°`} title={`Polar Tracking ${interaction.polarAngle}° (F10)`} aria-pressed={interaction.precision.direction === 'polar'} onClick={() => session.toggleDirection('polar')}>
              <CadIcon name="polar" size={14} />
            </button>
            <select
              className="cad-polar-select acad-sb-select-mini"
              aria-label="Polar increment angle"
              value={interaction.polarAngle}
              onChange={event => session.setPolarAngle(Number(event.target.value) as PolarIncrementDeg)}
            >
              {POLAR_INCREMENTS.map(deg => <option key={deg} value={deg}>{deg}°</option>)}
            </select>
          </span>
          <span className="acad-sb-sep" aria-hidden="true" />
          <button type="button" className="acad-sb-btn" aria-label="OTRACK" title="Object Snap Tracking (F11)" aria-pressed={interaction.otrackEnabled} onClick={session.toggleOtrack}>
            <CadIcon name="otrack" size={14} />
          </button>
          <button type="button" className="acad-sb-btn" aria-label="OSNAP" title="2D Object Snap (F3)" aria-pressed={settings.snapEnabled} onClick={() => useEditorStore.getState().toggleSnap()}>
            <CadIcon name="osnap" size={14} />
          </button>
          <button type="button" className="acad-sb-btn" aria-label="Object snap settings" title="Drafting Settings / OSNAP (OS)" onClick={() => setSnapSettings(true)}>
            <CadIcon name="settings" size={13} />
          </button>
          <button type="button" className="acad-sb-btn acad-sb-dyn" aria-label="DYN" title="Dynamic Input HUD (F12)" aria-pressed={interaction.dynHudEnabled} onClick={session.toggleDynHud}>
            <CadIcon name="dyn" size={14} />
            <span>DYN</span>
          </button>
          <select className="acad-sb-override" aria-label="Snap override for next point" disabled={!session.pointPromptActive()} value={interaction.snapOverride ?? ''} onChange={event => session.setSnapOverride((event.target.value || null) as PointSnapMode | null)}>
            <option value="">Snap…</option>
            {pointSnapModes.map(mode => <option key={mode} value={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}
          </select>
          <span className="acad-sb-sep" aria-hidden="true" />
          <button
            type="button"
            className="acad-sb-btn acad-sb-theme"
            aria-label="Toggle canvas background theme"
            aria-pressed={canvasTheme === 'dark'}
            data-testid="minicad-canvas-theme-toggle"
            title={
              canvasTheme === 'light'
                ? 'Đang dùng Nền Sáng (nhấp để chuyển sang Nền Tối)'
                : 'Đang dùng Nền Tối (nhấp để chuyển sang Nền Sáng)'
            }
            onClick={toggleCanvasTheme}
          >
            {canvasTheme === 'light' ? '☀ Nền Sáng' : '🌙 Nền Tối'}
          </button>
          <span className="acad-sb-unit">{auxDoc.units.unit}</span>
        </span>
      </footer>
      {snapSettings && (
        <SnapSettingsDialog
          modes={interaction.snapModes}
          onApply={session.setSnapModes}
          onClose={() => setSnapSettings(false)}
          snapEnabled={settings.snapEnabled}
          otrackEnabled={interaction.otrackEnabled}
          polarEnabled={interaction.precision.direction === 'polar'}
          polarAngle={interaction.polarAngle}
          dynHudEnabled={interaction.dynHudEnabled}
          snapOverride={interaction.snapOverride}
          onApplyExtended={(ext: ExtendedSnapSettings) => session.applyExtendedSnapSettings(ext)}
        />
      )}
      {overkillOpen && (
        <OverkillDialog
          entities={[...entities.values()]}
          isEditable={entity => {
            if (!session.isVisible(entity)) return false;
            const eff = effectiveEntity(entity, layerDoc);
            return eff.visible && !eff.locked;
          }}
          onPreview={audit => session.setOverkillHighlights(audit.redundantEntityIds)}
          onApply={audit => {
            session.applyOverkill(audit);
            setOverkillOpen(false);
          }}
          onClose={closeOverkill}
        />
      )}
      {contourRepairOpen && (
        <ContourRepairDialog
          entities={entities}
          cncIntents={auxDoc.cncIntents}
          blocks={auxDoc.blocks}
          isEditable={entity => {
            if (!session.isVisible(entity)) return false;
            const eff = effectiveEntity(entity, layerDoc);
            return eff.visible && !eff.locked;
          }}
          onPreview={audit => session.setContourRepairOverlay(audit.issues, audit.highlightEntityIds)}
          onLocateIssue={issue => {
            useEditorStore.getState().setSelection(issue.entityIds);
            useEditorStore.getState().zoomToPoint(issue.location, Math.max(camera.zoom, 4));
            setContourRepairOpen(false);
          }}
          onApply={audit => {
            session.applyContourRepair(audit);
          }}
          onOpenOverkill={() => {
            closeContourRepair();
            setOverkillOpen(true);
          }}
          onClose={closeContourRepair}
        />
      )}
      {blockDialogTab && (
        <BlockDialog
          initialTab={blockDialogTab}
          blocks={auxDoc.blocks}
          selectedEntities={[...selected]
            .map(id => entities.get(id))
            .filter((e): e is CADEntity => !!e)
            .map(e => {
              const anyE = asAnyCadEntity(e);
              const eff = effectiveEntity(e, layerDoc);
              return { ...anyE, visible: session.isVisible(e) && eff.visible, locked: e.locked || eff.locked };
            })}
          defaultLayer={layerDoc.current}
          defaultColor={
            layerDoc.defaults.color === 'ByLayer'
              ? (layerDoc.layers.get(layerDoc.current)?.color ?? '#a4e7c2')
              : layerDoc.defaults.color
          }
          defaultLineType={layerDoc.defaults.lineType !== 'ByLayer' ? layerDoc.defaults.lineType : undefined}
          defaultLineWeight={layerDoc.defaults.lineWeight !== 'ByLayer' ? layerDoc.defaults.lineWeight : undefined}
          onDefineBlock={res => {
            session.commitDefineBlock(res);
            setBlockDialogTab(null);
          }}
          onInsertBlock={ins => {
            session.commitInsertBlock(ins);
            setBlockDialogTab(null);
          }}
          onClose={() => setBlockDialogTab(null)}
        />
      )}
      {purgeUnitsTab && (
        <PurgeUnitsModal
          initialTab={purgeUnitsTab}
          entities={entities}
          layerDoc={layerDoc}
          auxDoc={auxDoc}
          onPurge={result => session.commitPurge(result)}
          onUpdateUnits={units => session.commitUnitsConfig(units)}
          onConvertInchToMm={() => session.commitConvertInchToMm()}
          onClose={() => setPurgeUnitsTab(null)}
        />
      )}
      {plotOpen && (
        <PlotModal
          entities={[...entities.values()].map(asAnyCadEntity)}
          layerDoc={layerDoc}
          auxDoc={auxDoc}
          drawingTitle={drawingName}
          onClose={() => setPlotOpen(false)}
        />
      )}
      {qselectOpen && (
        <QuickSelectModal
          entities={entities}
          layerDoc={layerDoc}
          currentSelectionIds={selected}
          onApplySelection={selectedIds => {
            useEditorStore.getState().setSelection(selectedIds);
            session.transform.sync();
            session.advanced.sync();
            session.syncPatternSelection();
          }}
          onClose={() => setQselectOpen(false)}
        />
      )}
      {aciColorOpen && (
        <AciColorLinetypeModal
          initialColor={activeEntity?.color ?? layerDoc.defaults.color}
          initialLineType={
            (activeEntity as (CADEntity & { lineType?: string }) | undefined)?.lineType ??
            layerDoc.defaults.lineType
          }
          onApply={sel => session.applyAciStyle({ color: sel.color, lineType: sel.lineType })}
          onClose={() => setAciColorOpen(false)}
        />
      )}
      <div inert={busy || authModalOpen || preview !== null || applyPreview !== null || closingId !== null || snapSettings || overkillOpen || contourRepairOpen || blockDialogTab !== null || purgeUnitsTab !== null || plotOpen || qselectOpen || aciColorOpen || photoModalOpen || files.blocked || !!interaction.transform?.confirming}><LayerManager entities={entities} session={session} state={interaction.layers} /></div>
      <PhotoToCadModal
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        origin="minicad"
        onOpenedInMiniCad={() => {
          setPhotoModalOpen(false);
          requestAnimationFrame(() => fit());
        }}
        onAddedToQuote={(ids, meta) => {
          workspace.notice = `Đã thêm ${ids.length} chi tiết từ ảnh chụp vào Báo giá — bấm "Quay về báo giá" để xem và tính giá.`;
          if (!meta?.hasRemainingPending) {
            setPhotoModalOpen(false);
          }
        }}
      />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} routeOverride="/cad" />
      <TrialLimitReachedDialog onOpenAccountDialog={() => navigate('/', { state: { openSaasAccount: true } })} />
      {interaction.transform?.confirming && <TransformEraseDialog session={session} />}
      <CadFileDialogs files={files} />
      {applyPreview && <div className="cad-modal-backdrop"><section className="cad-dialog acad-dialog" role="dialog" aria-modal="true" aria-label="Apply vào báo giá">
        <header className="acad-dialog-titlebar"><CadIcon name="export" size={15} /><h2>Apply vào báo giá</h2></header>
        <p className="acad-dialog-lead">{applyPreview.target.files.find(f => f.id === applyPreview.target.fileId)?.name} · {applyPreview.parts.length} part · {applyPreview.entities.length} entities · mm{applyPreview.mode === 'forgiving' ? ' · Forgiving DXF' : ''}</p>
        {applyPreview.partCountChanged ? (
          <p className="acad-dialog-lead">Số part sau chỉnh sửa thay đổi: {applyPreview.target.files.length} → {applyPreview.parts.length} part. Các part khớp được giữ nguyên quantity/material/machine; part mới thừa kế cấu hình vật liệu. File nguồn được giữ nguyên.</p>
        ) : (
          <p className="acad-dialog-lead">Cập nhật {applyPreview.target.files.length} dòng part của file này. Giữ quantity, material, machine và operations. Geometry được cập nhật; cần tính lại cost và nesting. File nguồn được giữ nguyên.</p>
        )}
        <fieldset className="acad-groupbox"><legend>Parts Summary</legend><ul>{applyPreview.partCountChanged && applyPreview.forgivingDraftUpdates
          ? applyPreview.forgivingDraftUpdates.map((row, i) => {
              const part = applyPreview.parts[i];
              return <li key={row.id}>{row.name}: {fmt(part.polygon.boundingBox.width)} × {fmt(part.polygon.boundingBox.height)} mm · {fmt(part.area)} mm² · Qty {row.quantity}</li>;
            })
          : applyPreview.target.files.map((row, i) => {
              const part = applyPreview.parts[applyPreview.rowPartIndices[i]];
              return <li key={row.id}>{row.name}: {fmt(part.polygon.boundingBox.width)} × {fmt(part.polygon.boundingBox.height)} mm · {fmt(part.area)} mm² · Qty {row.quantity}</li>;
            })}</ul></fieldset>
        <p className="acad-dialog-lead">Ghi working copy mới và đọc kiểm tra trước khi cập nhật báo giá. Thao tác này chưa lưu báo giá vào database.</p>
        {error && <p role="alert" className="cad-bridge-error acad-dialog-error">{error}</p>}
        <footer className="acad-dialog-footer"><button type="button" className="acad-btn-subtle" autoFocus disabled={busy} onClick={() => { setApplyPreview(null); setError(''); }}>Tiếp tục chỉnh sửa</button><button type="button" className="acad-btn-primary" disabled={busy} onClick={applyToQuote}>{busy ? 'Đang ghi và kiểm tra…' : 'Apply vào báo giá'}</button></footer>
      </section></div>}
      {closingId && <CadCloseDialog id={closingId} busy={files.busy} error={files.error || error} onSave={() => void saveAndClose()} onExport={() => void exportAndClose()} onCancel={() => setClosingId(null)} onDiscard={() => { closeCadDrawing(closingId, true); clearTabUi(); }} />}
      {preview && <div className="cad-modal-backdrop"><section className="cad-dialog acad-dialog" role="dialog" aria-modal="true" aria-labelledby="cad-add-title">
        <header className="acad-dialog-titlebar"><CadIcon name="dxfPlus" size={15} /><h2 id="cad-add-title">Thêm {preview.parts.length} part vào báo giá</h2></header>
        <p className="acad-dialog-lead">DXF mới · mm · {preview.entities.length} entities. Mỗi part gồm biên kín và các lỗ; không tự sửa đường hở.</p>
        <fieldset className="acad-groupbox"><legend>Detected CNC Cut Parts</legend><ul>{preview.parts.map((part, i) => <li key={i}>Part {i + 1}: {fmt(part.polygon.boundingBox.width)} × {fmt(part.polygon.boundingBox.height)} mm · {fmt(part.area)} mm² · {part.pierceCount - 1} lỗ</li>)}</ul></fieldset>
        <p className="acad-dialog-lead">Ghi bản sao và đọc kiểm tra lại trước khi thêm. Quantity 1; chọn material/machine tại Part Library.</p>
        {error && <p role="alert" className="cad-bridge-error acad-dialog-error">{error}</p>}
        <footer className="acad-dialog-footer"><button type="button" className="acad-btn-subtle" disabled={busy} onClick={() => { setPreview(null); setError(''); }}>Tiếp tục vẽ</button><button type="button" className="acad-btn-primary" disabled={busy} onClick={addToQuote}>{busy ? 'Đang ghi và kiểm tra…' : 'Thêm vào báo giá'}</button></footer>
      </section></div>}
    </main>
  );
}

import { memo, useEffect, useRef, useState } from 'react';
import type { CadTool } from './session';
import type { LayerDocument } from './layerDocument';
import { CadIcon, type CadIconName } from './CadIcons';

function Caret({ small }: { small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{ fontSize: small ? '8px' : '9px', lineHeight: 1, opacity: 0.85 }}
    >
      ▾
    </span>
  );
}

export type RibbonTabId = 'home' | 'annotate' | 'output';
type FlyoutId =
  | null
  | 'circle'
  | 'arc'
  | 'rect'
  | 'ellipse'
  | 'hatch'
  | 'drawMore'
  | 'trim'
  | 'fillet'
  | 'array'
  | 'modifyMore'
  | 'text'
  | 'dim'
  | 'layersMore'
  | 'clipboard'
  | 'utilities';

export interface CadRibbonProps {
  blocked: boolean;
  guestRestricted?: boolean;
  activeTool: CadTool;
  selectedCount: number;
  layerDoc: LayerDocument;
  overkillOpen: boolean;
  contourRepairOpen?: boolean;
  blockDialogTab: 'define' | 'insert' | null;
  purgeUnitsTab: 'purge' | 'units' | null;
  plotOpen: boolean;
  qselectOpen: boolean;
  aciColorOpen: boolean;
  inspectorOpen: boolean;
  profileLabel: string;
  onChooseTool(tool: CadTool): void;
  onRunJoin(): void;
  onRunExplode(): void;
  onStartInquiry(): void;
  onOpenOverkill(): void;
  onOpenContourRepair?(): void;
  onRunCopyClip(): void;
  onRunSelectSimilar(): void;
  onOpenQSelect(): void;
  onDeleteSelection(): void;
  onChangeCurrentLayer(layerId: string): void;
  onOpenLayers(): void;
  onOpenAciColor(): void;
  onOpenMatchProp(): void;
  onLayerIsolate?(): void;
  onLayerUnisolate?(): void;
  onOpenLayerView?(): void;
  onOpenBlockDialog(tab: 'define' | 'insert'): void;
  onOpenPurgeUnits(tab: 'purge' | 'units'): void;
  onOpenPlot(): void;
  onToggleInspector(): void;
  onExportCopy(): void;
  onExportForgiving(): void;
  onOpenPhotoImport?(): void;
}

const CIRCLE_METHODS: Array<{ tool: CadTool; label: string; short: string; icon: CadIconName }> = [
  { tool: 'circle', label: 'Circle · Center/R', short: 'Center, Radius', icon: 'circle' },
  { tool: 'circleDia', label: 'Circle · Center/Ø', short: 'Center, Diameter (Ø)', icon: 'circleDia' },
  { tool: 'circle2p', label: 'Circle · 2P', short: '2-Point', icon: 'circle2p' },
  { tool: 'circle3p', label: 'Circle · 3P', short: '3-Point', icon: 'circle3p' },
  { tool: 'circleTtr', label: 'Circle · TTR', short: 'Tan, Tan, Radius', icon: 'circleTtr' },
];

const ARC_METHODS: Array<{ tool: CadTool; label: string; short: string; icon: CadIconName }> = [
  { tool: 'arc3p', label: 'Arc · 3P', short: '3-Point', icon: 'arc' },
  { tool: 'arcCse', label: 'Arc · CSE', short: 'Center, Start, End', icon: 'arcCse' },
  { tool: 'arcSer', label: 'Arc · SER', short: 'Start, End, Radius', icon: 'arcSer' },
];

export const CadRibbon = memo(function CadRibbon({
  blocked,
  guestRestricted = false,
  activeTool,
  selectedCount,
  layerDoc,
  overkillOpen,
  contourRepairOpen = false,
  blockDialogTab,
  purgeUnitsTab,
  plotOpen,
  qselectOpen,
  aciColorOpen,
  inspectorOpen,
  profileLabel,
  onChooseTool,
  onRunJoin,
  onRunExplode,
  onStartInquiry,
  onOpenOverkill,
  onOpenContourRepair,
  onRunCopyClip,
  onRunSelectSimilar,
  onOpenQSelect,
  onDeleteSelection,
  onChangeCurrentLayer,
  onOpenLayers,
  onOpenAciColor,
  onOpenMatchProp,
  onLayerIsolate,
  onLayerUnisolate,
  onOpenLayerView,
  onOpenBlockDialog,
  onOpenPurgeUnits,
  onOpenPlot,
  onToggleInspector,
  onExportCopy,
  onExportForgiving,
  onOpenPhotoImport,
}: CadRibbonProps) {
  const [ribbonTab, setRibbonTab] = useState<RibbonTabId>('home');
  const [openFlyout, setOpenFlyout] = useState<FlyoutId>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openFlyout) return;
    function onDocPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenFlyout(null);
      }
    }
    function onDocKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenFlyout(null);
    }
    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('keydown', onDocKey);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [openFlyout]);

  const toggleFlyout = (id: FlyoutId) => setOpenFlyout(prev => (prev === id ? null : id));
  const pickTool = (tool: CadTool) => {
    setOpenFlyout(null);
    onChooseTool(tool);
  };
  const runAndClose = (fn: () => void) => {
    setOpenFlyout(null);
    fn();
  };

  const currentLayer = layerDoc.layers.get(layerDoc.current);
  const currentLayerColor = currentLayer?.color ?? '#a4e7c2';
  const circleToolValue: CadTool = ['circle2p', 'circle3p', 'circleDia', 'circleTtr'].includes(activeTool)
    ? activeTool
    : 'circle';
  const arcToolValue: CadTool = ['arcCse', 'arcSer'].includes(activeTool) ? activeTool : 'arc3p';
  const isCircleActive = ['circle', 'circle2p', 'circle3p', 'circleDia', 'circleTtr'].includes(activeTool);
  const isArcActive = ['arc3p', 'arcCse', 'arcSer'].includes(activeTool);
  const isArrayActive = activeTool === 'arrayRect' || activeTool === 'arrayPolar';
  const isTrimExtendActive =
    activeTool === 'trim' ||
    activeTool === 'extend' ||
    activeTool === 'trimFence' ||
    activeTool === 'extendFence';
  const isFilletChamferActive = activeTool === 'fillet' || activeTool === 'chamfer';

  return (
    <div ref={rootRef} className="acad-ribbon-shell" inert={blocked}>
      {/* AutoCAD 2026 Ribbon Tab Strip */}
      <div className="acad-ribbon-tabbar">
        <div className="acad-ribbon-tabs" role="group" aria-label="Ribbon tabs">
          <button
            type="button"
            className={`acad-rtab ${ribbonTab === 'home' ? 'is-active' : ''}`}
            aria-pressed={ribbonTab === 'home'}
            onClick={() => {
              setRibbonTab('home');
              setOpenFlyout(null);
            }}
          >
            Home
          </button>
          <button
            type="button"
            className={`acad-rtab ${ribbonTab === 'annotate' ? 'is-active' : ''}`}
            aria-pressed={ribbonTab === 'annotate'}
            onClick={() => {
              setRibbonTab('annotate');
              setOpenFlyout(null);
            }}
          >
            Annotate
          </button>
          <button
            type="button"
            className={`acad-rtab ${ribbonTab === 'output' ? 'is-active' : ''}`}
            aria-pressed={ribbonTab === 'output'}
            onClick={() => {
              setRibbonTab('output');
              setOpenFlyout(null);
            }}
          >
            Blocks &amp; Output
          </button>
        </div>
        <div className="acad-ribbon-tabbar-right">
          <span className="acad-profile-pill">{profileLabel}</span>
          <button
            type="button"
            className={`acad-tabbar-chip ${inspectorOpen ? 'is-active' : ''}`}
            title="Ẩn/hiện bảng Properties (Ctrl+1)"
            onClick={onToggleInspector}
          >
            <CadIcon name="properties" size={13} />
            <span>Properties</span>
          </button>
        </div>
      </div>

      {/* Single-Row AutoCAD Ribbon Body */}
      <div className="cad-ribbon acad-ribbon-body" role="toolbar" aria-label="CAD tools">
        {ribbonTab === 'home' && (
          <>
            {/* PANEL 1: DRAW (AutoCAD 2026 Home -> Draw) */}
            <section className="acad-panel acad-panel-draw" aria-label="Draw panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'line'}
                  onClick={() => pickTool('line')}
                  title="Line (L)"
                >
                  <CadIcon name="line" size={24} />
                  <span>Line</span>
                </button>

                <button
                  type="button"
                  className="acad-btn-large"
                  aria-label="Draw Polyline"
                  aria-pressed={activeTool === 'polyline'}
                  onClick={() => pickTool('polyline')}
                  title="Polyline (PL)"
                >
                  <CadIcon name="polyline" size={24} />
                  <span>Polyline</span>
                </button>

                {/* Split Button: Circle + Flyout */}
                <div className="acad-split-large">
                  <button
                    type="button"
                    className="acad-split-main"
                    aria-label="Circle"
                    aria-pressed={isCircleActive}
                    onClick={() => pickTool('circle')}
                    title="Circle Center, Radius (C)"
                  >
                    <CadIcon
                      name={CIRCLE_METHODS.find(m => m.tool === circleToolValue)?.icon ?? 'circle'}
                      size={24}
                    />
                  </button>
                  <button
                    type="button"
                    className="acad-split-caret"
                    aria-label="Circle methods menu"
                    aria-expanded={openFlyout === 'circle'}
                    onClick={() => toggleFlyout('circle')}
                  >
                    <span>Circle</span>
                    <Caret />
                  </button>
                  <div className={`acad-flyout ${openFlyout === 'circle' ? 'is-open' : ''}`}>
                    {openFlyout === 'circle' && (
                      <>
                        <div className="acad-flyout-title">Circle</div>
                        {CIRCLE_METHODS.map(m => (
                          <button
                            key={m.tool}
                            type="button"
                            className={`acad-flyout-item ${activeTool === m.tool ? 'is-active' : ''}`}
                            onClick={() => pickTool(m.tool)}
                          >
                            <CadIcon name={m.icon} size={16} />
                            <span>{m.short}</span>
                          </button>
                        ))}
                      </>
                    )}
                    <label className="acad-flyout-select-sync">
                      <select
                        aria-label="Circle method"
                        value={circleToolValue}
                        onChange={e => pickTool(e.target.value as CadTool)}
                      >
                        {CIRCLE_METHODS.map(m => (
                          <option key={m.tool} value={m.tool}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* Split Button: Arc + Flyout */}
                <div className="acad-split-large">
                  <button
                    type="button"
                    className="acad-split-main"
                    aria-label="Arc"
                    aria-pressed={isArcActive}
                    onClick={() => pickTool('arc3p')}
                    title="Arc 3-Point (A)"
                  >
                    <CadIcon name="arc" size={24} />
                  </button>
                  <button
                    type="button"
                    className="acad-split-caret"
                    aria-label="Arc methods menu"
                    aria-expanded={openFlyout === 'arc'}
                    onClick={() => toggleFlyout('arc')}
                  >
                    <span>Arc</span>
                    <Caret />
                  </button>
                  <div className={`acad-flyout ${openFlyout === 'arc' ? 'is-open' : ''}`}>
                    {openFlyout === 'arc' && (
                      <>
                        <div className="acad-flyout-title">Arc</div>
                        {ARC_METHODS.map(m => (
                          <button
                            key={m.tool}
                            type="button"
                            className={`acad-flyout-item ${activeTool === m.tool ? 'is-active' : ''}`}
                            onClick={() => pickTool(m.tool)}
                          >
                            <CadIcon name={m.icon} size={16} />
                            <span>{m.short}</span>
                          </button>
                        ))}
                      </>
                    )}
                    <label className="acad-flyout-select-sync">
                      <select
                        aria-label="Arc method"
                        value={arcToolValue}
                        onChange={e => pickTool(e.target.value as CadTool)}
                      >
                        {ARC_METHODS.map(m => (
                          <option key={m.tool} value={m.tool}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* 3-row compact column right of Arc (exact AutoCAD Draw panel layout) */}
                <div className="acad-mini-col">
                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Rectangle"
                      aria-pressed={activeTool === 'rectangle'}
                      onClick={() => pickTool('rectangle')}
                      title="Rectangle (REC)"
                    >
                      <CadIcon name="rectangle" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Polygon and Slot menu"
                      aria-expanded={openFlyout === 'rect'}
                      onClick={() => toggleFlyout('rect')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'rect' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Polygon"
                        aria-pressed={activeTool === 'polygon'}
                        onClick={() => pickTool('polygon')}
                        title="Regular Polygon (POL)"
                      >
                        {openFlyout === 'rect' && <CadIcon name="polygon" size={16} />}
                        <span>Polygon (POL)</span>
                      </button>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Slot"
                        aria-pressed={activeTool === 'slot'}
                        onClick={() => pickTool('slot')}
                        title="Oblong Slot (SLOT)"
                      >
                        {openFlyout === 'rect' && <CadIcon name="slot" size={16} />}
                        <span>Oblong Slot (SLOT)</span>
                      </button>
                    </div>
                  </div>

                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Ellipse"
                      aria-pressed={activeTool === 'ellipse'}
                      onClick={() => pickTool('ellipse')}
                      title="Analytic DXF Ellipse (EL)"
                    >
                      <CadIcon name="ellipse" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Spline menu"
                      aria-expanded={openFlyout === 'ellipse'}
                      onClick={() => toggleFlyout('ellipse')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'ellipse' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Spline"
                        aria-pressed={activeTool === 'spline'}
                        onClick={() => pickTool('spline')}
                        title="Cubic Fit/CV Spline (SPL)"
                      >
                        {openFlyout === 'ellipse' && <CadIcon name="spline" size={16} />}
                        <span>Spline Fit / CV (SPL)</span>
                      </button>
                    </div>
                  </div>

                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Hatch"
                      aria-pressed={activeTool === 'hatch'}
                      onClick={() => pickTool('hatch')}
                      title="Region Hatch with Islands (H)"
                    >
                      <CadIcon name="hatch" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Boundary menu"
                      aria-expanded={openFlyout === 'hatch'}
                      onClick={() => toggleFlyout('hatch')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'hatch' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Boundary"
                        aria-pressed={activeTool === 'boundary'}
                        onClick={() => pickTool('boundary')}
                        title="Extract Closed Boundary Contour [CUT] (BO)"
                      >
                        {openFlyout === 'hatch' && <CadIcon name="boundary" size={16} />}
                        <span>Boundary [CUT] (BO)</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Draw Slide-out Expander */}
              <div className="acad-panel-footer-wrap">
                <button
                  type="button"
                  className="acad-panel-footer"
                  aria-expanded={openFlyout === 'drawMore'}
                  onClick={() => toggleFlyout('drawMore')}
                >
                  <span>Draw</span>
                  <Caret />
                </button>
                <div className={`acad-flyout acad-slideout ${openFlyout === 'drawMore' ? 'is-open' : ''}`}>
                  <div className="acad-flyout-title">Extended Draw &amp; Construction</div>
                  <div className="acad-slideout-grid">
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="XLine (XL)"
                      aria-pressed={activeTool === 'xline'}
                      onClick={() => pickTool('xline')}
                      title="Construction Line [NON-CUT] (XL)"
                    >
                      {openFlyout === 'drawMore' && <CadIcon name="xline" size={16} />}
                      <span>XLine (XL)</span>
                    </button>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Ray"
                      aria-pressed={activeTool === 'ray'}
                      onClick={() => pickTool('ray')}
                      title="Construction Ray [NON-CUT] (RAY)"
                    >
                      {openFlyout === 'drawMore' && <CadIcon name="ray" size={16} />}
                      <span>Ray</span>
                    </button>
                    {openFlyout === 'drawMore' && (
                      <>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('polygon')}
                        >
                          <CadIcon name="polygon" size={16} />
                          <span>Polygon (POL)</span>
                        </button>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('slot')}
                        >
                          <CadIcon name="slot" size={16} />
                          <span>Slot</span>
                        </button>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('spline')}
                        >
                          <CadIcon name="spline" size={16} />
                          <span>Spline (SPL)</span>
                        </button>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('boundary')}
                        >
                          <CadIcon name="boundary" size={16} />
                          <span>Boundary (BO)</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* PANEL 2: MODIFY (Exact AutoCAD 3x4 icon matrix + slideout) */}
            <section className="acad-panel acad-panel-modify" aria-label="Modify panel">
              <div className="acad-panel-content acad-modify-matrix">
                {/* Col 1: Move, Copy, Stretch */}
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Move"
                    aria-pressed={activeTool === 'move'}
                    onClick={() => pickTool('move')}
                    title="Move (M)"
                  >
                    <CadIcon name="move" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Copy"
                    aria-pressed={activeTool === 'copy'}
                    onClick={() => pickTool('copy')}
                    title="Copy (CO / CP)"
                  >
                    <CadIcon name="copy" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Stretch"
                    aria-pressed={activeTool === 'stretch'}
                    onClick={() => pickTool('stretch')}
                    title="Stretch (S)"
                  >
                    <CadIcon name="stretch" size={16} />
                  </button>
                </div>

                {/* Col 2: Rotate, Mirror, Scale */}
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Rotate"
                    aria-pressed={activeTool === 'rotate'}
                    onClick={() => pickTool('rotate')}
                    title="Rotate (RO)"
                  >
                    <CadIcon name="rotate" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Mirror"
                    aria-pressed={activeTool === 'mirror'}
                    onClick={() => pickTool('mirror')}
                    title="Mirror (MI)"
                  >
                    <CadIcon name="mirror" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Scale"
                    aria-pressed={activeTool === 'scale'}
                    onClick={() => pickTool('scale')}
                    title="Scale (SC)"
                  >
                    <CadIcon name="scale" size={16} />
                  </button>
                </div>

                {/* Col 3: Trim/Extend, Fillet/Chamfer, Array Rect/Polar */}
                <div className="acad-mini-col">
                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Trim"
                      aria-pressed={isTrimExtendActive}
                      onClick={() => pickTool('trim')}
                      title="Trim (TR) · Shift to Extend"
                    >
                      <CadIcon name="trim" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Trim Extend menu"
                      aria-expanded={openFlyout === 'trim'}
                      onClick={() => toggleFlyout('trim')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'trim' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Extend"
                        aria-pressed={activeTool === 'extend'}
                        onClick={() => pickTool('extend')}
                        title="Extend (EX)"
                      >
                        {openFlyout === 'trim' && <CadIcon name="extend" size={16} />}
                        <span>Extend (EX)</span>
                      </button>
                      {openFlyout === 'trim' && (
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('trimFence')}
                        >
                          <CadIcon name="trim" size={16} />
                          <span>Trim Fence (TRF)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Fillet"
                      aria-pressed={isFilletChamferActive}
                      onClick={() => pickTool('fillet')}
                      title="Fillet (F) · R=0 sharp corner"
                    >
                      <CadIcon name="fillet" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Fillet Chamfer menu"
                      aria-expanded={openFlyout === 'fillet'}
                      onClick={() => toggleFlyout('fillet')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'fillet' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Chamfer"
                        aria-pressed={activeTool === 'chamfer'}
                        onClick={() => pickTool('chamfer')}
                        title="Chamfer (CHA)"
                      >
                        {openFlyout === 'fillet' && <CadIcon name="chamfer" size={16} />}
                        <span>Chamfer (CHA)</span>
                      </button>
                    </div>
                  </div>

                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Rect Array"
                      aria-pressed={isArrayActive}
                      onClick={() => pickTool('arrayRect')}
                      title="Rectangular Array (AR)"
                    >
                      <CadIcon name="arrayRect" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Array menu"
                      aria-expanded={openFlyout === 'array'}
                      onClick={() => toggleFlyout('array')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout ${openFlyout === 'array' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Polar Array"
                        aria-pressed={activeTool === 'arrayPolar'}
                        onClick={() => pickTool('arrayPolar')}
                        title="Polar Array (ARRAYPOLAR)"
                      >
                        {openFlyout === 'array' && <CadIcon name="arrayPolar" size={16} />}
                        <span>Polar Array</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Col 4: Erase, Explode, Offset */}
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Delete"
                    disabled={!selectedCount}
                    onClick={onDeleteSelection}
                    title="Erase / Delete (E / Del)"
                  >
                    <CadIcon name="erase" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Explode"
                    aria-pressed={activeTool === 'explode'}
                    onClick={onRunExplode}
                    title="Explode (X)"
                  >
                    <CadIcon name="explode" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Offset"
                    aria-pressed={activeTool === 'offset'}
                    onClick={() => pickTool('offset')}
                    title="Offset (O)"
                  >
                    <CadIcon name="offset" size={16} />
                  </button>
                </div>
              </div>

              {/* Modify Slide-out Expander */}
              <div className="acad-panel-footer-wrap">
                <button
                  type="button"
                  className="acad-panel-footer"
                  aria-expanded={openFlyout === 'modifyMore'}
                  onClick={() => toggleFlyout('modifyMore')}
                >
                  <span>Modify</span>
                  <Caret />
                </button>
                <div className={`acad-flyout acad-slideout ${openFlyout === 'modifyMore' ? 'is-open' : ''}`}>
                  <div className="acad-flyout-title">Extended Modify &amp; CNC Cleanup</div>
                  <div className="acad-slideout-grid">
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Join"
                      onClick={() => runAndClose(onRunJoin)}
                      title="Join segments (J)"
                    >
                      {openFlyout === 'modifyMore' && <CadIcon name="join" size={16} />}
                      <span>Join (J)</span>
                    </button>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Break"
                      aria-pressed={activeTool === 'break' || activeTool === 'breakAtPoint'}
                      onClick={() => pickTool('break')}
                      title="Break (BR)"
                    >
                      {openFlyout === 'modifyMore' && <CadIcon name="break" size={16} />}
                      <span>Break (BR)</span>
                    </button>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Lengthen"
                      aria-pressed={activeTool === 'lengthen'}
                      onClick={() => pickTool('lengthen')}
                      title="Lengthen (LEN)"
                    >
                      {openFlyout === 'modifyMore' && <CadIcon name="lengthen" size={16} />}
                      <span>Lengthen (LEN)</span>
                    </button>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Align"
                      aria-pressed={activeTool === 'align'}
                      onClick={() => pickTool('align')}
                      title="2-Point Align (AL)"
                    >
                      {openFlyout === 'modifyMore' && <CadIcon name="align" size={16} />}
                      <span>Align (AL)</span>
                    </button>
                    {openFlyout === 'modifyMore' && (
                      <>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('extend')}
                        >
                          <CadIcon name="extend" size={16} />
                          <span>Extend (EX)</span>
                        </button>
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => pickTool('chamfer')}
                        >
                          <CadIcon name="chamfer" size={16} />
                          <span>Chamfer (CHA)</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* PANEL 3: ANNOTATION */}
            <section className="acad-panel acad-panel-annotate" aria-label="Annotation panel">
              <div className="acad-panel-content">
                <div className="acad-split-large">
                  <button
                    type="button"
                    className="acad-split-main"
                    aria-label="Text"
                    aria-pressed={activeTool === 'text' || activeTool === 'mtext'}
                    onClick={() => pickTool('text')}
                    title="Single-line Unicode Text (DT)"
                  >
                    <CadIcon name="text" size={24} />
                  </button>
                  <button
                    type="button"
                    className="acad-split-caret"
                    aria-label="Text MText menu"
                    aria-expanded={openFlyout === 'text'}
                    onClick={() => toggleFlyout('text')}
                  >
                    <span>Text</span>
                    <Caret />
                  </button>
                  <div className={`acad-flyout ${openFlyout === 'text' ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="MText"
                      aria-pressed={activeTool === 'mtext'}
                      onClick={() => pickTool('mtext')}
                      title="Multiline Unicode MText (MT)"
                    >
                      {openFlyout === 'text' && <CadIcon name="mtext" size={16} />}
                      <span>Multiline Text (MT)</span>
                    </button>
                  </div>
                </div>

                <div className="acad-split-large">
                  <button
                    type="button"
                    className="acad-split-main"
                    aria-label="Dimension"
                    aria-pressed={
                      activeTool === 'dimension' ||
                      activeTool === 'dimContinue' ||
                      activeTool === 'dimBaseline'
                    }
                    onClick={() => pickTool('dimension')}
                    title="2D ISO-25 Dimensions (DIM / DLI / DAL / DRA / DDI / DAN / DOR)"
                  >
                    <CadIcon name="dimension" size={24} />
                  </button>
                  <button
                    type="button"
                    className="acad-split-caret"
                    aria-label="Dimension types menu"
                    aria-expanded={openFlyout === 'dim'}
                    onClick={() => toggleFlyout('dim')}
                  >
                    <span>Dim</span>
                    <Caret />
                  </button>
                  <div className={`acad-flyout ${openFlyout === 'dim' ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Dim Continue (DCO)"
                      aria-pressed={activeTool === 'dimContinue'}
                      onClick={() => pickTool('dimContinue')}
                    >
                      {openFlyout === 'dim' && <CadIcon name="dimCont" size={16} />}
                      <span>Continue (DCO)</span>
                    </button>
                    <button
                      type="button"
                      className="acad-flyout-item"
                      aria-label="Dim Baseline (DBA)"
                      aria-pressed={activeTool === 'dimBaseline'}
                      onClick={() => pickTool('dimBaseline')}
                    >
                      {openFlyout === 'dim' && <CadIcon name="dimBase" size={16} />}
                      <span>Baseline (DBA)</span>
                    </button>
                  </div>
                </div>

                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="MLeader"
                    aria-pressed={activeTool === 'mleader'}
                    onClick={() => pickTool('mleader')}
                    title="Multi-Leader Callout (MLD)"
                  >
                    <CadIcon name="mleader" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Centermark (CM)"
                    aria-pressed={activeTool === 'centermark'}
                    onClick={() => pickTool('centermark')}
                    title="ISO Hole Centermark [NON-CUT] (CM)"
                  >
                    <CadIcon name="centermark" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Centerline (CL)"
                    aria-pressed={activeTool === 'centerline'}
                    onClick={() => pickTool('centerline')}
                    title="Bisector Centerline [NON-CUT] (CL)"
                  >
                    <CadIcon name="centerline" size={16} />
                  </button>
                </div>
              </div>
              <div className="acad-panel-footer-static">Annotation</div>
            </section>

            {/* PANEL 4: LAYERS & PROPERTIES */}
            <section className="acad-panel acad-panel-layers" aria-label="Layers panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-label="Layer Manager"
                  onClick={onOpenLayers}
                  title="Layer Properties Manager (LA)"
                >
                  <CadIcon name="layers" size={24} />
                  <span>Layers</span>
                </button>

                <div className="acad-layers-stack">
                  <div className="acad-layer-combo">
                    <span
                      className="acad-swatch-dot"
                      style={{ backgroundColor: currentLayerColor }}
                      title={`Layer color ${currentLayerColor}`}
                    />
                    <select
                      aria-label="Current layer"
                      value={layerDoc.current}
                      onChange={e => onChangeCurrentLayer(e.target.value)}
                    >
                      {[...layerDoc.layers.values()].map(layer => (
                        <option key={layer.id} value={layer.id}>
                          {layer.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="acad-layers-mini-row">
                    <button
                      type="button"
                      className="acad-btn-mini-text"
                      aria-label="ACI Color"
                      aria-pressed={aciColorOpen}
                      onClick={onOpenAciColor}
                      title="Select ACI Color (1-255) & Linetype (COL)"
                    >
                      <CadIcon name="aciColor" size={13} />
                      <span>Color</span>
                    </button>
                    <button
                      type="button"
                      className="acad-btn-mini-text"
                      onClick={onOpenMatchProp}
                      title="Match Properties (MA)"
                    >
                      <CadIcon name="matchprop" size={13} />
                      <span>Match</span>
                    </button>
                  </div>
                </div>
              </div>
              <div className="acad-panel-footer-wrap">
                <button
                  type="button"
                  className="acad-panel-footer"
                  aria-expanded={openFlyout === 'layersMore'}
                  onClick={() => toggleFlyout('layersMore')}
                >
                  <span>Layers</span>
                  <Caret />
                </button>
                <div className={`acad-flyout ${openFlyout === 'layersMore' ? 'is-open' : ''}`}>
                  {openFlyout === 'layersMore' && (
                    <>
                      <div className="acad-flyout-title">Layer Isolation &amp; View</div>
                      {onLayerIsolate && (
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => runAndClose(onLayerIsolate)}
                          title="Isolate selected layer (LAYISO)"
                        >
                          <CadIcon name="layerOn" size={16} />
                          <span>Isolate (LAYISO)</span>
                        </button>
                      )}
                      {onLayerUnisolate && (
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => runAndClose(onLayerUnisolate)}
                          title="Restore isolated layers (LAYUNISO)"
                        >
                          <CadIcon name="layerThaw" size={16} />
                          <span>Unisolate (LAYUNISO)</span>
                        </button>
                      )}
                      {onOpenLayerView && (
                        <button
                          type="button"
                          className="acad-flyout-item"
                          onClick={() => runAndClose(onOpenLayerView)}
                          title="Layer View / Off / Freeze controls"
                        >
                          <CadIcon name="layers" size={16} />
                          <span>Layer View / Visibility</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* PANEL 5: BLOCK & OUTPUT */}
            <section className="acad-panel acad-panel-block" aria-label="Block panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-label="Insert"
                  aria-pressed={blockDialogTab === 'insert'}
                  onClick={() => onOpenBlockDialog('insert')}
                  title="Insert Block (I / INSERT)"
                >
                  <CadIcon name="insert" size={24} />
                  <span>Insert</span>
                </button>
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Block"
                    aria-pressed={blockDialogTab === 'define'}
                    onClick={() => onOpenBlockDialog('define')}
                    title="Define Block (B)"
                  >
                    <CadIcon name="block" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Purge / Units"
                    aria-pressed={purgeUnitsTab !== null}
                    onClick={() => onOpenPurgeUnits('purge')}
                    title="Purge Unused & Drawing Units (PU / UN)"
                  >
                    <CadIcon name="purge" size={16} />
                  </button>
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Plot PDF"
                    aria-pressed={plotOpen}
                    onClick={onOpenPlot}
                    title="Plot / Export PDF (PLOT / Ctrl+P)"
                  >
                    <CadIcon name="plot" size={16} />
                  </button>
                </div>
              </div>
              <div className="acad-panel-footer-static">Block</div>
            </section>

            {/* PANEL 6: UTILITIES & CLIPBOARD */}
            <section className="acad-panel acad-panel-utilities" aria-label="Utilities panel">
              <div className="acad-panel-content">
                {onOpenPhotoImport && (
                  <button
                    type="button"
                    className="acad-btn-large"
                    aria-label="Import Ảnh"
                    data-testid="cad-ribbon-import-photo-btn"
                    onClick={() => runAndClose(onOpenPhotoImport)}
                    title="Chuyển ảnh chụp phôi sang bản vẽ CAD 2D (Photo → CAD)"
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.65"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h2.2l1.2-1.8h6.2L16.3 6h2.2A1.5 1.5 0 0 1 20 7.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
                      <circle cx="12" cy="12.5" r="3.4" />
                    </svg>
                    <span>Import Ảnh</span>
                  </button>
                )}
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-label="Measure"
                  aria-pressed={activeTool === 'inquiry'}
                  onClick={onStartInquiry}
                  title="Measure / Inquiry (MEA / DI / AA / LI / ID)"
                >
                  <CadIcon name="measure" size={24} />
                  <span>Measure</span>
                </button>

                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-icon"
                    aria-label="Overkill"
                    aria-pressed={overkillOpen}
                    onClick={onOpenOverkill}
                    title="CNC Overkill Cleanup (OVERKILL)"
                  >
                    <CadIcon name="overkill" size={16} />
                  </button>
                  {onOpenContourRepair && (
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Vá biên hở"
                      aria-pressed={contourRepairOpen}
                      onClick={onOpenContourRepair}
                      title="Kiểm tra & Vá biên hở (REPAIR / HEAL)"
                    >
                      <CadIcon name="repair" size={16} />
                    </button>
                  )}
                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="Quick Select"
                      aria-pressed={qselectOpen}
                      onClick={onOpenQSelect}
                      title="Quick Select Filter (QS / QSELECT)"
                    >
                      <CadIcon name="qselect" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Selection utilities menu"
                      aria-expanded={openFlyout === 'utilities'}
                      onClick={() => toggleFlyout('utilities')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout acad-flyout-right ${openFlyout === 'utilities' ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="Select Similar"
                        disabled={!selectedCount}
                        onClick={() => runAndClose(onRunSelectSimilar)}
                        title="Select Similar Entities (SS)"
                      >
                        {openFlyout === 'utilities' && <CadIcon name="selectSimilar" size={16} />}
                        <span>Select Similar (SS)</span>
                      </button>
                    </div>
                  </div>
                  <div className="acad-mini-split">
                    <button
                      type="button"
                      className="acad-btn-icon"
                      aria-label="PasteClip"
                      onClick={() => pickTool('pasteclip')}
                      title="Paste from CAD Clipboard (Ctrl+V)"
                    >
                      <CadIcon name="pasteClip" size={16} />
                    </button>
                    <button
                      type="button"
                      className="acad-mini-caret"
                      aria-label="Clipboard menu"
                      aria-expanded={openFlyout === 'clipboard'}
                      onClick={() => toggleFlyout('clipboard')}
                    >
                      <Caret small />
                    </button>
                    <div className={`acad-flyout acad-flyout-right ${openFlyout === 'clipboard' ? 'is-open' : ''}`}>
                      <div className="acad-flyout-title">Clipboard</div>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="CopyClip"
                        disabled={!selectedCount}
                        onClick={() => runAndClose(onRunCopyClip)}
                      >
                        {openFlyout === 'clipboard' && <CadIcon name="copyClip" size={16} />}
                        <span>CopyClip (Ctrl+C)</span>
                      </button>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="CopyBase"
                        disabled={!selectedCount}
                        onClick={() => pickTool('copybase')}
                      >
                        {openFlyout === 'clipboard' && <CadIcon name="copyBase" size={16} />}
                        <span>Copy with Base (Ctrl+Shift+C)</span>
                      </button>
                      <button
                        type="button"
                        className="acad-flyout-item"
                        aria-label="PasteBlock"
                        onClick={() => pickTool('pasteblock')}
                      >
                        {openFlyout === 'clipboard' && <CadIcon name="pasteBlock" size={16} />}
                        <span>Paste as Block (Ctrl+Shift+V)</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="acad-panel-footer-static">Utilities</div>
            </section>
          </>
        )}

        {ribbonTab === 'annotate' && (
          <>
            <section className="acad-panel" aria-label="Text panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'text'}
                  onClick={() => pickTool('text')}
                >
                  <CadIcon name="text" size={24} />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'mtext'}
                  onClick={() => pickTool('mtext')}
                >
                  <CadIcon name="mtext" size={24} />
                  <span>MText</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Text</div>
            </section>

            <section className="acad-panel" aria-label="Dimensions panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'dimension'}
                  onClick={() => pickTool('dimension')}
                >
                  <CadIcon name="dimension" size={24} />
                  <span>Dimension</span>
                </button>
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-mini-text"
                    aria-pressed={activeTool === 'dimContinue'}
                    onClick={() => pickTool('dimContinue')}
                  >
                    <CadIcon name="dimCont" size={15} />
                    <span>Continue (DCO)</span>
                  </button>
                  <button
                    type="button"
                    className="acad-btn-mini-text"
                    aria-pressed={activeTool === 'dimBaseline'}
                    onClick={() => pickTool('dimBaseline')}
                  >
                    <CadIcon name="dimBase" size={15} />
                    <span>Baseline (DBA)</span>
                  </button>
                </div>
              </div>
              <div className="acad-panel-footer-static">Dimensions (ISO-25)</div>
            </section>

            <section className="acad-panel" aria-label="Centerlines panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'centermark'}
                  onClick={() => pickTool('centermark')}
                >
                  <CadIcon name="centermark" size={24} />
                  <span>Centermark</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'centerline'}
                  onClick={() => pickTool('centerline')}
                >
                  <CadIcon name="centerline" size={24} />
                  <span>Centerline</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Centerlines</div>
            </section>

            <section className="acad-panel" aria-label="Leaders and Hatch panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'mleader'}
                  onClick={() => pickTool('mleader')}
                >
                  <CadIcon name="mleader" size={24} />
                  <span>MLeader</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'hatch'}
                  onClick={() => pickTool('hatch')}
                >
                  <CadIcon name="hatch" size={24} />
                  <span>Hatch</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={activeTool === 'boundary'}
                  onClick={() => pickTool('boundary')}
                >
                  <CadIcon name="boundary" size={24} />
                  <span>Boundary</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Callouts &amp; Fill</div>
            </section>
          </>
        )}

        {ribbonTab === 'output' && (
          <>
            <section className="acad-panel" aria-label="Block Definition panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={blockDialogTab === 'insert'}
                  onClick={() => onOpenBlockDialog('insert')}
                >
                  <CadIcon name="insert" size={24} />
                  <span>Insert</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={blockDialogTab === 'define'}
                  onClick={() => onOpenBlockDialog('define')}
                >
                  <CadIcon name="block" size={24} />
                  <span>Create Block</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  onClick={onRunExplode}
                >
                  <CadIcon name="explode" size={24} />
                  <span>Explode</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Blocks</div>
            </section>

            <section className="acad-panel" aria-label="Drawing Utilities panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={overkillOpen}
                  onClick={onOpenOverkill}
                >
                  <CadIcon name="overkill" size={24} />
                  <span>Overkill</span>
                </button>
                {onOpenContourRepair && (
                  <button
                    type="button"
                    className="acad-btn-large"
                    aria-label="Vá biên hở"
                    aria-pressed={contourRepairOpen}
                    onClick={onOpenContourRepair}
                    title="Kiểm tra & Vá biên hở (REPAIR / HEAL)"
                  >
                    <CadIcon name="repair" size={24} />
                    <span>Vá biên hở</span>
                  </button>
                )}
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={purgeUnitsTab === 'purge'}
                  onClick={() => onOpenPurgeUnits('purge')}
                >
                  <CadIcon name="purge" size={24} />
                  <span>Purge</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={purgeUnitsTab === 'units'}
                  onClick={() => onOpenPurgeUnits('units')}
                >
                  <CadIcon name="units" size={24} />
                  <span>Units</span>
                </button>
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={aciColorOpen}
                  onClick={onOpenAciColor}
                >
                  <CadIcon name="aciColor" size={24} />
                  <span>ACI / LT</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Hygiene &amp; Standards</div>
            </section>

            <section className="acad-panel" aria-label="Clipboard panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  onClick={() => pickTool('pasteclip')}
                >
                  <CadIcon name="pasteClip" size={24} />
                  <span>Paste</span>
                </button>
                <div className="acad-mini-col">
                  <button
                    type="button"
                    className="acad-btn-mini-text"
                    disabled={!selectedCount}
                    onClick={onRunCopyClip}
                  >
                    <CadIcon name="copyClip" size={14} />
                    <span>CopyClip</span>
                  </button>
                  <button
                    type="button"
                    className="acad-btn-mini-text"
                    disabled={!selectedCount}
                    onClick={() => pickTool('copybase')}
                  >
                    <CadIcon name="copyBase" size={14} />
                    <span>CopyBase</span>
                  </button>
                  <button
                    type="button"
                    className="acad-btn-mini-text"
                    onClick={() => pickTool('pasteblock')}
                  >
                    <CadIcon name="pasteBlock" size={14} />
                    <span>PasteBlk</span>
                  </button>
                </div>
              </div>
              <div className="acad-panel-footer-static">Clipboard</div>
            </section>

            <section className="acad-panel" aria-label="Plot and DXF Output panel">
              <div className="acad-panel-content">
                <button
                  type="button"
                  className="acad-btn-large"
                  aria-pressed={plotOpen}
                  onClick={onOpenPlot}
                >
                  <CadIcon name="plot" size={24} />
                  <span>Plot PDF</span>
                </button>
                <button
                  type="button"
                  className={`acad-btn-large ${guestRestricted ? 'is-guest-locked' : ''}`}
                  title={
                    guestRestricted
                      ? 'Đăng ký miễn phí 30 ngày qua SĐT Zalo để xuất file DXF'
                      : 'Export DXF copy'
                  }
                  onClick={onExportCopy}
                >
                  <CadIcon name="export" size={24} />
                  <span>{guestRestricted ? '🔒 Export DXF' : 'Export DXF'}</span>
                </button>
                <button
                  type="button"
                  className={`acad-btn-large ${guestRestricted ? 'is-guest-locked' : ''}`}
                  title={
                    guestRestricted
                      ? 'Đăng ký miễn phí 30 ngày qua SĐT Zalo để xuất Forgiving DXF+'
                      : 'Export Forgiving DXF+'
                  }
                  onClick={onExportForgiving}
                >
                  <CadIcon name="dxfPlus" size={24} />
                  <span>{guestRestricted ? '🔒 DXF+' : 'DXF+'}</span>
                </button>
              </div>
              <div className="acad-panel-footer-static">Plot &amp; Export</div>
            </section>
          </>
        )}
      </div>
    </div>
  );
});

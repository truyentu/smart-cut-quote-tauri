/**
 * Pack 3 Pattern & Extended Draw Configuration Panel
 *
 * Supports active tool controls for `CAD-PATTERN-DRAW-B01`:
 * - `arrayRect` (`#14 F-ARRAY-RECT`)
 * - `arrayPolar` (`#15 F-ARRAY-POLAR`)
 * - `polygon` (`#16 F-POLYGON-REGULAR`)
 * - `ellipse` (`#17 F-ELLIPSE-ANALYTIC`)
 * - `spline` (`#18 F-SPLINE-FIT-CV`)
 * - `slot` & `polyline` Line/Arc sub-mode (`#19 F-PLINE-ARC-SLOT`)
 * - `xline` & `ray` (`#20 F-XLINE-RAY-CONSTRUCT`)
 */

import type { CSSProperties } from 'react';
import type {
  PlineSegmentMode,
  PolygonMode,
  SlotLengthMode,
} from './polygonSlotGeometry';

export type PatternDrawTool =
  | 'arrayRect'
  | 'arrayPolar'
  | 'polygon'
  | 'slot'
  | 'ellipse'
  | 'spline'
  | 'xline'
  | 'ray'
  | 'polyline';

export type EllipseDrawMode = 'center' | 'axisEnd';
export type SplineDrawMethod = 'fit' | 'cv';
export type XLineDrawMode = 'twoPoint' | 'hor' | 'ver' | 'ang' | 'offset';

export interface ArrayRectPanelState {
  columnsText: string;
  rowsText: string;
  dxText: string;
  dyText: string;
  selectedCount: number;
  previewCount?: number;
  canApply?: boolean;
}

export interface ArrayPolarPanelState {
  centerText: string;
  itemsText: string;
  fillAngleText: string;
  rotateItems: boolean;
  pickingCenter?: boolean;
  selectedCount: number;
  previewCount?: number;
  canApply?: boolean;
}

export interface PolygonPanelState {
  sidesText: string;
  mode: PolygonMode;
  radiusText: string;
  angleText?: string;
  stepHint?: string;
}

export interface SlotPanelState {
  lengthMode: SlotLengthMode;
  lengthText: string;
  widthText: string;
  angleText: string;
  centerText: string;
}

export interface EllipsePanelState {
  mode: EllipseDrawMode;
  isArc: boolean;
  startAngleText: string;
  endAngleText: string;
  stepHint?: string;
}

export interface SplinePanelState {
  method: SplineDrawMethod;
  closed: boolean;
  pointCount: number;
  stepHint?: string;
}

export interface XLineRayPanelState {
  xlineMode: XLineDrawMode;
  angleText: string;
  offsetText: string;
  stepHint?: string;
}

export interface PolylineSubModePanelState {
  segmentMode: PlineSegmentMode;
  vertexCount: number;
}

export interface PatternDrawPanelProps {
  tool: PatternDrawTool | string;
  errorMessage?: string | null;
  onCancel: () => void;

  arrayRect?: ArrayRectPanelState;
  onArrayRectChange?: (patch: Partial<ArrayRectPanelState>) => void;
  onArrayRectPreview?: () => void;
  onArrayRectApply?: () => void;

  arrayPolar?: ArrayPolarPanelState;
  onArrayPolarChange?: (patch: Partial<ArrayPolarPanelState>) => void;
  onArrayPolarPickCenter?: () => void;
  onArrayPolarPreview?: () => void;
  onArrayPolarApply?: () => void;

  polygon?: PolygonPanelState;
  onPolygonChange?: (patch: Partial<PolygonPanelState>) => void;
  onPolygonCreate?: () => void;

  slot?: SlotPanelState;
  onSlotChange?: (patch: Partial<SlotPanelState>) => void;
  onSlotCreate?: () => void;

  ellipse?: EllipsePanelState;
  onEllipseChange?: (patch: Partial<EllipsePanelState>) => void;

  spline?: SplinePanelState;
  onSplineChange?: (patch: Partial<SplinePanelState>) => void;
  onSplineFinish?: () => void;
  onSplineUndoPoint?: () => void;

  xlineRay?: XLineRayPanelState;
  onXLineRayChange?: (patch: Partial<XLineRayPanelState>) => void;

  polylineSubMode?: PolylineSubModePanelState;
  onPolylineModeChange?: (mode: PlineSegmentMode) => void;
  onPolylineUndoVertex?: () => void;
  onPolylineClose?: () => void;
}

export function createDefaultArrayRectState(): ArrayRectPanelState {
  return {
    columnsText: '4',
    rowsText: '3',
    dxText: '20',
    dyText: '16',
    selectedCount: 0,
    previewCount: 0,
    canApply: false,
  };
}

export function createDefaultArrayPolarState(): ArrayPolarPanelState {
  return {
    centerText: '0,0',
    itemsText: '6',
    fillAngleText: '360',
    rotateItems: true,
    pickingCenter: false,
    selectedCount: 0,
    previewCount: 0,
    canApply: false,
  };
}

export function createDefaultPolygonState(): PolygonPanelState {
  return {
    sidesText: '6',
    mode: 'inscribed',
    radiusText: '12',
    angleText: '0',
  };
}

export function createDefaultSlotState(): SlotPanelState {
  return {
    lengthMode: 'centerToCenter',
    lengthText: '24',
    widthText: '10',
    angleText: '0',
    centerText: '0,0',
  };
}

export function createDefaultEllipseState(): EllipsePanelState {
  return {
    mode: 'center',
    isArc: false,
    startAngleText: '0',
    endAngleText: '240',
  };
}

export function createDefaultSplineState(): SplinePanelState {
  return {
    method: 'fit',
    closed: false,
    pointCount: 0,
  };
}

export function createDefaultXLineRayState(): XLineRayPanelState {
  return {
    xlineMode: 'twoPoint',
    angleText: '0',
    offsetText: '10',
  };
}

export function createDefaultPolylineSubModeState(): PolylineSubModePanelState {
  return {
    segmentMode: 'line',
    vertexCount: 0,
  };
}

const BADGE_NON_CUT_STYLE: CSSProperties = {
  fontSize: '10px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  color: '#b45309',
  background: '#fef3c7',
  border: '1px solid #fcd34d',
  borderRadius: '3px',
  padding: '1px 6px',
  fontWeight: 600,
};

const BADGE_INFO_STYLE: CSSProperties = {
  fontSize: '10px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  color: '#166534',
  background: '#dcfce7',
  border: '1px solid #86efac',
  borderRadius: '3px',
  padding: '1px 6px',
  fontWeight: 600,
};

const ERROR_BANNER_STYLE: CSSProperties = {
  margin: '0 0 8px',
  padding: '6px 8px',
  borderRadius: '4px',
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#b91c1c',
  fontSize: '11px',
};

const PRIMARY_BUTTON_STYLE: CSSProperties = {
  background: '#1976d2',
  borderColor: '#1565c0',
  color: '#ffffff',
  fontWeight: 600,
};

function ErrorAlert({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="cad-pattern-error" style={ERROR_BANNER_STYLE}>
      {message}
    </p>
  );
}

export function PatternDrawPanel({
  tool,
  errorMessage,
  onCancel,
  arrayRect,
  onArrayRectChange,
  onArrayRectPreview,
  onArrayRectApply,
  arrayPolar,
  onArrayPolarChange,
  onArrayPolarPickCenter,
  onArrayPolarPreview,
  onArrayPolarApply,
  polygon,
  onPolygonChange,
  onPolygonCreate,
  slot,
  onSlotChange,
  onSlotCreate,
  ellipse,
  onEllipseChange,
  spline,
  onSplineChange,
  onSplineFinish,
  onSplineUndoPoint,
  xlineRay,
  onXLineRayChange,
  polylineSubMode,
  onPolylineModeChange,
  onPolylineUndoVertex,
  onPolylineClose,
}: PatternDrawPanelProps) {
  if (tool === 'arrayRect') {
    const state = arrayRect ?? createDefaultArrayRectState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Rectangular Array">
        <div className="cad-modify-heading">
          <strong>ARRAYRECT · mm</strong>
          <span>
            {state.selectedCount > 0
              ? `Đã chọn ${state.selectedCount} đối tượng${
                  state.previewCount ? ` · Xem trước ${state.previewCount} bản sao` : ''
                }`
              : 'Chọn 1..N đối tượng hình học (không khóa/ẩn/XLINE/RAY), giới hạn <= 1000 ô'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Columns
            <input
              aria-label="Columns"
              value={state.columnsText}
              onChange={(e) => onArrayRectChange?.({ columnsText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Rows
            <input
              aria-label="Rows"
              value={state.rowsText}
              onChange={(e) => onArrayRectChange?.({ rowsText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            ΔX (mm)
            <input
              aria-label="ΔX (mm)"
              value={state.dxText}
              onChange={(e) => onArrayRectChange?.({ dxText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            ΔY (mm)
            <input
              aria-label="ΔY (mm)"
              value={state.dyText}
              onChange={(e) => onArrayRectChange?.({ dyText: e.target.value })}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={onArrayRectPreview}>
            Xem trước
          </button>
          <button
            type="button"
            disabled={state.canApply === false}
            style={state.canApply === false ? undefined : PRIMARY_BUTTON_STYLE}
            onClick={onArrayRectApply}
          >
            Áp dụng Array
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Tạo (Columns × Rows − 1) bản sao độc lập giữ nguyên layer, style và bulge trong 1 bước Undo.
        </small>
      </section>
    );
  }

  if (tool === 'arrayPolar') {
    const state = arrayPolar ?? createDefaultArrayPolarState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Polar Array">
        <div className="cad-modify-heading">
          <strong>ARRAYPOLAR · mm</strong>
          <span>
            {state.selectedCount > 0
              ? `Đã chọn ${state.selectedCount} đối tượng${
                  state.previewCount ? ` · Xem trước ${state.previewCount} bản sao` : ''
                }`
              : 'Chọn 1..N đối tượng, chỉ định tâm xoay và số phần tử (2..360)'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Center X,Y
            <input
              aria-label="Center X,Y"
              value={state.centerText}
              onChange={(e) => onArrayPolarChange?.({ centerText: e.target.value })}
              placeholder="x,y"
              autoComplete="off"
            />
          </label>
          <label>
            Items
            <input
              aria-label="Items"
              value={state.itemsText}
              onChange={(e) => onArrayPolarChange?.({ itemsText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Fill Angle (deg)
            <input
              aria-label="Fill Angle (deg)"
              value={state.fillAngleText}
              onChange={(e) => onArrayPolarChange?.({ fillAngleText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Rotate Items"
              checked={state.rotateItems}
              onChange={(e) => onArrayPolarChange?.({ rotateItems: e.target.checked })}
            />
            Rotate Items
          </label>
        </div>
        <div className="cad-modify-actions">
          <button
            type="button"
            aria-pressed={!!state.pickingCenter}
            onClick={onArrayPolarPickCenter}
          >
            Pick Center
          </button>
          <button type="button" onClick={onArrayPolarPreview}>
            Xem trước
          </button>
          <button
            type="button"
            disabled={state.canApply === false}
            style={state.canApply === false ? undefined : PRIMARY_BUTTON_STYLE}
            onClick={onArrayPolarApply}
          >
            Áp dụng Array
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Góc quét ±360° tự chia đều Fill/Items (không chồng lên phần tử gốc); góc &lt; 360° chia theo Fill/(Items − 1).
        </small>
      </section>
    );
  }

  if (tool === 'polygon') {
    const state = polygon ?? createDefaultPolygonState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Regular Polygon">
        <div className="cad-modify-heading">
          <strong>POLYGON · mm</strong>
          <span>
            {state.stepHint ??
              (state.mode === 'edge'
                ? 'Chọn điểm đầu và điểm cuối cạnh đầu tiên (P1 → P2 CCW)'
                : 'Chọn tâm trên canvas rồi kéo hoặc nhập bán kính (mm)')}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Sides (3..1024)
            <input
              aria-label="Sides (3..1024)"
              value={state.sidesText}
              onChange={(e) => onPolygonChange?.({ sidesText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Mode
            <select
              aria-label="Polygon mode"
              value={state.mode}
              onChange={(e) => onPolygonChange?.({ mode: e.target.value as PolygonMode })}
            >
              <option value="inscribed">Inscribed (I)</option>
              <option value="circumscribed">Circumscribed AF (C)</option>
              <option value="edge">Edge (E)</option>
            </select>
          </label>
          {state.mode !== 'edge' && (
            <label>
              Radius / AF÷2 (mm)
              <input
                aria-label="Radius / AF÷2 (mm)"
                value={state.radiusText}
                onChange={(e) => onPolygonChange?.({ radiusText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
        </div>
        <div className="cad-modify-actions">
          {onPolygonCreate && (
            <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={onPolygonCreate}>
              Tạo Polygon
            </button>
          )}
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Sinh LWPOLYLINE kín (bulge = 0) trên layer hiện hành. Circumscribed AF tạo khoảng cách 2 mặt phẳng đối diện đúng 2 × R.
        </small>
      </section>
    );
  }

  if (tool === 'slot') {
    const state = slot ?? createDefaultSlotState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Oblong Slot">
        <div className="cad-modify-heading">
          <strong>SLOT · Oblong Hole (mm)</strong>
          <span>Lỗ rãnh chuẩn gia công kim loại tấm · 4 đỉnh kín (bulge = 0 / +1)</span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Length mode
            <select
              aria-label="Length mode"
              value={state.lengthMode}
              onChange={(e) =>
                onSlotChange?.({ lengthMode: e.target.value as SlotLengthMode })
              }
            >
              <option value="centerToCenter">Center-to-Center</option>
              <option value="overall">Overall</option>
            </select>
          </label>
          <label>
            Length (mm)
            <input
              aria-label="Length (mm)"
              value={state.lengthText}
              onChange={(e) => onSlotChange?.({ lengthText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Width (mm)
            <input
              aria-label="Width (mm)"
              value={state.widthText}
              onChange={(e) => onSlotChange?.({ widthText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Angle (deg)
            <input
              aria-label="Angle (deg)"
              value={state.angleText}
              onChange={(e) => onSlotChange?.({ angleText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Center X,Y
            <input
              aria-label="Slot Center X,Y"
              value={state.centerText}
              onChange={(e) => onSlotChange?.({ centerText: e.target.value })}
              placeholder="x,y"
              autoComplete="off"
            />
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={onSlotCreate}>
            Tạo Slot
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Chế độ Overall yêu cầu Length &gt; Width. Có thể chọn trực tiếp tâm Slot trên canvas hoặc bấm Tạo Slot.
        </small>
      </section>
    );
  }

  if (tool === 'ellipse') {
    const state = ellipse ?? createDefaultEllipseState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Analytic Ellipse">
        <div className="cad-modify-heading">
          <strong>ELLIPSE · Analytic DXF</strong>
          <span>
            {state.stepHint ??
              (state.mode === 'center'
                ? 'Chọn tâm → đầu trục 1 → bán trục 2'
                : 'Chọn 2 đầu trục 1 → bán trục 2')}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Mode
            <select
              aria-label="Ellipse mode"
              value={state.mode}
              onChange={(e) =>
                onEllipseChange?.({ mode: e.target.value as EllipseDrawMode })
              }
            >
              <option value="center">Center</option>
              <option value="axisEnd">Axis-End</option>
            </select>
          </label>
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Elliptical Arc"
              checked={state.isArc}
              onChange={(e) => onEllipseChange?.({ isArc: e.target.checked })}
            />
            Elliptical Arc
          </label>
          {state.isArc && (
            <>
              <label>
                Start Angle (deg)
                <input
                  aria-label="Start Angle (deg)"
                  value={state.startAngleText}
                  onChange={(e) =>
                    onEllipseChange?.({ startAngleText: e.target.value })
                  }
                  autoComplete="off"
                />
              </label>
              <label>
                End Angle (deg)
                <input
                  aria-label="End Angle (deg)"
                  value={state.endAngleText}
                  onChange={(e) =>
                    onEllipseChange?.({ endAngleText: e.target.value })
                  }
                  autoComplete="off"
                />
              </label>
            </>
          )}
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Tự chuẩn hóa vector trục lớn và tỷ lệ trục nhỏ/lớn ∈ (1e-4, 1] tương thích hoàn toàn chuẩn DXF.
        </small>
      </section>
    );
  }

  if (tool === 'spline') {
    const state = spline ?? createDefaultSplineState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Cubic Spline">
        <div className="cad-modify-heading">
          <strong>SPLINE · Cubic (degree 3)</strong>
          <span style={BADGE_INFO_STYLE}>{state.pointCount} điểm</span>
          <span>
            {state.stepHint ?? 'Chọn ít nhất 3 điểm phân biệt trên canvas, Enter để hoàn tất'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Method
            <select
              aria-label="Spline method"
              value={state.method}
              onChange={(e) =>
                onSplineChange?.({ method: e.target.value as SplineDrawMethod })
              }
            >
              <option value="fit">Fit Points</option>
              <option value="cv">Control Vertices (CV)</option>
            </select>
          </label>
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Closed spline"
              checked={state.closed}
              onChange={(e) => onSplineChange?.({ closed: e.target.checked })}
            />
            Closed
          </label>
        </div>
        <div className="cad-modify-actions">
          <button
            type="button"
            disabled={state.pointCount < 3}
            style={state.pointCount < 3 ? undefined : PRIMARY_BUTTON_STYLE}
            onClick={onSplineFinish}
          >
            Hoàn tất Spline (Enter)
          </button>
          <button
            type="button"
            disabled={state.pointCount < 1}
            onClick={onSplineUndoPoint}
          >
            Undo điểm (U)
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Yêu cầu tối thiểu 3 điểm phân biệt (&gt; 1e-7 mm). Chọn Closed để khép kín đường cong.
        </small>
      </section>
    );
  }

  if (tool === 'xline' || tool === 'ray') {
    const state = xlineRay ?? createDefaultXLineRayState();
    const isXLine = tool === 'xline';
    return (
      <section
        className="cad-modify-panel cad-pattern-panel"
        aria-label={isXLine ? 'Construction XLINE' : 'Construction RAY'}
      >
        <div className="cad-modify-heading">
          <strong>{isXLine ? 'XLINE · Đường dựng vô hạn' : 'RAY · Tia dựng bán vô hạn'}</strong>
          <span style={BADGE_NON_CUT_STYLE}>[NON-CUT]</span>
          <span>
            {state.stepHint ??
              (isXLine
                ? state.xlineMode === 'offset'
                  ? 'Chọn LINE/XLINE/RAY nguồn và phía offset'
                  : 'Chọn điểm gốc (và điểm thứ 2 hoặc góc) trên canvas'
                : 'Chọn điểm gốc và hướng tia trên canvas')}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          {isXLine && (
            <label>
              XLINE Mode
              <select
                aria-label="XLINE Mode"
                value={state.xlineMode}
                onChange={(e) =>
                  onXLineRayChange?.({ xlineMode: e.target.value as XLineDrawMode })
                }
              >
                <option value="twoPoint">Point-Angle</option>
                <option value="hor">Hor (0°)</option>
                <option value="ver">Ver (90°)</option>
                <option value="ang">Ang</option>
                <option value="offset">Offset</option>
              </select>
            </label>
          )}
          {(!isXLine || state.xlineMode === 'twoPoint' || state.xlineMode === 'ang') && (
            <label>
              Angle (deg)
              <input
                aria-label="Angle (deg)"
                value={state.angleText}
                onChange={(e) => onXLineRayChange?.({ angleText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
          {isXLine && state.xlineMode === 'offset' && (
            <label>
              Offset (mm)
              <input
                aria-label="Offset (mm)"
                value={state.offsetText}
                onChange={(e) => onXLineRayChange?.({ offsetText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Tự động loại khỏi biên dạng cắt CNC [NON-CUT]; dùng làm OSNAP/TRIM và nâng cấp XLINE → RAY → LINE khi cắt hữu hạn.
        </small>
      </section>
    );
  }

  if (tool === 'polyline') {
    const state = polylineSubMode ?? createDefaultPolylineSubModeState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Polyline Sub-Mode">
        <div className="cad-modify-heading">
          <strong>PLINE · Line / Arc (Bulge)</strong>
          <span style={BADGE_INFO_STYLE}>{state.vertexCount} đỉnh</span>
          <span>
            {state.segmentMode === 'arc'
              ? 'Chế độ Arc (A): sinh đoạn cung tiếp tuyến bulge = tan(Δθ/4)'
              : 'Chế độ Line (L): sinh đoạn thẳng bulge = 0'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-actions">
          <button
            type="button"
            aria-pressed={state.segmentMode === 'line'}
            onClick={() => onPolylineModeChange?.('line')}
          >
            Line (L)
          </button>
          <button
            type="button"
            aria-pressed={state.segmentMode === 'arc'}
            onClick={() => onPolylineModeChange?.('arc')}
          >
            Arc (A)
          </button>
          <button
            type="button"
            disabled={state.vertexCount < 1}
            onClick={onPolylineUndoVertex}
          >
            Undo đỉnh (U)
          </button>
          <button
            type="button"
            disabled={state.vertexCount < 2}
            onClick={onPolylineClose}
          >
            Close (C)
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
      </section>
    );
  }

  return null;
}

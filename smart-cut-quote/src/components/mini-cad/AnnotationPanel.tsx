/**
 * Pack 4 Shop-Drawing Annotation & Hatch Configuration Panel
 *
 * Supports active tool controls for `CAD-ANNOTATE-BLOCKS-PLOT-B01`:
 * - `'text'` / `'mtext'` (`#21 F-TEXT-MTEXT-UNICODE`)
 * - `'dimension'` (`#22 F-DIMENSIONS-2D` — `DLI`, `DAL`, `DRA`, `DDI`, `DAN`, `DOR`)
 * - `'mleader'` (`#23 F-MLEADER-CALLOUT`)
 * - `'hatch'` (`#24 F-HATCH-ISLANDS` — `ANSI31`, `ANSI32`, `SOLID` + island detection)
 */

import type { CSSProperties } from 'react';
import {
  resolveTextCncIntent,
  type DimensionKind,
  type TextJustification,
} from './annotationEngine';
import type { HatchPatternName } from './hatchEngine';

export type AnnotationTool = 'text' | 'mtext' | 'dimension' | 'mleader' | 'hatch';

export type TextAnnotationKind = 'text' | 'mtext';

export interface TextPanelState {
  kind: TextAnnotationKind;
  content: string;
  heightText: string;
  rotationText: string;
  widthText: string;
  justification: TextJustification;
  layerPreset: string;
  stepHint?: string;
}

export interface DimensionPanelState {
  kind: DimensionKind;
  precision?: number;
  stepHint?: string;
}

export interface MLeaderPanelState {
  note: string;
  heightText: string;
  arrowSizeText: string;
  stepHint?: string;
}

export interface HatchPanelState {
  pattern: HatchPatternName;
  scaleText: string;
  angleText: string;
  detectIslands: boolean;
  stepHint?: string;
}

export interface AnnotationPanelProps {
  tool: AnnotationTool | string;
  errorMessage?: string | null;
  onCancel: () => void;

  textState?: TextPanelState;
  onTextChange?: (patch: Partial<TextPanelState>) => void;
  onTextApply?: () => void;

  dimensionState?: DimensionPanelState;
  onDimensionChange?: (patch: Partial<DimensionPanelState>) => void;

  mleaderState?: MLeaderPanelState;
  onMLeaderChange?: (patch: Partial<MLeaderPanelState>) => void;
  onMLeaderApply?: () => void;

  hatchState?: HatchPanelState;
  onHatchChange?: (patch: Partial<HatchPanelState>) => void;
  onHatchApply?: () => void;
}

export function createDefaultTextPanelState(kind: TextAnnotationKind = 'text'): TextPanelState {
  return {
    kind,
    content: '',
    heightText: '5',
    rotationText: '0',
    widthText: '60',
    justification: 'left',
    layerPreset: 'NOTE',
  };
}

export function createDefaultDimensionPanelState(
  kind: DimensionKind = 'linear'
): DimensionPanelState {
  return {
    kind,
    precision: 2,
  };
}

export function createDefaultMLeaderPanelState(): MLeaderPanelState {
  return {
    note: '',
    heightText: '3.5',
    arrowSizeText: '3.5',
  };
}

export function createDefaultHatchPanelState(): HatchPanelState {
  return {
    pattern: 'ANSI31',
    scaleText: '1',
    angleText: '0',
    detectIslands: true,
  };
}

const BADGE_NON_CUT_STYLE: CSSProperties = {
  fontSize: '10px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  color: '#1565c0',
  background: '#e3f2fd',
  border: '1px solid #90caf9',
  borderRadius: '3px',
  padding: '1px 6px',
  fontWeight: 600,
};

const BADGE_ETCH_STYLE: CSSProperties = {
  fontSize: '10px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  color: '#b45309',
  background: '#fef3c7',
  border: '1px solid #fcd34d',
  borderRadius: '3px',
  padding: '1px 6px',
  fontWeight: 600,
};

const BADGE_OSNAP_STYLE: CSSProperties = {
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

const TEXTAREA_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  minWidth: 0,
  minHeight: '54px',
  color: '#0f172a',
  background: '#ffffff',
  border: '1px solid #cbd5e1',
  borderRadius: '4px',
  padding: '5px',
  font: 'inherit',
  resize: 'vertical',
};

const DIMENSION_STEP_HINTS: Record<DimensionKind, string> = {
  linear: 'DLI: Chọn điểm gốc P1 → điểm gốc P2 → vị trí đặt đường kích thước (ngang/dọc)',
  aligned: 'DAL: Chọn điểm gốc P1 → điểm gốc P2 → vị trí đặt đường kích thước song song',
  radius: 'DRA: Chọn đường tròn hoặc cung tròn → vị trí đặt nhãn bán kính R<r>',
  diameter: 'DDI: Chọn đường tròn hoặc cung tròn → vị trí đặt nhãn đường kính Ø<2r>',
  angular: 'DAN: Chọn 2 đoạn thẳng không song song hoặc 1 cung tròn → vị trí cung góc θ°',
  ordinate: 'DOR: Chọn điểm chi tiết → kéo dọc (đo X=) hoặc kéo ngang (đo Y=) từ gốc WCS (0,0)',
};

function ErrorAlert({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="cad-annotation-error" style={ERROR_BANNER_STYLE}>
      {message}
    </p>
  );
}

export function AnnotationPanel({
  tool,
  errorMessage,
  onCancel,
  textState,
  onTextChange,
  onTextApply,
  dimensionState,
  onDimensionChange,
  mleaderState,
  onMLeaderChange,
  onMLeaderApply,
  hatchState,
  onHatchChange,
  onHatchApply,
}: AnnotationPanelProps) {
  if (tool === 'text' || tool === 'mtext') {
    const state = textState ?? createDefaultTextPanelState(tool === 'mtext' ? 'mtext' : 'text');
    const intent = resolveTextCncIntent(state.layerPreset);
    const isEtch = intent === 'etch';
    const isMText = state.kind === 'mtext';

    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Text & MText Annotation">
        <div className="cad-modify-heading">
          <strong>{isMText ? 'MTEXT · Đoạn văn Unicode' : 'TEXT · Chữ 1 dòng Unicode'}</strong>
          <span style={isEtch ? BADGE_ETCH_STYLE : BADGE_NON_CUT_STYLE}>
            {isEtch ? '[ETCH-MARK]' : '[NON-CUT]'}
          </span>
          <span>
            {state.stepHint ?? 'Nhập nội dung tiếng Việt UTF-8 rồi chọn điểm đặt trên canvas hoặc bấm Đặt chữ'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label style={{ flex: '0 0 156px' }}>
            Kind
            <select
              aria-label="Text kind"
              value={state.kind}
              onChange={(e) => onTextChange?.({ kind: e.target.value as TextAnnotationKind })}
            >
              <option value="text">TEXT (Single-line)</option>
              <option value="mtext">MTEXT (Paragraph)</option>
            </select>
          </label>
          <label style={{ flex: '2 1 200px' }}>
            Text content
            {isMText ? (
              <textarea
                aria-label="Text content"
                style={TEXTAREA_STYLE}
                value={state.content}
                onChange={(e) => onTextChange?.({ content: e.target.value })}
                placeholder="Nhập ghi chú tiếng Việt UTF-8 (vd: Tấm đế 6mm — Cắt lỗ Ø24)..."
              />
            ) : (
              <input
                aria-label="Text content"
                value={state.content}
                onChange={(e) => onTextChange?.({ content: e.target.value })}
                placeholder="Nhập chữ tiếng Việt UTF-8..."
                autoComplete="off"
              />
            )}
          </label>
          <label style={{ flex: '0 0 88px', minWidth: '80px' }}>
            Height (mm)
            <input
              aria-label="Height (mm)"
              value={state.heightText}
              onChange={(e) => onTextChange?.({ heightText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label style={{ flex: '0 0 92px', minWidth: '80px' }}>
            Rotation (deg)
            <input
              aria-label="Rotation (deg)"
              value={state.rotationText}
              onChange={(e) => onTextChange?.({ rotationText: e.target.value })}
              autoComplete="off"
            />
          </label>
          {isMText && (
            <label style={{ flex: '0 0 88px', minWidth: '80px' }}>
              Width (mm)
              <input
                aria-label="Width (mm)"
                value={state.widthText}
                onChange={(e) => onTextChange?.({ widthText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
          <label style={{ flex: '0 0 96px', minWidth: '88px' }}>
            Justification
            <select
              aria-label="Justification"
              value={state.justification}
              onChange={(e) =>
                onTextChange?.({ justification: e.target.value as TextJustification })
              }
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
              <option value="middle">Middle</option>
            </select>
          </label>
          <label style={{ flex: '0 0 158px' }}>
            Layer preset
            <select
              aria-label="Layer preset"
              value={state.layerPreset}
              onChange={(e) => onTextChange?.({ layerPreset: e.target.value })}
            >
              <option value="NOTE">NOTE [NON-CUT]</option>
              <option value="ETCH">ETCH [ETCH-MARK]</option>
              {state.layerPreset !== 'NOTE' && state.layerPreset !== 'ETCH' && (
                <option value={state.layerPreset}>
                  {state.layerPreset} [{isEtch ? 'ETCH-MARK' : 'NON-CUT'}]
                </option>
              )}
            </select>
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={onTextApply}>
            Đặt chữ / Apply
          </button>
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Hỗ trợ đầy đủ dấu tiếng Việt UTF-8 (ă, â, đ, ê, ô, ơ, ư). Layer ETCH đánh dấu khắc laser [ETCH-MARK]; NOTE/DIM là ghi chú [NON-CUT].
        </small>
      </section>
    );
  }

  if (tool === 'dimension') {
    const state = dimensionState ?? createDefaultDimensionPanelState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="2D Dimensions">
        <div className="cad-modify-heading">
          <strong>DIMENSION · ISO-25 (mm)</strong>
          <span style={BADGE_NON_CUT_STYLE}>[NON-CUT]</span>
          <span>{state.stepHint ?? DIMENSION_STEP_HINTS[state.kind]}</span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label>
            Kind
            <select
              aria-label="Dimension kind"
              value={state.kind}
              onChange={(e) =>
                onDimensionChange?.({ kind: e.target.value as DimensionKind })
              }
            >
              <option value="linear">Linear (DLI)</option>
              <option value="aligned">Aligned (DAL)</option>
              <option value="radius">Radius (DRA)</option>
              <option value="diameter">Diameter (DDI)</option>
              <option value="angular">Angular (DAN)</option>
              <option value="ordinate">Ordinate (DOR)</option>
            </select>
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Kích thước chuẩn ISO-25 đặt trên layer DIM [NON-CUT], tự loại khỏi đường cắt laser CNC và hiển thị theo độ chính xác UNITS ({state.precision ?? 2} chữ số thập phân).
        </small>
      </section>
    );
  }

  if (tool === 'mleader') {
    const state = mleaderState ?? createDefaultMLeaderPanelState();
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Multi-Leader Callout">
        <div className="cad-modify-heading">
          <strong>MLEADER · Chú thích mũi tên</strong>
          <span style={BADGE_NON_CUT_STYLE}>[NON-CUT]</span>
          <span>
            {state.stepHint ?? 'Chọn đầu mũi tên P1 (OSNAP vào chi tiết) → điểm bẻ ngang P2 trên canvas'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <label style={{ flex: '2 1 220px' }}>
            Callout note
            <input
              aria-label="Callout note"
              value={state.note}
              onChange={(e) => onMLeaderChange?.({ note: e.target.value })}
              placeholder="Nhập ghi chú gia công UTF-8 (vd: Taro M8 × 4 lỗ)..."
              autoComplete="off"
            />
          </label>
          <label>
            Height (mm)
            <input
              aria-label="MLeader Height (mm)"
              value={state.heightText}
              onChange={(e) => onMLeaderChange?.({ heightText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Arrow size (mm)
            <input
              aria-label="Arrow size (mm)"
              value={state.arrowSizeText}
              onChange={(e) => onMLeaderChange?.({ arrowSizeText: e.target.value })}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="cad-modify-actions">
          {onMLeaderApply && (
            <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={onMLeaderApply}>
              Đặt chú thích
            </button>
          )}
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Yêu cầu ||P2 − P1|| &gt; 1e-7 mm và nội dung chú thích không rỗng. Tự động gắn nhãn [NON-CUT] trong 1 bước Undo.
        </small>
      </section>
    );
  }

  if (tool === 'hatch') {
    const state = hatchState ?? createDefaultHatchPanelState();
    const isSolid = state.pattern.trim().toUpperCase() === 'SOLID';
    return (
      <section className="cad-modify-panel cad-pattern-panel" aria-label="Region Hatch">
        <div className="cad-modify-heading">
          <strong>HATCH · Tô mặt cắt vùng kín</strong>
          <span style={BADGE_NON_CUT_STYLE}>[NON-CUT]</span>
          <span style={BADGE_OSNAP_STYLE}>OSNAP IGNORED</span>
          <span>
            {state.stepHint ?? 'Chọn đường biên kín hoặc nhấp điểm bên trong vùng kín trên canvas'}
          </span>
        </div>
        <ErrorAlert message={errorMessage} />
        <div className="cad-modify-inputs">
          <div className="acad-hatch-swatches" role="group" aria-label="Hatch pattern swatches">
            {(
              [
                { id: 'ANSI31', label: 'ANSI31' },
                { id: 'ANSI32', label: 'ANSI32' },
                { id: 'SOLID', label: 'SOLID' },
              ] as const
            ).map((swatch) => {
              const active = state.pattern.trim().toUpperCase() === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  className={`acad-hatch-swatch-btn${active ? ' is-active' : ''}`}
                  title={`Pattern ${swatch.label}`}
                  onClick={() => onHatchChange?.({ pattern: swatch.id })}
                >
                  <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
                    {swatch.id === 'SOLID' ? (
                      <rect x="2" y="2" width="22" height="16" fill="#1976d2" fillOpacity="0.28" stroke="#1565c0" strokeWidth="1" />
                    ) : swatch.id === 'ANSI31' ? (
                      <g stroke="#1565c0" strokeWidth="1.2">
                        <rect x="1" y="1" width="24" height="18" fill="#ffffff" stroke="#94a3b8" strokeWidth="1" />
                        <line x1="2" y1="10" x2="10" y2="2" />
                        <line x1="2" y1="18" x2="18" y2="2" />
                        <line x1="9" y1="18" x2="24" y2="3" />
                        <line x1="17" y1="18" x2="24" y2="11" />
                      </g>
                    ) : (
                      <g stroke="#1565c0" strokeWidth="1">
                        <rect x="1" y="1" width="24" height="18" fill="#ffffff" stroke="#94a3b8" strokeWidth="1" />
                        <line x1="2" y1="9" x2="9" y2="2" />
                        <line x1="2" y1="12" x2="12" y2="2" />
                        <line x1="4" y1="18" x2="20" y2="2" />
                        <line x1="7" y1="18" x2="23" y2="2" />
                        <line x1="15" y1="18" x2="24" y2="9" />
                        <line x1="18" y1="18" x2="24" y2="12" />
                      </g>
                    )}
                  </svg>
                  <span>{swatch.label}</span>
                </button>
              );
            })}
          </div>
          <label>
            Pattern
            <select
              aria-label="Hatch pattern"
              value={state.pattern}
              onChange={(e) => onHatchChange?.({ pattern: e.target.value })}
            >
              <option value="ANSI31">ANSI31 (45°)</option>
              <option value="ANSI32">ANSI32 (Steel Double)</option>
              <option value="SOLID">SOLID (Fill)</option>
            </select>
          </label>
          <label>
            Scale
            <input
              aria-label="Hatch scale"
              value={state.scaleText}
              disabled={isSolid}
              onChange={(e) => onHatchChange?.({ scaleText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label>
            Angle (deg)
            <input
              aria-label="Hatch angle (deg)"
              value={state.angleText}
              disabled={isSolid}
              onChange={(e) => onHatchChange?.({ angleText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Island detection"
              checked={state.detectIslands}
              onChange={(e) => onHatchChange?.({ detectIslands: e.target.checked })}
            />
            Island detection
          </label>
        </div>
        <div className="cad-modify-actions">
          {onHatchApply && (
            <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={onHatchApply}>
              Áp dụng Hatch
            </button>
          )}
          <button type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
        <small>
          Tự động phát hiện và trừ các lỗ tròn, rãnh Slot và biên kín bên trong khi bật Island detection. Nét Hatch không bắt dính OSNAP và không xuất đường cắt CNC.
        </small>
      </section>
    );
  }

  return null;
}

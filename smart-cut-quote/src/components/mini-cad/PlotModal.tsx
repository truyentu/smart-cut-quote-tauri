/**
 * Strictly Read-Only Vector Plot Preview & PDF Export Modal (PLOT / Ctrl+P / EXPORTPDF)
 * Contract #27: F-PLOT-EXPORTPDF (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 * AutoCAD 2026 UI Parity: UI-22 (Plot - Model Dialog Box)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnyCadEntity, CadAuxDocument } from './cadEntities';
import type { LayerDocument } from './layerDocument';
import {
  composePlotSheet,
  renderPlotSheetToPdfBytes,
  type PlotAreaMode,
  type PlotColorStyle,
  type PlotOrientation,
  type PlotPaperSize,
  type PlotScaleOption,
  type PlotSheetModel,
  type PlotSheetOptions,
} from './plotPdfComposer';
import { CadIcon } from './CadIcons';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../../services/webGuestMode';

export interface PlotModalProps {
  entities: readonly AnyCadEntity[];
  layerDoc: LayerDocument;
  auxDoc: CadAuxDocument;
  drawingTitle?: string;
  initialOptions?: Partial<PlotSheetOptions>;
  onExportPdf?: (bytes: Uint8Array, filename: string, sheet: PlotSheetModel) => void | Promise<void>;
  onClose: () => void;
}

function buildPolygonPathD(loops: readonly { x: number; y: number }[][]): string {
  const parts: string[] = [];
  for (const loop of loops) {
    if (loop.length < 3) continue;
    const coords = loop.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(3)},${p.y.toFixed(3)}`);
    parts.push(`${coords.join(' ')} Z`);
  }
  return parts.join(' ');
}

function sanitizeFilename(title: string): string {
  const slug = title
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'minicad-plot';
}

function triggerBrowserPdfDownload(bytes: Uint8Array, filename: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function PlotModal({
  entities,
  layerDoc,
  auxDoc,
  drawingTitle = 'SmartCut MiniCAD Drawing',
  initialOptions,
  onExportPdf,
  onClose,
}: PlotModalProps) {
  const guestRestricted = useWebGuestMode() !== 'none';
  const [paper, setPaper] = useState<PlotPaperSize>(initialOptions?.paper ?? 'A4');
  const [orientation, setOrientation] = useState<PlotOrientation>(
    initialOptions?.orientation ?? 'landscape'
  );
  const [area, setArea] = useState<PlotAreaMode>(initialOptions?.area ?? 'extents');
  const [windowMinX, setWindowMinX] = useState<string>(
    String(initialOptions?.windowMin?.x ?? 0)
  );
  const [windowMinY, setWindowMinY] = useState<string>(
    String(initialOptions?.windowMin?.y ?? 0)
  );
  const [windowMaxX, setWindowMaxX] = useState<string>(
    String(initialOptions?.windowMax?.x ?? 200)
  );
  const [windowMaxY, setWindowMaxY] = useState<string>(
    String(initialOptions?.windowMax?.y ?? 150)
  );
  const [scale, setScale] = useState<PlotScaleOption>(initialOptions?.scale ?? 'fit');
  const [style, setStyle] = useState<PlotColorStyle>(initialOptions?.style ?? 'monochrome');
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>('select,input,button')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const previewResult = useMemo<{ sheet: PlotSheetModel | null; error: string | null }>(() => {
    try {
      const opts: PlotSheetOptions = {
        paper,
        orientation,
        area,
        scale,
        style,
        title: drawingTitle,
      };
      if (area === 'window') {
        opts.windowMin = { x: Number(windowMinX), y: Number(windowMinY) };
        opts.windowMax = { x: Number(windowMaxX), y: Number(windowMaxY) };
      }
      const sheet = composePlotSheet(entities, layerDoc, auxDoc, opts);
      return { sheet, error: null };
    } catch (cause) {
      return {
        sheet: null,
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [
    entities,
    layerDoc,
    auxDoc,
    drawingTitle,
    paper,
    orientation,
    area,
    windowMinX,
    windowMinY,
    windowMaxX,
    windowMaxY,
    scale,
    style,
  ]);

  async function handleExportPdf() {
    if (isWebGuestRestricted()) {
      onClose();
      openWebAuthModal({ initialTab: 'register', reason: 'minicad_export' });
      return;
    }
    if (!previewResult.sheet) return;
    try {
      setExportError(null);
      const bytes = renderPlotSheetToPdfBytes(previewResult.sheet);
      const filename = `${sanitizeFilename(drawingTitle)}-${paper}-${orientation}.pdf`;
      if (onExportPdf) {
        await onExportPdf(bytes, filename, previewResult.sheet);
      } else {
        triggerBrowserPdfDownload(bytes, filename);
      }
      setExportStatus(`Đã xuất PDF vector "${filename}" (${bytes.byteLength} bytes).`);
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const activeError = exportError ?? previewResult.error;
  const sheet = previewResult.sheet;

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog acad-dialog acad-plot-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Plot / Export PDF"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'Tab' || !dialogRef.current) return;
          const controls = [
            ...dialogRef.current.querySelectorAll<HTMLElement>('input,button,select'),
          ].filter((el) => !('disabled' in el && (el as HTMLButtonElement).disabled));
          if (!controls.length) return;
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <header className="acad-dialog-titlebar">
          <CadIcon name="plot" size={15} />
          <h2>Plot - Model</h2>
          <span className="acad-dialog-badge">Vector PDF · Read-Only</span>
        </header>

        <div className="acad-plot-layout">
          <div className="acad-plot-controls-col">
            <fieldset className="acad-groupbox">
              <legend>Printer/plotter &amp; Paper size</legend>
              <div className="acad-plot-plotter-row">
                <span className="acad-plot-plotter-name">SmartCut Vector PDF.pc3</span>
                {sheet && (
                  <span className="acad-plot-dim-badge">
                    {sheet.paperWidthMm} × {sheet.paperHeightMm} mm
                  </span>
                )}
              </div>
              <label className="acad-units-field">
                <span>Paper size:</span>
                <select
                  aria-label="Paper Size"
                  value={paper}
                  onChange={(event) => {
                    setPaper(event.target.value as PlotPaperSize);
                    setExportStatus(null);
                  }}
                >
                  <option value="A4">ISO A4 (297.00 × 210.00 MM)</option>
                  <option value="A3">ISO A3 (420.00 × 297.00 MM)</option>
                </select>
              </label>
            </fieldset>

            <div className="acad-plot-mid-2col">
              <fieldset className="acad-groupbox">
                <legend>Plot area</legend>
                <label className="acad-units-field">
                  <span>What to plot:</span>
                  <select
                    aria-label="Plot Area"
                    value={area}
                    onChange={(event) => {
                      setArea(event.target.value as PlotAreaMode);
                      setExportStatus(null);
                    }}
                  >
                    <option value="extents">Extents</option>
                    <option value="window">Window</option>
                  </select>
                </label>

                {area === 'window' && (
                  <div className="acad-plot-window-grid">
                    <label className="acad-units-field">
                      <span>Min X</span>
                      <input
                        type="text"
                        aria-label="Window Min X"
                        value={windowMinX}
                        onChange={(event) => setWindowMinX(event.target.value)}
                      />
                    </label>
                    <label className="acad-units-field">
                      <span>Min Y</span>
                      <input
                        type="text"
                        aria-label="Window Min Y"
                        value={windowMinY}
                        onChange={(event) => setWindowMinY(event.target.value)}
                      />
                    </label>
                    <label className="acad-units-field">
                      <span>Max X</span>
                      <input
                        type="text"
                        aria-label="Window Max X"
                        value={windowMaxX}
                        onChange={(event) => setWindowMaxX(event.target.value)}
                      />
                    </label>
                    <label className="acad-units-field">
                      <span>Max Y</span>
                      <input
                        type="text"
                        aria-label="Window Max Y"
                        value={windowMaxY}
                        onChange={(event) => setWindowMaxY(event.target.value)}
                      />
                    </label>
                  </div>
                )}
              </fieldset>

              <fieldset className="acad-groupbox">
                <legend>Plot scale</legend>
                <label className="acad-units-field">
                  <span>Scale:</span>
                  <select
                    aria-label="Plot Scale"
                    value={scale}
                    onChange={(event) => {
                      setScale(event.target.value as PlotScaleOption);
                      setExportStatus(null);
                    }}
                  >
                    <option value="fit">Fit to Paper</option>
                    <option value="1:1">1:1 (Exact)</option>
                    <option value="1:2">1:2</option>
                    <option value="2:1">2:1</option>
                  </select>
                </label>
                {sheet && (
                  <span className="acad-micro-hint">
                    Tỉ lệ hiệu dụng: {sheet.effectiveScale.toFixed(4)}×
                  </span>
                )}
              </fieldset>
            </div>

            <div className="acad-plot-mid-2col">
              <fieldset className="acad-groupbox">
                <legend>Plot style table</legend>
                <label className="acad-units-field">
                  <span>Pen assignments:</span>
                  <select
                    aria-label="Plot Style"
                    value={style}
                    onChange={(event) => {
                      setStyle(event.target.value as PlotColorStyle);
                      setExportStatus(null);
                    }}
                  >
                    <option value="monochrome">monochrome.ctb (Black lines)</option>
                    <option value="layerColors">acad.ctb (Layer Colors)</option>
                  </select>
                </label>
              </fieldset>

              <fieldset className="acad-groupbox">
                <legend>Drawing orientation</legend>
                <div className="acad-plot-orient-row">
                  <label className="acad-units-field" style={{ flex: 1 }}>
                    <span>Orientation:</span>
                    <select
                      aria-label="Orientation"
                      value={orientation}
                      onChange={(event) => {
                        setOrientation(event.target.value as PlotOrientation);
                        setExportStatus(null);
                      }}
                    >
                      <option value="landscape">Landscape</option>
                      <option value="portrait">Portrait</option>
                    </select>
                  </label>
                  <div
                    className={`acad-orient-sheet-icon is-${orientation}`}
                    aria-hidden="true"
                    title={orientation === 'landscape' ? 'Landscape' : 'Portrait'}
                  >
                    <span>A</span>
                  </div>
                </div>
              </fieldset>
            </div>
          </div>

          <div className="acad-plot-preview-col">
            <div className="acad-pane-header">
              <span>
                Plot Preview — {paper} {orientation === 'landscape' ? 'Landscape' : 'Portrait'}
              </span>
              {sheet && <span>{sheet.entityCount} obj</span>}
            </div>
            <div className="acad-plot-preview-stage">
              {sheet ? (
                <svg
                  data-testid="plot-svg-preview"
                  viewBox={`0 0 ${sheet.paperWidthMm} ${sheet.paperHeightMm}`}
                  role="img"
                  aria-label={`Plot preview ${sheet.paper} ${sheet.orientation}`}
                  className="acad-plot-sheet-svg"
                >
                  <rect
                    x={0}
                    y={0}
                    width={sheet.paperWidthMm}
                    height={sheet.paperHeightMm}
                    fill="#ffffff"
                  />

                  {sheet.polygons.map((poly, idx) => (
                    <path
                      key={`poly-${idx}`}
                      d={buildPolygonPathD(poly.loops)}
                      fill={poly.fillColor}
                      fillOpacity={poly.fillOpacity}
                      fillRule="evenodd"
                      stroke="none"
                    />
                  ))}

                  {sheet.polylines.map((pl, idx) => {
                    const ptsAttr = pl.points
                      .map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`)
                      .join(' ');
                    const strokeProps = {
                      fill: 'none',
                      stroke: pl.strokeColor,
                      strokeWidth: Math.max(0.2, pl.lineWidthMm),
                      strokeDasharray: pl.dashed ? '3 2' : undefined,
                    };
                    return pl.closed ? (
                      <polygon key={`pl-${idx}`} points={ptsAttr} {...strokeProps} />
                    ) : (
                      <polyline key={`pl-${idx}`} points={ptsAttr} {...strokeProps} />
                    );
                  })}

                  {sheet.texts.map((t, idx) => (
                    <text
                      key={`txt-${idx}`}
                      x={t.x}
                      y={t.y}
                      fill={t.color}
                      fontSize={t.fontSizeMm}
                      fontFamily="sans-serif"
                      textAnchor={
                        t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start'
                      }
                      transform={
                        Math.abs(t.rotationDeg) > 1e-4
                          ? `rotate(${(-t.rotationDeg).toFixed(3)} ${t.x.toFixed(3)} ${t.y.toFixed(3)})`
                          : undefined
                      }
                    >
                      {t.text}
                    </text>
                  ))}
                </svg>
              ) : (
                <span className="acad-tree-empty">
                  Không thể tạo bản xem trước với thông số hiện tại.
                </span>
              )}
            </div>
            <div className="acad-plot-preview-foot">
              Chế độ chỉ đọc (Read-only) — Không thay đổi hình học, DIRTY hay Undo/Redo.
            </div>
          </div>
        </div>

        {activeError && (
          <p role="alert" className="acad-dialog-error">
            {activeError}
          </p>
        )}

        {exportStatus && !activeError && (
          <p role="status" className="acad-dialog-notice">
            {exportStatus}
          </p>
        )}

        <footer className="acad-dialog-footer">
          <button
            type="button"
            className="acad-btn-primary"
            disabled={!sheet}
            onClick={handleExportPdf}
          >
            {guestRestricted ? '🔒 Export PDF (Đăng ký)' : 'Export PDF'}
          </button>
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </footer>
      </section>
    </div>
  );
}

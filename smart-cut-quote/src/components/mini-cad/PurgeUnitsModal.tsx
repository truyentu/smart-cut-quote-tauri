/**
 * Dual-Tab Modal Dialog for Safe Drawing PURGE (PU) & Drawing UNITS (UN / Inch -> mm ×25.4)
 * Contract #26: F-PURGE-UNITS (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 * AutoCAD 2026 UI Parity: UI-20 (Purge Dialog) & UI-21 (Drawing Units Dialog)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CADEntity } from '../../lib/dxf-editor/types';
import type { CadAuxDocument, UnitsConfig } from './cadEntities';
import type { LayerDocument } from './layerDocument';
import {
  applyPurgeSelection,
  auditPurgeableItems,
  type ApplyPurgeResult,
} from './purgeUnitsEngine';
import { CadIcon } from './CadIcons';

export interface PurgeUnitsModalProps {
  initialTab?: 'purge' | 'units';
  entities: Map<string, CADEntity>;
  layerDoc: LayerDocument;
  auxDoc: CadAuxDocument;
  onPurge: (
    result: ApplyPurgeResult,
    selection: { layerIds: string[]; blockNames: string[] }
  ) => void;
  onUpdateUnits: (units: UnitsConfig) => void;
  onConvertInchToMm: () => void | Promise<void>;
  onClose: () => void;
}

export function PurgeUnitsModal({
  initialTab = 'purge',
  entities,
  layerDoc,
  auxDoc,
  onPurge,
  onUpdateUnits,
  onConvertInchToMm,
  onClose,
}: PurgeUnitsModalProps) {
  const [activeTab, setActiveTab] = useState<'purge' | 'units'>(initialTab);
  const [purgeView, setPurgeView] = useState<'purgeable' | 'nonPurgeable'>('purgeable');

  const audit = useMemo(
    () => auditPurgeableItems(entities, layerDoc, auxDoc),
    [entities, layerDoc, auxDoc]
  );

  const [checkedLayers, setCheckedLayers] = useState<string[]>(() =>
    audit.purgeableLayers.map((l) => l.id)
  );
  const [checkedBlocks, setCheckedBlocks] = useState<string[]>(() =>
    audit.purgeableBlocks.map((b) => b.name)
  );

  const [unit, setUnit] = useState<UnitsConfig['unit']>(auxDoc.units.unit);
  const [precision, setPrecision] = useState<UnitsConfig['precision']>(auxDoc.units.precision);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setCheckedLayers(audit.purgeableLayers.map((l) => l.id));
    setCheckedBlocks(audit.purgeableBlocks.map((b) => b.name));
  }, [audit]);

  useEffect(() => {
    setUnit(auxDoc.units.unit);
    setPrecision(auxDoc.units.precision);
  }, [auxDoc.units.unit, auxDoc.units.precision]);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>('button,input,select')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const totalChecked = checkedLayers.length + checkedBlocks.length;

  const sampleLinear = useMemo(() => {
    const suffix = unit === 'inch' ? '"' : unit === 'mm' ? ' mm' : '';
    const x = (150).toFixed(precision);
    const y = (80.5).toFixed(precision);
    const z = (0).toFixed(precision);
    const dist = (120).toFixed(precision);
    return {
      coord: `${x}${suffix}, ${y}${suffix}, ${z}${suffix}`,
      polar: `${dist}${suffix} < 45.00°`,
    };
  }, [unit, precision]);

  function toggleLayer(id: string) {
    setCheckedLayers((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setError(null);
  }

  function toggleBlock(name: string) {
    setCheckedBlocks((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
    setError(null);
  }

  function handlePurgeChecked() {
    try {
      const result = applyPurgeSelection(entities, layerDoc, auxDoc, checkedLayers, checkedBlocks);
      setError(null);
      if (result.noOp) {
        setNotice('Không có mục nào đủ điều kiện Purge (no-op).');
        return;
      }
      onPurge(result, { layerIds: result.purgedLayerIds, blockNames: result.purgedBlockNames });
      setNotice(
        `Đã Purge ${result.purgedLayerCount} Layer và ${result.purgedBlockCount} Block thừa.`
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function handleApplyUnits() {
    try {
      setError(null);
      onUpdateUnits({
        ...auxDoc.units,
        unit,
        precision,
      });
      setNotice(`Đã cập nhật cấu hình Units: ${unit}, ${precision} chữ số thập phân.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function handleConvertInch() {
    try {
      setError(null);
      await onConvertInchToMm();
      setUnit('mm');
      setNotice('Đã quy đổi toàn bộ hình học mở khóa và Block từ Inch → mm (×25.4).');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog acad-dialog acad-purge-units-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Purge & Drawing Units"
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
          <CadIcon name={activeTab === 'purge' ? 'purge' : 'units'} size={15} />
          <h2>{activeTab === 'purge' ? 'Purge' : 'Drawing Units'}</h2>
          <span className="acad-dialog-badge">
            {activeTab === 'purge'
              ? `${audit.totalPurgeableCount} purgeable`
              : `${unit} · ${precision} dec`}
          </span>
        </header>

        <div
          role="tablist"
          aria-label="Purge and Units tabs"
          className="acad-dialog-tabbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'purge'}
            className={`acad-dialog-tab${activeTab === 'purge' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveTab('purge');
              setError(null);
            }}
          >
            Purge (PU)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'units'}
            className={`acad-dialog-tab${activeTab === 'units' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveTab('units');
              setError(null);
            }}
          >
            Units (UN)
          </button>
        </div>

        {activeTab === 'purge' && (
          <div
            role="tabpanel"
            aria-label="Purge (PU)"
            className="acad-purge-body"
          >
            <div className="acad-purge-segmented">
              <button
                type="button"
                className={`acad-seg-btn${purgeView === 'purgeable' ? ' is-active' : ''}`}
                onClick={() => setPurgeView('purgeable')}
              >
                Purgeable Items ({audit.totalPurgeableCount})
              </button>
              <button
                type="button"
                className={`acad-seg-btn${purgeView === 'nonPurgeable' ? ' is-active' : ''}`}
                onClick={() => setPurgeView('nonPurgeable')}
              >
                Find Non-Purgeable Items ({audit.protectedItems.length})
              </button>
            </div>

            {purgeView === 'purgeable' ? (
              <div className="acad-purge-split">
                <div className="acad-purge-tree-pane">
                  <div className="acad-pane-header">Named Items Not Used</div>
                  <div className="acad-purge-tree">
                    <div className="acad-tree-root">
                      <CadIcon name="purge" size={13} />
                      <strong>All items</strong>
                    </div>

                    <div className="acad-tree-branch">
                      <div className="acad-tree-branch-title">
                        <CadIcon name="layers" size={13} />
                        <span>Layers ({audit.purgeableLayers.length})</span>
                      </div>
                      {audit.purgeableLayers.length === 0 ? (
                        <div className="acad-tree-empty">Không có Layer thừa.</div>
                      ) : (
                        audit.purgeableLayers.map((layer) => (
                          <label key={layer.id} className="acad-tree-leaf">
                            <input
                              type="checkbox"
                              checked={checkedLayers.includes(layer.id)}
                              onChange={() => toggleLayer(layer.id)}
                            />
                            <span
                              aria-hidden="true"
                              className="acad-tree-swatch"
                              style={{ background: layer.color }}
                            />
                            <span>Layer: {layer.name}</span>
                          </label>
                        ))
                      )}
                    </div>

                    <div className="acad-tree-branch">
                      <div className="acad-tree-branch-title">
                        <CadIcon name="block" size={13} />
                        <span>Blocks ({audit.purgeableBlocks.length})</span>
                      </div>
                      {audit.purgeableBlocks.length === 0 ? (
                        <div className="acad-tree-empty">Không có Block thừa.</div>
                      ) : (
                        audit.purgeableBlocks.map((block) => (
                          <label key={block.name} className="acad-tree-leaf">
                            <input
                              type="checkbox"
                              checked={checkedBlocks.includes(block.name)}
                              onChange={() => toggleBlock(block.name)}
                            />
                            <span>
                              Block: {block.name} ({block.entityCount} đối tượng)
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="acad-purge-side-pane">
                  <div className="acad-purge-preview-card">
                    <div className="acad-pane-header">Preview &amp; Audit</div>
                    <div className="acad-purge-preview-body">
                      {audit.totalPurgeableCount === 0 ? (
                        <p className="acad-audit-clean">
                          ✓ Bản vẽ đã sạch — không có Layer hoặc Block thừa để Purge.
                        </p>
                      ) : (
                        <p className="acad-dialog-lead">
                          Sẵn sàng dọn dẹp <strong>{checkedLayers.length}</strong> Layer và{' '}
                          <strong>{checkedBlocks.length}</strong> Block không còn tham chiếu trong 1 bước Undo nguyên tử.
                        </p>
                      )}
                    </div>
                  </div>

                  <fieldset className="acad-groupbox">
                    <legend>Options</legend>
                    <ul className="acad-options-summary">
                      <li>✓ Protect Layer 0, Current layer &amp; in-use definitions</li>
                      <li>✓ Protect layers referenced inside active Blocks</li>
                      <li>✓ Single atomic Undo / Redo transaction</li>
                    </ul>
                  </fieldset>
                </div>
              </div>
            ) : (
              <div className="acad-purge-protected-pane">
                <div className="acad-pane-header">
                  Named Items in Use — Possible Reasons ({audit.protectedItems.length})
                </div>
                <ul className="acad-protected-list">
                  {audit.protectedItems.map((item) => (
                    <li key={`${item.kind}:${item.id}`}>
                      <span className="acad-protected-tag">{item.kind.toUpperCase()}</span>
                      <strong>{item.name}</strong>
                      <span className="acad-protected-reason">— {item.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {activeTab === 'units' && (
          <div
            role="tabpanel"
            aria-label="Units (UN)"
            className="acad-units-body"
          >
            <div className="acad-units-2col">
              <fieldset className="acad-groupbox">
                <legend>Length</legend>
                <div className="acad-units-stack">
                  <div className="acad-units-field">
                    <span>Type:</span>
                    <div className="acad-readonly-box">Decimal (CNC Metric/Imperial)</div>
                  </div>
                  <label className="acad-units-field">
                    <span>Precision:</span>
                    <select
                      aria-label="Precision"
                      value={precision}
                      onChange={(event) => {
                        setPrecision(Number(event.target.value) as UnitsConfig['precision']);
                        setError(null);
                      }}
                    >
                      <option value={0}>0 (0)</option>
                      <option value={1}>1 (0.0)</option>
                      <option value={2}>2 (0.00)</option>
                      <option value={3}>3 (0.000)</option>
                      <option value={4}>4 (0.0000)</option>
                    </select>
                  </label>
                </div>
              </fieldset>

              <fieldset className="acad-groupbox">
                <legend>Angle</legend>
                <div className="acad-units-stack">
                  <div className="acad-units-field">
                    <span>Type:</span>
                    <div className="acad-readonly-box">Decimal Degrees</div>
                  </div>
                  <div className="acad-units-field">
                    <span>Precision:</span>
                    <div className="acad-readonly-box">0.00° (CCW positive)</div>
                  </div>
                </div>
              </fieldset>
            </div>

            <fieldset className="acad-groupbox">
              <legend>Insertion scale</legend>
              <label className="acad-units-field">
                <span>Units to scale inserted content:</span>
                <select
                  aria-label="Units"
                  value={unit}
                  onChange={(event) => {
                    setUnit(event.target.value as UnitsConfig['unit']);
                    setError(null);
                  }}
                >
                  <option value="mm">Millimeters (mm)</option>
                  <option value="inch">Inches (inch)</option>
                  <option value="unitless">Unitless</option>
                </select>
              </label>
            </fieldset>

            <fieldset className="acad-groupbox">
              <legend>Sample Output</legend>
              <div className="acad-units-sample">
                <div>{sampleLinear.coord}</div>
                <div>{sampleLinear.polar}</div>
              </div>
            </fieldset>

            <fieldset className="acad-groupbox acad-units-convert-box">
              <legend>CNC Imperial → Metric Converter</legend>
              <p className="acad-dialog-lead">
                Quy đổi bản vẽ hệ Anh (Imperial DXF) sang hệ Mét trong 1 bước Undo nguyên tử:
                phóng đại toàn bộ đối tượng mở khóa và định nghĩa Block theo hệ số chính xác ×25.4.
              </p>
              <button
                type="button"
                className="acad-btn-convert"
                onClick={handleConvertInch}
              >
                Convert Inch → mm (×25.4)
              </button>
            </fieldset>
          </div>
        )}

        {error && (
          <p role="alert" className="acad-dialog-error">
            {error}
          </p>
        )}

        {notice && !error && (
          <p role="status" className="acad-dialog-notice">
            {notice}
          </p>
        )}

        <footer className="acad-dialog-footer">
          {activeTab === 'purge' ? (
            <button
              type="button"
              className="acad-btn-primary"
              disabled={totalChecked === 0}
              onClick={handlePurgeChecked}
            >
              Purge Checked
            </button>
          ) : (
            <button
              type="button"
              className="acad-btn-primary"
              onClick={handleApplyUnits}
            >
              Apply Units
            </button>
          )}
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </footer>
      </section>
    </div>
  );
}

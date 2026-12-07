/**
 * Dual-Tab Modal Dialog for Block Definition (BLOCK / B) & Blocks Palette Insert (INSERT / I)
 * Contract #25: F-BLOCK-INSERT-EXPLODE (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 * AutoCAD 2026 UI Parity: UI-18 (Block Definition) & UI-19 (Dark Blocks Palette)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Point2D } from '../../lib/dxf-editor/types';
import type { AnyCadEntity, BlockDefinition, InsertCadEntity } from './cadEntities';
import {
  computeEntityBoundingBox,
  createBlockInsert,
  defineBlock,
  type BlockDefineMode,
  type DefineBlockResult,
} from './blockEngine';
import { CadIcon } from './CadIcons';

export interface BlockDialogProps {
  initialTab?: 'define' | 'insert';
  blocks: ReadonlyMap<string, BlockDefinition>;
  selectedEntities: readonly AnyCadEntity[];
  defaultLayer: string;
  defaultColor: string;
  defaultLineType?: string;
  defaultLineWeight?: string;
  initialBasePoint?: Point2D;
  onDefineBlock: (result: DefineBlockResult) => void;
  onInsertBlock: (insert: InsertCadEntity) => void;
  onClose: () => void;
}

function parseFiniteNumber(raw: string, label: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} không được để trống.`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    throw new Error(`${label} phải là số hữu hạn.`);
  }
  return value;
}

function BlockGeometryThumbnail({
  entities,
  blocks,
  size = 64,
}: {
  entities: readonly AnyCadEntity[];
  blocks: ReadonlyMap<string, BlockDefinition>;
  size?: number;
}) {
  const preview = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const ent of entities) {
      const box = computeEntityBoundingBox(ent, blocks);
      if (!box) continue;
      if (box.minX < minX) minX = box.minX;
      if (box.minY < minY) minY = box.minY;
      if (box.maxX > maxX) maxX = box.maxX;
      if (box.maxY > maxY) maxY = box.maxY;
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      return null;
    }

    const w = Math.max(1e-3, maxX - minX);
    const h = Math.max(1e-3, maxY - minY);
    const pad = Math.max(w, h) * 0.16;
    const vbW = w + pad * 2;
    const vbH = h + pad * 2;
    const strokeW = Math.max(vbW, vbH) * 0.032;

    return {
      minX: minX - pad,
      minY: minY - pad,
      maxY: maxY + pad,
      vbW,
      vbH,
      strokeW,
    };
  }, [entities, blocks]);

  if (!preview || entities.length === 0) {
    return (
      <div className="acad-block-thumb-empty" style={{ width: size, height: size }}>
        <CadIcon name="block" size={22} />
      </div>
    );
  }

  const flipY = (y: number) => preview.maxY - (y - preview.minY);

  return (
    <svg
      className="acad-block-thumb-svg"
      width={size}
      height={size}
      viewBox={`${preview.minX} ${preview.minY} ${preview.vbW} ${preview.vbH}`}
      aria-hidden="true"
    >
      {entities.slice(0, 80).map((ent, idx) => {
        const stroke =
          ent.color && ent.color.startsWith('#') ? ent.color : '#dce8f5';
        if (ent.type === 'LINE') {
          return (
            <line
              key={ent.id || idx}
              x1={ent.start.x}
              y1={flipY(ent.start.y)}
              x2={ent.end.x}
              y2={flipY(ent.end.y)}
              stroke={stroke}
              strokeWidth={preview.strokeW}
              strokeLinecap="round"
            />
          );
        }
        if (ent.type === 'CIRCLE') {
          return (
            <circle
              key={ent.id || idx}
              cx={ent.center.x}
              cy={flipY(ent.center.y)}
              r={Math.max(preview.strokeW, ent.radius)}
              fill="none"
              stroke={stroke}
              strokeWidth={preview.strokeW}
            />
          );
        }
        if (ent.type === 'ARC') {
          const steps = 16;
          let sweep = ent.endAngle - ent.startAngle;
          if (sweep <= 0) sweep += Math.PI * 2;
          const pts: string[] = [];
          for (let i = 0; i <= steps; i++) {
            const a = ent.startAngle + (sweep * i) / steps;
            const px = ent.center.x + Math.cos(a) * ent.radius;
            const py = ent.center.y + Math.sin(a) * ent.radius;
            pts.push(`${px.toFixed(2)},${flipY(py).toFixed(2)}`);
          }
          return (
            <polyline
              key={ent.id || idx}
              points={pts.join(' ')}
              fill="none"
              stroke={stroke}
              strokeWidth={preview.strokeW}
            />
          );
        }
        if (ent.type === 'POLYLINE' && ent.vertices.length >= 2) {
          const pts = ent.vertices
            .map((v) => `${v.x.toFixed(2)},${flipY(v.y).toFixed(2)}`)
            .join(' ');
          return ent.closed ? (
            <polygon
              key={ent.id || idx}
              points={pts}
              fill="none"
              stroke={stroke}
              strokeWidth={preview.strokeW}
            />
          ) : (
            <polyline
              key={ent.id || idx}
              points={pts}
              fill="none"
              stroke={stroke}
              strokeWidth={preview.strokeW}
            />
          );
        }
        const box = computeEntityBoundingBox(ent, blocks);
        if (box) {
          return (
            <rect
              key={ent.id || idx}
              x={box.minX}
              y={flipY(box.maxY)}
              width={Math.max(preview.strokeW, box.maxX - box.minX)}
              height={Math.max(preview.strokeW, box.maxY - box.minY)}
              fill="none"
              stroke={stroke}
              strokeWidth={preview.strokeW * 0.8}
              strokeDasharray={`${preview.strokeW * 2} ${preview.strokeW}`}
            />
          );
        }
        return null;
      })}
    </svg>
  );
}

export function BlockDialog({
  initialTab = 'define',
  blocks,
  selectedEntities,
  defaultLayer,
  defaultColor,
  defaultLineType,
  defaultLineWeight,
  initialBasePoint,
  onDefineBlock,
  onInsertBlock,
  onClose,
}: BlockDialogProps) {
  const blockList = useMemo(() => [...blocks.values()], [blocks]);

  const computedDefaultBase = useMemo<Point2D>(() => {
    if (initialBasePoint) return initialBasePoint;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const entity of selectedEntities) {
      const box = computeEntityBoundingBox(entity, blocks);
      if (!box) continue;
      if (box.minX < minX) minX = box.minX;
      if (box.minY < minY) minY = box.minY;
      if (box.maxX > maxX) maxX = box.maxX;
      if (box.maxY > maxY) maxY = box.maxY;
    }
    if (Number.isFinite(minX)) {
      return {
        x: Number(((minX + maxX) * 0.5).toFixed(3)),
        y: Number(((minY + maxY) * 0.5).toFixed(3)),
      };
    }
    return { x: 0, y: 0 };
  }, [initialBasePoint, selectedEntities, blocks]);

  const [activeTab, setActiveTab] = useState<'define' | 'insert'>(initialTab);
  const [blockName, setBlockName] = useState<string>('');
  const [baseX, setBaseX] = useState<string>(String(computedDefaultBase.x));
  const [baseY, setBaseY] = useState<string>(String(computedDefaultBase.y));
  const [defineMode, setDefineMode] = useState<BlockDefineMode>('convert');

  const [blockFilter, setBlockFilter] = useState<string>('');
  const [selectedBlockName, setSelectedBlockName] = useState<string>(
    blockList[0]?.name ?? ''
  );
  const [insertX, setInsertX] = useState<string>('0');
  const [insertY, setInsertY] = useState<string>('0');
  const [scaleText, setScaleText] = useState<string>('1');
  const [rotationText, setRotationText] = useState<string>('0');

  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement>(null);

  const filteredBlocks = useMemo(() => {
    const q = blockFilter.trim().toLowerCase();
    if (!q) return blockList;
    return blockList.filter((b) => b.name.toLowerCase().includes(q));
  }, [blockList, blockFilter]);

  useEffect(() => {
    if (!selectedBlockName && blockList.length > 0) {
      setSelectedBlockName(blockList[0].name);
    } else if (
      selectedBlockName &&
      !blockList.some((b) => b.name === selectedBlockName)
    ) {
      setSelectedBlockName(blockList[0]?.name ?? '');
    }
  }, [blockList, selectedBlockName]);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>('input,select,button')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function handleTabChange(nextTab: 'define' | 'insert') {
    setActiveTab(nextTab);
    setError(null);
  }

  function handleDefineSubmit() {
    try {
      const bx = parseFiniteNumber(baseX, 'Base Point X');
      const by = parseFiniteNumber(baseY, 'Base Point Y');
      const result = defineBlock({
        name: blockName,
        basePoint: { x: bx, y: by },
        sourceEntities: selectedEntities,
        mode: defineMode,
        existingBlocks: blocks,
        insertLayer: defaultLayer,
        insertColor: defaultColor,
        insertLineType: defaultLineType,
        insertLineWeight: defaultLineWeight,
      });
      setError(null);
      onDefineBlock(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function handleInsertSubmit() {
    try {
      if (!selectedBlockName) {
        throw new Error('Chưa có Block nào được định nghĩa để chèn.');
      }
      const x = parseFiniteNumber(insertX, 'Insert X');
      const y = parseFiniteNumber(insertY, 'Insert Y');
      const scale = parseFiniteNumber(scaleText, 'Scale');
      const rotationDeg = parseFiniteNumber(rotationText, 'Rotation (deg)');

      const insert = createBlockInsert({
        blockName: selectedBlockName,
        position: { x, y },
        scaleX: scale,
        scaleY: scale,
        rotationDeg,
        existingBlocks: blocks,
        layer: defaultLayer,
        color: defaultColor,
        lineType: defaultLineType,
        lineWeight: defaultLineWeight,
      });
      setError(null);
      onInsertBlock(insert);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog acad-dialog acad-block-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Blocks & Inserts"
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
          <CadIcon name={activeTab === 'define' ? 'block' : 'insert'} size={15} />
          <h2>{activeTab === 'define' ? 'Block Definition' : 'Blocks Palette — Current Drawing'}</h2>
          <span className="acad-dialog-badge">{blockList.length} blocks</span>
        </header>

        <div
          role="tablist"
          aria-label="Block dialog tabs"
          className="acad-dialog-tabbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'define'}
            className={`acad-dialog-tab${activeTab === 'define' ? ' is-active' : ''}`}
            onClick={() => handleTabChange('define')}
          >
            Define Block (B)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'insert'}
            className={`acad-dialog-tab${activeTab === 'insert' ? ' is-active' : ''}`}
            onClick={() => handleTabChange('insert')}
          >
            Insert Block (I)
          </button>
        </div>

        {activeTab === 'define' && (
          <div
            role="tabpanel"
            aria-label="Define Block (B)"
            className="acad-block-define-body"
          >
            <label className="acad-block-name-row">
              <span>Name:</span>
              <input
                type="text"
                aria-label="Block Name"
                placeholder="VD: FASTENER_M8"
                value={blockName}
                onChange={(event) => {
                  setBlockName(event.target.value);
                  setError(null);
                }}
              />
            </label>

            <div className="acad-block-3col">
              <fieldset className="acad-groupbox">
                <legend>Base point</legend>
                <div className="acad-block-coord-stack">
                  <label className="acad-field-row">
                    <span>X:</span>
                    <input
                      type="text"
                      aria-label="Base Point X"
                      value={baseX}
                      onChange={(event) => {
                        setBaseX(event.target.value);
                        setError(null);
                      }}
                    />
                  </label>
                  <label className="acad-field-row">
                    <span>Y:</span>
                    <input
                      type="text"
                      aria-label="Base Point Y"
                      value={baseY}
                      onChange={(event) => {
                        setBaseY(event.target.value);
                        setError(null);
                      }}
                    />
                  </label>
                  <span className="acad-micro-hint">Đơn vị tọa độ: mm (WCS)</span>
                </div>
              </fieldset>

              <fieldset className="acad-groupbox">
                <legend>Objects</legend>
                <div className="acad-radio-stack">
                  <label className="acad-check-row">
                    <input
                      type="radio"
                      name="cad-block-mode"
                      value="retain"
                      checked={defineMode === 'retain'}
                      onChange={() => setDefineMode('retain')}
                    />
                    Retain
                  </label>
                  <label className="acad-check-row">
                    <input
                      type="radio"
                      name="cad-block-mode"
                      value="convert"
                      checked={defineMode === 'convert'}
                      onChange={() => setDefineMode('convert')}
                    />
                    Convert to Block
                  </label>
                  <label className="acad-check-row">
                    <input
                      type="radio"
                      name="cad-block-mode"
                      value="delete"
                      checked={defineMode === 'delete'}
                      onChange={() => setDefineMode('delete')}
                    />
                    Delete
                  </label>
                </div>
                <p
                  className={`acad-block-sel-note${selectedEntities.length === 0 ? ' is-warn' : ''}`}
                >
                  {selectedEntities.length === 0
                    ? '⚠ Chưa chọn đối tượng nào'
                    : `${selectedEntities.length} đối tượng đang chọn`}
                </p>
              </fieldset>

              <fieldset className="acad-groupbox">
                <legend>Behavior &amp; Preview</legend>
                <div className="acad-block-preview-wrap">
                  <BlockGeometryThumbnail
                    entities={selectedEntities}
                    blocks={blocks}
                    size={58}
                  />
                  <ul className="acad-options-summary">
                    <li>✓ Scale uniformly</li>
                    <li>✓ Allow exploding (X)</li>
                    <li>✓ Block unit: mm</li>
                  </ul>
                </div>
              </fieldset>
            </div>
          </div>
        )}

        {activeTab === 'insert' && (
          <div
            role="tabpanel"
            aria-label="Insert Block (I)"
            className="acad-block-insert-body"
          >
            <div className="acad-block-palette-bar">
              <input
                type="search"
                className="acad-block-filter"
                aria-label="Filter blocks"
                placeholder="Filter current drawing blocks..."
                value={blockFilter}
                onChange={(event) => setBlockFilter(event.target.value)}
              />
              <select
                aria-label="Block Definition"
                className="acad-block-select"
                value={selectedBlockName}
                onChange={(event) => {
                  setSelectedBlockName(event.target.value);
                  setError(null);
                }}
              >
                {blockList.length === 0 ? (
                  <option value="">-- Chưa có Block trong bản vẽ --</option>
                ) : (
                  blockList.map((block) => (
                    <option key={block.name} value={block.name}>
                      {block.name} ({block.entities.length} đối tượng)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="acad-block-gallery" aria-label="Current Drawing Blocks">
              {filteredBlocks.length === 0 ? (
                <div className="acad-block-gallery-empty">
                  <CadIcon name="block" size={24} />
                  <span>
                    {blockList.length === 0
                      ? 'Chưa có Block nào trong bản vẽ. Chuyển tab Define Block (B) để tạo.'
                      : 'Không tìm thấy Block khớp bộ lọc.'}
                  </span>
                </div>
              ) : (
                filteredBlocks.map((block) => {
                  const isActive = block.name === selectedBlockName;
                  return (
                    <button
                      key={block.name}
                      type="button"
                      className={`acad-block-card${isActive ? ' is-selected' : ''}`}
                      onClick={() => {
                        setSelectedBlockName(block.name);
                        setError(null);
                      }}
                    >
                      <BlockGeometryThumbnail
                        entities={block.entities}
                        blocks={blocks}
                        size={54}
                      />
                      <span className="acad-block-card-name">{block.name}</span>
                      <span className="acad-block-card-meta">
                        {block.entities.length} obj
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <fieldset className="acad-groupbox">
              <legend>Insertion Options</legend>
              <div className="acad-block-options-grid">
                <label className="acad-field-row">
                  <span>Insert X:</span>
                  <input
                    type="text"
                    aria-label="Insert X"
                    value={insertX}
                    onChange={(event) => {
                      setInsertX(event.target.value);
                      setError(null);
                    }}
                  />
                </label>
                <label className="acad-field-row">
                  <span>Insert Y:</span>
                  <input
                    type="text"
                    aria-label="Insert Y"
                    value={insertY}
                    onChange={(event) => {
                      setInsertY(event.target.value);
                      setError(null);
                    }}
                  />
                </label>
                <label className="acad-field-row">
                  <span>Scale:</span>
                  <input
                    type="text"
                    aria-label="Scale"
                    value={scaleText}
                    onChange={(event) => {
                      setScaleText(event.target.value);
                      setError(null);
                    }}
                  />
                </label>
                <label className="acad-field-row">
                  <span>Rotation (°):</span>
                  <input
                    type="text"
                    aria-label="Rotation (deg)"
                    value={rotationText}
                    onChange={(event) => {
                      setRotationText(event.target.value);
                      setError(null);
                    }}
                  />
                </label>
              </div>
            </fieldset>
          </div>
        )}

        {error && (
          <p role="alert" className="acad-dialog-error">
            {error}
          </p>
        )}

        <footer className="acad-dialog-footer">
          {activeTab === 'define' ? (
            <button
              type="button"
              className="acad-btn-primary"
              onClick={handleDefineSubmit}
            >
              Create Block
            </button>
          ) : (
            <button
              type="button"
              className="acad-btn-primary"
              onClick={handleInsertSubmit}
            >
              Insert Block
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

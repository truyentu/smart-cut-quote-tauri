/**
 * Accessible Dark-Theme AutoCAD Quick Select Modal (`QSELECT`)
 * Contract #34: F-SELECTSIMILAR-CENTER-DIMCHAIN (CAD-WORKFLOW-COMPLETION-B01)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CADEntity } from '../../lib/dxf-editor/types';
import type { AnyCadEntity, AnyCadEntityType } from './cadEntities';
import type { LayerDocument } from './layerDocument';
import { CadIcon } from './CadIcons';
import {
  quickSelectEntities,
  type QuickSelectOperator,
  type QuickSelectProperty,
  type QuickSelectQuery,
  type QuickSelectResult,
} from './selectSimilarDimChain';

export interface QuickSelectModalProps {
  entities: ReadonlyMap<string, CADEntity | AnyCadEntity> | readonly (CADEntity | AnyCadEntity)[];
  layerDoc: LayerDocument;
  currentSelectionIds?: ReadonlySet<string> | readonly string[];
  initialQuery?: Partial<QuickSelectQuery>;
  onApplySelection: (
    selectedIds: string[],
    result: QuickSelectResult,
    query: QuickSelectQuery,
  ) => void;
  onClose: () => void;
}

const ENTITY_TYPE_OPTIONS: Array<{ value: AnyCadEntityType | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Multiple (All Entities)' },
  { value: 'CIRCLE', label: 'Circle (Đường tròn / Lỗ)' },
  { value: 'ARC', label: 'Arc (Cung tròn)' },
  { value: 'LINE', label: 'Line (Đoạn thẳng)' },
  { value: 'POLYLINE', label: 'Polyline (Đa tuyến)' },
  { value: 'ELLIPSE', label: 'Ellipse (Elip)' },
  { value: 'SPLINE', label: 'Spline (Đường cong)' },
  { value: 'TEXT', label: 'Text' },
  { value: 'MTEXT', label: 'MText' },
  { value: 'DIMENSION', label: 'Dimension' },
  { value: 'MLEADER', label: 'MLeader' },
  { value: 'HATCH', label: 'Hatch' },
  { value: 'INSERT', label: 'Block Reference (INSERT)' },
  { value: 'CENTERMARK', label: 'Centermark' },
  { value: 'CENTERLINE', label: 'Centerline' },
  { value: 'XLINE', label: 'XLine' },
  { value: 'RAY', label: 'Ray' },
];

const PROPERTY_OPTIONS: Array<{ value: QuickSelectProperty; label: string }> = [
  { value: 'diameter', label: 'Diameter (Ø, mm)' },
  { value: 'radius', label: 'Radius (R, mm)' },
  { value: 'layer', label: 'Layer' },
  { value: 'color', label: 'Color' },
  { value: 'lineType', label: 'Linetype' },
  { value: 'closed', label: 'Closed' },
];

function isNumericProperty(prop: QuickSelectProperty): boolean {
  return prop === 'radius' || prop === 'diameter';
}

export function QuickSelectModal({
  entities,
  layerDoc,
  currentSelectionIds,
  initialQuery,
  onApplySelection,
  onClose,
}: QuickSelectModalProps) {
  const [entityType, setEntityType] = useState<AnyCadEntityType | 'ALL'>(
    initialQuery?.entityType ?? 'CIRCLE',
  );
  const [property, setProperty] = useState<QuickSelectProperty>(
    initialQuery?.property ?? 'diameter',
  );
  const [operator, setOperator] = useState<QuickSelectOperator>(initialQuery?.operator ?? '=');
  const [value, setValue] = useState<string>(initialQuery?.value ?? '');
  const [selectionMode, setSelectionMode] = useState<'replace' | 'append'>(
    initialQuery?.selectionMode ?? 'replace',
  );

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>('select,input,button')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const numericProp = isNumericProperty(property);

  const query = useMemo<QuickSelectQuery>(
    () => ({
      entityType,
      property,
      operator,
      value,
      selectionMode,
      currentSelectionIds,
    }),
    [entityType, property, operator, value, selectionMode, currentSelectionIds],
  );

  const preview = useMemo(
    () => quickSelectEntities(entities, layerDoc, query),
    [entities, layerDoc, query],
  );

  const quickSuggestions = useMemo<string[]>(() => {
    const list: AnyCadEntity[] =
      entities instanceof Map ||
      typeof (entities as ReadonlyMap<string, AnyCadEntity>).values === 'function'
        ? Array.from((entities as ReadonlyMap<string, AnyCadEntity>).values())
        : Array.from(entities as readonly AnyCadEntity[]);

    const unique = new Set<string>();
    if (property === 'layer') {
      for (const layer of layerDoc.layers.values()) unique.add(layer.name);
    } else if (property === 'color') {
      unique.add('ByLayer');
      for (const e of list) if (e.color) unique.add(e.color);
    } else if (property === 'lineType') {
      for (const lt of ['ByLayer', 'Continuous', 'Dashed', 'HIDDEN', 'CENTER', 'PHANTOM']) unique.add(lt);
    } else if (property === 'diameter' || property === 'radius') {
      for (const e of list) {
        if (e.type === 'CIRCLE' || e.type === 'ARC') {
          const v = property === 'diameter' ? e.radius * 2 : e.radius;
          unique.add(Number(v.toFixed(4)).toString());
        }
      }
    } else if (property === 'closed') {
      unique.add('true');
      unique.add('false');
    }
    return Array.from(unique).slice(0, 8);
  }, [entities, layerDoc, property]);

  function handlePropertyChange(nextProp: QuickSelectProperty) {
    setProperty(nextProp);
    if (!isNumericProperty(nextProp) && (operator === '<' || operator === '>')) {
      setOperator('=');
    }
  }

  function handleSubmit() {
    onApplySelection(preview.nextSelectedIds, preview, query);
    onClose();
  }

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog cad-quick-select-dialog acad-dialog acad-qselect-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Quick Select"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'Tab' || !dialogRef.current) return;
          const controls = [
            ...dialogRef.current.querySelectorAll<HTMLElement>('select,input,button'),
          ].filter(el => !('disabled' in el && (el as HTMLButtonElement).disabled));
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
        <div className="acad-dialog-titlebar">
          <CadIcon name="qselect" size={16} />
          <h2>Quick Select</h2>
        </div>

        <div className="acad-qselect-form">
          <div className="acad-form-row">
            <span className="acad-form-label">Apply to:</span>
            <span className="acad-readonly-box">Entire drawing (visible &amp; unlocked)</span>
          </div>

          <label className="acad-form-row">
            <span className="acad-form-label">Object type:</span>
            <select
              aria-label="Entity Type"
              value={entityType}
              onChange={event => setEntityType(event.target.value as AnyCadEntityType | 'ALL')}
            >
              {ENTITY_TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="acad-form-row acad-form-row-top">
            <span className="acad-form-label">Properties:</span>
            <select
              aria-label="Property"
              size={6}
              className="acad-qselect-listbox"
              value={property}
              onChange={event => handlePropertyChange(event.target.value as QuickSelectProperty)}
            >
              {PROPERTY_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="acad-form-row">
            <span className="acad-form-label">Operator:</span>
            <select
              aria-label="Operator"
              value={operator}
              onChange={event => setOperator(event.target.value as QuickSelectOperator)}
            >
              <option value="=">= Equals</option>
              <option value="!=">!= Not Equal</option>
              {numericProp && <option value="<">&lt; Less Than</option>}
              {numericProp && <option value=">">&gt; Greater Than</option>}
              <option value="selectAll">Select All</option>
            </select>
          </label>

          <label className="acad-form-row">
            <span className="acad-form-label">Value:</span>
            <input
              type="text"
              aria-label="Value"
              disabled={operator === 'selectAll'}
              placeholder={
                property === 'diameter'
                  ? 'VD: 8.5'
                  : property === 'radius'
                    ? 'VD: 4.25'
                    : property === 'closed'
                      ? 'true hoặc false'
                      : 'Nhập giá trị lọc...'
              }
              value={value}
              onChange={event => setValue(event.target.value)}
            />
          </label>

          {operator !== 'selectAll' && quickSuggestions.length > 0 && (
            <div className="acad-qselect-chips">
              <span>Gợi ý:</span>
              {quickSuggestions.map(chip => (
                <button
                  key={chip}
                  type="button"
                  className={`acad-chip-btn ${value === chip ? 'is-active' : ''}`}
                  onClick={() => setValue(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          <fieldset className="acad-fieldset">
            <legend>How to apply:</legend>
            <div className="acad-radio-stack">
              <label className="acad-check-row">
                <input
                  type="radio"
                  name="cad-qselect-mode"
                  value="replace"
                  checked={selectionMode === 'replace'}
                  onChange={() => setSelectionMode('replace')}
                />
                Include in new selection set (Replace selection)
              </label>
              <label className="acad-check-row">
                <input
                  type="radio"
                  name="cad-qselect-mode"
                  value="append"
                  checked={selectionMode === 'append'}
                  onChange={() => setSelectionMode('append')}
                />
                Append to current selection set
              </label>
            </div>
          </fieldset>

          <output role="status" aria-live="polite" className="acad-match-banner">
            Match preview: <strong>{preview.matchedCount}</strong>{' '}
            {preview.matchedCount === 1 ? 'entity' : 'entities'}
            {selectionMode === 'append' ? ` (total after append: ${preview.nextSelectedIds.length})` : ''}
          </output>
        </div>

        <div className="acad-dialog-footer">
          <button type="button" className="acad-btn-primary" onClick={handleSubmit}>
            Apply Selection ({preview.matchedCount})
          </button>
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </div>
      </section>
    </div>
  );
}

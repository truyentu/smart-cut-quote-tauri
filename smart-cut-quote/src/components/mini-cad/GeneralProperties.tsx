import type { CADEntity } from '../../lib/dxf-editor/types';
import type { MiniCadSession } from './session';
import {
  getLayerDocument,
  rawStyle,
  resolveStyle,
  layerPalette,
  layerTypes,
  layerWeights,
  type GeneralPatch,
} from './layerDocument';
import type { LayerUi } from './layerController';

function LinetypePreview({ lineType }: { lineType: string }) {
  const upper = lineType.toUpperCase();
  const dash =
    upper === 'DASHED'
      ? '5 3'
      : upper === 'HIDDEN'
        ? '3 2.5'
        : upper === 'CENTER'
          ? '9 2.5 2 2.5'
          : upper === 'PHANTOM'
            ? '9 2 2 2 2 2'
            : undefined;
  return (
    <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden="true" className="acad-lt-preview">
      <line
        x1="1"
        y1="5"
        x2="25"
        y2="5"
        stroke="#dce4ee"
        strokeWidth="1.4"
        strokeDasharray={dash}
      />
    </svg>
  );
}

export function GeneralProperties({
  entities,
  selected,
  session,
  state,
}: {
  entities: Map<string, CADEntity>;
  selected: Set<string>;
  session: MiniCadSession;
  state: LayerUi;
}) {
  const doc = getLayerDocument(entities);
  const targets = [...selected]
    .map(id => entities.get(id))
    .filter((e): e is CADEntity => !!e);

  function value(key: keyof GeneralPatch) {
    if (state.properties?.[key] !== undefined) return state.properties[key]!;
    if (!targets.length) return key === 'layer' ? doc.current : doc.defaults[key];
    const values = targets.map(e => (key === 'layer' ? e.layer : rawStyle(e)[key]));
    return values.every(v => v === values[0]) ? values[0] : '';
  }

  const effective = targets.length === 1 ? resolveStyle(targets[0], doc).color : null;
  const activeColorVal = value('color');
  const currentLayerColor = doc.layers.get(value('layer') || doc.current)?.color ?? '#a4e7c2';
  const swatchColor =
    activeColorVal && activeColorVal !== 'ByLayer' && activeColorVal !== 'ByBlock'
      ? activeColorVal
      : currentLayerColor;
  const activeLineType = value('lineType') || 'Continuous';
  const activeWeight = Number.parseFloat(value('lineWeight') || '0.25') || 0.25;

  return (
    <section className="cad-general-properties acad-prop-section">
      <h3>
        GENERAL <span>{targets.length ? 'Selection' : 'Future defaults'}</span>
      </h3>
      <div className="acad-prop-grid">
        {(['layer', 'color', 'lineType', 'lineWeight'] as const).map(key => {
          const values =
            key === 'layer'
              ? [...doc.layers.values()].map(l => [l.id, l.name])
              : (key === 'color' ? layerPalette : key === 'lineType' ? layerTypes : layerWeights).map(
                  v => [v, v],
                );
          if (key !== 'layer') values.unshift(['ByLayer', 'ByLayer']);
          const current = value(key);
          const known = values.some(([v]) => v === current);
          const label = key === 'lineType' ? 'linetype' : key === 'lineWeight' ? 'lineweight' : key;
          const displayLabel =
            key === 'layer'
              ? 'Layer'
              : key === 'color'
                ? 'Color'
                : key === 'lineType'
                  ? 'Linetype'
                  : 'Lineweight';
          return (
            <label key={key} className="acad-prop-row">
              <span className="acad-prop-key">{displayLabel}</span>
              <span className="acad-prop-val">
                {key === 'color' && (
                  <span
                    className="acad-swatch-dot"
                    style={{ backgroundColor: swatchColor }}
                    aria-hidden="true"
                  />
                )}
                {key === 'lineType' && <LinetypePreview lineType={activeLineType} />}
                {key === 'lineWeight' && (
                  <span
                    className="acad-lw-bar"
                    style={{ height: `${Math.max(1, Math.min(4, activeWeight * 4))}px` }}
                    aria-hidden="true"
                  />
                )}
                <select
                  aria-label={'Property ' + label}
                  value={current}
                  onChange={event => session.layers.stageProperties({ [key]: event.target.value })}
                >
                  <option value="">*Mixed* · giữ nguyên</option>
                  {!known && current && (
                    <option value={current} disabled>
                      {current === 'ByBlock' ? 'ByBlock (preserved)' : current + ' (preserved)'}
                    </option>
                  )}
                  {values.map(([v, text]) => (
                    <option key={v} value={v}>
                      {text}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          );
        })}
      </div>

      <div className="acad-prop-meta">
        <span>
          Raw: <code>{targets.length === 1 ? targets[0].color : targets.length ? '*Mixed*' : doc.defaults.color}</code>
        </span>
        <span>
          Eff:{' '}
          <span aria-label="Effective color" className="acad-prop-eff">
            {targets.length === 1 ? (effective ?? 'ByBlock · chưa resolve') : '—'}
          </span>
        </span>
      </div>

      <div className="cad-property-actions">
        <button
          type="button"
          className="acad-btn-primary"
          aria-label="Apply properties"
          disabled={!state.properties}
          onClick={session.layers.applyGeneral}
        >
          Apply
        </button>
        <button
          type="button"
          className="acad-btn-subtle"
          aria-label="Cancel properties"
          disabled={!state.properties}
          onClick={session.layers.cancelPending}
        >
          Hủy
        </button>
      </div>
      <small>
        {targets.length
          ? 'Apply toàn bộ lựa chọn. Sửa geometry trong Advanced Properties.'
          : 'Chỉ đổi current/future defaults, không sửa đối tượng có sẵn.'}
      </small>
    </section>
  );
}

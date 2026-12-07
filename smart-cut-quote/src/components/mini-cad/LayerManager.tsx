import type { CADEntity } from '../../lib/dxf-editor/types';
import type { MiniCadSession } from './session';
import type { LayerUi } from './layerController';
import { getLayerDocument, layerPalette, layerTypes, layerWeights } from './layerDocument';
import { CadIcon } from './CadIcons';

function LinetypeBar({ lineType }: { lineType: string }) {
  const u = lineType.toUpperCase();
  const dash =
    u === 'DASHED'
      ? '5 3'
      : u === 'HIDDEN'
        ? '3 2'
        : u === 'CENTER'
          ? '8 2 2 2'
          : u === 'PHANTOM'
            ? '8 2 2 2 2 2'
            : undefined;
  return (
    <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" className="acad-lt-preview">
      <line x1="0" y1="5" x2="28" y2="5" stroke="currentColor" strokeWidth="1.4" strokeDasharray={dash} />
    </svg>
  );
}

export function LayerManager({
  entities,
  session,
  state,
}: {
  entities: Map<string, CADEntity>;
  session: MiniCadSession;
  state: LayerUi;
}) {
  const doc = getLayerDocument(entities);
  const editing = state.editing ? doc.layers.get(state.editing) : null;
  const draft = state.draft ?? editing;
  const currentLayerName = doc.layers.get(doc.current)?.name ?? '0';
  const filteredLayers = [...doc.layers.values()].filter(l =>
    l.name.toLowerCase().includes(state.filter.toLowerCase()),
  );

  return (
    <>
      {state.manager && (
        <section
          className="cad-layer-manager acad-layer-palette"
          role="dialog"
          aria-label="Layer Manager"
          inert={!!state.deleteId}
        >
          <header className="acad-lm-header">
            <div className="acad-lm-title-group">
              <CadIcon name="layers" size={16} />
              <h2>Layer Properties Manager</h2>
              <span className="acad-lm-current-pill">Current layer: {currentLayerName}</span>
            </div>
            <button
              type="button"
              className="acad-btn-subtle"
              aria-label="Close Layer Manager"
              onClick={session.layers.close}
            >
              Đóng ×
            </button>
          </header>

          <div className="cad-layer-manager-actions acad-lm-toolbar">
            <button
              type="button"
              className="acad-btn-primary"
              aria-label="New layer"
              onClick={session.layers.newLayer}
            >
              ＋ Layer mới
            </button>
            <input
              aria-label="Layer filter"
              placeholder="Search for layer…"
              value={state.filter}
              onChange={e => session.layers.filter(e.target.value)}
            />
            <label className="acad-lm-lw-check">
              <input
                type="checkbox"
                aria-label="Display lineweight"
                checked={state.displayWeight}
                onChange={e => session.layers.displayWeight(e.target.checked)}
              />
              Hiện độ dày nét
            </label>
          </div>

          <div className="cad-layer-table acad-lm-table">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '28px' }}>St</th>
                  <th>Name</th>
                  <th style={{ width: '44px', textAlign: 'center' }}>On</th>
                  <th style={{ width: '50px', textAlign: 'center' }}>Freeze</th>
                  <th style={{ width: '46px', textAlign: 'center' }}>Lock</th>
                  <th>Color</th>
                  <th>Linetype</th>
                  <th>Lineweight</th>
                  <th style={{ width: '112px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLayers.map(layer => {
                  const isCurrent = doc.current === layer.id;
                  const isEditing = state.editing === layer.id;
                  return (
                    <tr
                      key={layer.id}
                      className={`${isCurrent ? 'is-current' : ''} ${isEditing ? 'is-selected' : ''}`}
                    >
                      <td className="acad-lm-status-cell">
                        {isCurrent ? (
                          <span className="acad-lm-check" title="Current layer">
                            ✓
                          </span>
                        ) : (
                          <span className="acad-lm-sheet" aria-hidden="true">
                            ▱
                          </span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="acad-lm-name-btn"
                          aria-label={'Edit layer ' + layer.name}
                          onClick={() => session.layers.pickLayer(layer.id)}
                        >
                          {layer.name}
                          {isCurrent ? ' ✓' : ''}
                          {layer.external ? ' · xref' : ''}
                        </button>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="acad-lm-icon-toggle"
                          aria-label={'On ' + layer.name}
                          aria-pressed={layer.on}
                          onClick={() => session.layers.toggle(layer.id, 'on')}
                          title={layer.on ? 'Layer On (click to turn Off)' : 'Layer Off'}
                        >
                          <CadIcon name={layer.on ? 'layerOn' : 'layerOff'} size={15} />
                        </button>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="acad-lm-icon-toggle"
                          aria-label={'Freeze ' + layer.name}
                          aria-pressed={layer.frozen}
                          onClick={() => session.layers.toggle(layer.id, 'frozen')}
                          title={layer.frozen ? 'Frozen (click to Thaw)' : 'Thawed (click to Freeze)'}
                        >
                          <CadIcon name={layer.frozen ? 'layerFreeze' : 'layerThaw'} size={15} />
                        </button>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="acad-lm-icon-toggle"
                          aria-label={'Lock ' + layer.name}
                          aria-pressed={layer.locked}
                          onClick={() => session.layers.toggle(layer.id, 'locked')}
                          title={layer.locked ? 'Locked (click to Unlock)' : 'Unlocked (click to Lock)'}
                        >
                          <CadIcon name={layer.locked ? 'layerLock' : 'layerUnlock'} size={15} />
                        </button>
                      </td>
                      <td>
                        <span className="acad-lm-color-cell">
                          <i style={{ background: layer.color }} />
                          <span>{layer.color}</span>
                        </span>
                      </td>
                      <td>
                        <span className="acad-lm-lt-cell">
                          <LinetypeBar lineType={layer.lineType} />
                          <span>{layer.lineType}</span>
                        </span>
                      </td>
                      <td>{layer.lineWeight} mm</td>
                      <td className="acad-lm-actions-cell">
                        <button
                          type="button"
                          className="acad-btn-subtle"
                          aria-label={'Make current ' + layer.name}
                          onClick={() => session.layers.current(layer.id)}
                        >
                          Current
                        </button>
                        <button
                          type="button"
                          className="acad-btn-subtle"
                          aria-label={'Delete layer ' + layer.name}
                          onClick={() => session.layers.requestDelete(layer.id)}
                        >
                          Xóa
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {draft && (
            <form
              className="cad-layer-editor acad-lm-editor"
              onSubmit={event => {
                event.preventDefault();
                session.layers.applyLayer();
              }}
            >
              <label>
                Tên
                <input
                  aria-label="Layer name"
                  value={draft.name}
                  onChange={e => session.layers.stageLayer({ name: e.target.value })}
                />
              </label>
              {(['color', 'lineType', 'lineWeight'] as const).map((key, i) => (
                <label key={key}>
                  {['Màu', 'Nét', 'Độ dày mm'][i]}
                  <select
                    aria-label={['Layer color', 'Layer linetype', 'Layer lineweight'][i]}
                    value={draft[key]}
                    onChange={e => session.layers.stageLayer({ [key]: e.target.value })}
                  >
                    {![layerPalette, layerTypes, layerWeights][i].includes(draft[key]) && (
                      <option value={draft[key]}>{draft[key]} (preserved)</option>
                    )}
                    {[layerPalette, layerTypes, layerWeights][i].map(v => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="acad-lm-editor-btns">
                <button
                  type="submit"
                  className="acad-btn-primary"
                  aria-label="Apply layer"
                  disabled={!state.draft}
                >
                  Apply layer
                </button>
                <button
                  type="button"
                  className="acad-btn-subtle"
                  aria-label="Cancel layer"
                  onClick={session.layers.cancelPending}
                >
                  Hủy
                </button>
              </div>
            </form>
          )}

          <footer className="acad-lm-footer">
            <span>
              All: {filteredLayers.length} of {doc.layers.size} layers displayed
            </span>
            <span>On / Freeze / Lock độc lập · Apply/Hủy giữ lựa chọn</span>
          </footer>
        </section>
      )}

      {state.deleteId && (
        <div className="cad-modal-backdrop">
          <section className="cad-dialog" role="dialog" aria-modal="true" aria-label="Delete layer">
            <h2>Xóa layer {doc.layers.get(state.deleteId)?.name}?</h2>
            <p>Chỉ xóa layer trống, không current/reserved/xref.</p>
            <div>
              <button
                type="button"
                autoFocus
                aria-label="Cancel delete layer"
                onClick={session.layers.cancelPending}
              >
                Hủy
              </button>
              <button
                type="button"
                className="acad-btn-primary"
                aria-label="Confirm delete layer"
                onClick={session.layers.confirmDelete}
              >
                Xóa layer
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

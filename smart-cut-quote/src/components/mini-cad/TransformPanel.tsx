import type { CADEntity } from '../../lib/dxf-editor/types';
import type { MiniCadSession } from './session';
import type { TransformState } from './transformController';
import { effectiveEntities } from './layerDocument';
import { asAnyCadEntity } from './cadEntities';
import { formatEntityPreviewSummary } from './universalTransforms';

export function TransformPanel({
  state,
  session,
  entities,
  selected,
  onPick,
}: {
  state: TransformState;
  session: MiniCadSession;
  entities: Map<string, CADEntity>;
  selected: Set<string>;
  onPick: () => void;
}) {
  const controller = session.transform;
  function arm(target: 'base' | 'axis') {
    session.clearInputPreview(true);
    controller.armPoint(target);
    onPick();
  }
  return (
    <section className="cad-transform-panel" aria-label="Transform">
      <div className="cad-transform-scroll">
        <h2>{state.tool.toUpperCase()} · mm</h2>
        <p>Chọn đối tượng trên canvas hoặc danh sách, rồi nhập tham số.</p>
        <div className="cad-transform-selection">
          {effectiveEntities(entities)
            .filter(session.isVisible)
            .map(e => (
              <label key={e.id}>
                <input
                  type="checkbox"
                  aria-label={`Select transform ${e.id}`}
                  checked={selected.has(e.id)}
                  onChange={() => session.select([e.id], selected.has(e.id))}
                />
                {e.id.slice(0, 8)} · {e.type}
                {e.locked ? ' · locked' : ''}
              </label>
            ))}
        </div>
        <label>
          {state.tool === 'mirror' ? 'Điểm trục 1' : 'Base'} · mm
          <input
            aria-label="Transform base (mm)"
            value={state.baseText}
            placeholder="x,y"
            onChange={e => controller.edit({ baseText: e.target.value })}
          />
        </label>
        <button
          aria-label="Pick transform base"
          aria-pressed={state.pointTarget === 'base'}
          onClick={() => arm('base')}
        >
          Nhặt điểm {state.tool === 'mirror' ? 'trục 1' : 'base'}
        </button>
        {state.tool === 'mirror' ? (
          <>
            <label>
              Điểm trục 2 · mm
              <input
                aria-label="Mirror axis end (mm)"
                value={state.axisText}
                placeholder="x,y / @dx,dy / @distance<angle"
                onChange={e => controller.edit({ axisText: e.target.value })}
              />
            </label>
            <button
              aria-label="Pick mirror axis end"
              aria-pressed={state.pointTarget === 'axis'}
              onClick={() => arm('axis')}
            >
              Nhặt điểm trục 2
            </button>
            <label className="cad-transform-erase">
              <input
                type="checkbox"
                aria-label="Erase mirror source"
                checked={state.eraseSource}
                onChange={e => controller.edit({ eraseSource: e.target.checked })}
              />
              Xóa bản gốc sau Mirror (cần xác nhận)
            </label>
            <label>
              MIRRTEXT
              <select
                aria-label="MIRRTEXT mode"
                value={String(state.mirrtext)}
                onChange={e => controller.edit({ mirrtext: Number(e.target.value) === 1 ? 1 : 0 })}
              >
                <option value="0">0: Giữ chữ xuôi chiều</option>
                <option value="1">1: Lật gương chữ</option>
              </select>
            </label>
          </>
        ) : (
          <>
            {!state.referenceMode ? (
              <label>
                {state.tool === 'rotate' ? 'Góc · độ, dương = CCW' : 'Hệ số Scale đều'}
                <input
                  aria-label={state.tool === 'rotate' ? 'Rotation angle (deg)' : 'Uniform scale factor'}
                  value={state.valueText}
                  placeholder={state.tool === 'rotate' ? '90' : '2'}
                  onChange={e => controller.edit({ valueText: e.target.value })}
                />
              </label>
            ) : (
              <>
                <label>
                  {state.tool === 'rotate' ? 'Góc tham chiếu θ_ref (°)' : 'Chiều dài tham chiếu L_ref (mm)'}
                  <input
                    aria-label={state.tool === 'rotate' ? 'Reference angle (deg)' : 'Reference length (mm)'}
                    value={state.refFromText}
                    placeholder={state.tool === 'rotate' ? '30' : '80'}
                    onChange={e => controller.edit({ refFromText: e.target.value })}
                  />
                </label>
                <label>
                  {state.tool === 'rotate' ? 'Góc đích θ_new (°)' : 'Chiều dài mới L_new (mm)'}
                  <input
                    aria-label={state.tool === 'rotate' ? 'Target angle (deg)' : 'Target length (mm)'}
                    value={state.refToText}
                    placeholder={state.tool === 'rotate' ? '90' : '100'}
                    onChange={e => controller.edit({ refToText: e.target.value })}
                  />
                </label>
              </>
            )}
            <label className="cad-transform-erase">
              <input
                type="checkbox"
                aria-label="Transform reference mode"
                checked={state.referenceMode}
                onChange={e => controller.edit({ referenceMode: e.target.checked })}
              />
              Reference (R)
            </label>
            <label className="cad-transform-erase">
              <input
                type="checkbox"
                aria-label="Copy transform source"
                checked={state.copy}
                onChange={e => controller.edit({ copy: e.target.checked })}
              />
              Copy (giữ bản gốc)
            </label>
          </>
        )}
        <small>
          {state.pointTarget
            ? 'Chọn điểm trên canvas theo OSNAP hoặc nhập tọa độ ở dòng lệnh.'
            : 'Preview không đổi bản vẽ. Mỗi lần Apply ghi một bước Undo.'}
        </small>
        {state.preview && (
          <output aria-label="Transform preview geometry">
            {state.preview.map(e => (
              <p key={e.id}>
                {e.type} · {e.id.slice(0, 8)}: {formatEntityPreviewSummary(asAnyCadEntity(e))}
              </p>
            ))}
          </output>
        )}
      </div>
      <div className="cad-transform-actions">
        <button aria-label="Preview transform" onClick={controller.preview}>
          Xem trước
        </button>
        <button aria-label="Apply transform" disabled={!controller.candidate()} onClick={controller.apply}>
          Áp dụng
        </button>
        <button aria-label="Cancel transform" onClick={session.cancel}>
          Hủy
        </button>
      </div>
    </section>
  );
}

export function TransformEraseDialog({ session }: { session: MiniCadSession }) {
  return (
    <div className="cad-modal-backdrop">
      <section
        className="cad-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Mirror erase source"
        onKeyDown={e => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const buttons = e.currentTarget.querySelectorAll('button');
            (document.activeElement === buttons[0] ? buttons[1] : buttons[0]).focus();
          }
        }}
      >
        <h2>Xóa bản gốc sau Mirror?</h2>
        <p>Thay toàn bộ đối tượng đã chọn bằng bản đối xứng. Có thể Undo sau khi áp dụng.</p>
        <div>
          <button autoFocus aria-label="Back to mirror" onClick={session.transform.backFromErase}>
            Quay lại
          </button>
          <button aria-label="Confirm mirror erase" onClick={session.transform.confirmErase}>
            Xóa bản gốc và áp dụng
          </button>
        </div>
      </section>
    </div>
  );
}

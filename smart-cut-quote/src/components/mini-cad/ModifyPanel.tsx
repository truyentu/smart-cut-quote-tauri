import type { CADEntity } from '../../lib/dxf-editor/types';
import type { MiniCadSession } from './session';
import type { ModifyState } from './modifyController';
import type { LengthenMode } from './breakLengthenCurves';
import { effectiveEntities } from './layerDocument';

export function ModifyPanel({
  state,
  session,
  entities,
}: {
  state: ModifyState;
  session: MiniCadSession;
  entities: Map<string, CADEntity>;
}) {
  const choices = effectiveEntities(entities).filter(session.isVisible);
  return (
    <section className="cad-modify-panel" aria-label="Modify">
      <div className="cad-modify-heading">
        <strong>{state.effectiveTool.toUpperCase()} · mm</strong>
        <span>
          {state.effectiveTool === 'trim'
            ? 'Chọn phần cần bỏ (Quick Mode: mọi curve hiện)'
            : state.effectiveTool === 'extend'
              ? 'Chọn gần đầu cần kéo'
              : 'Khoảng cách và phía kết quả'}
        </span>
      </div>
      {state.tool !== 'offset' && (
        <div className="cad-modify-boundaries">
          <label>
            Biên{' '}
            <select
              aria-label="Boundary mode"
              value={state.mode}
              onChange={e => session.modify.setMode(e.target.value as ModifyState['mode'])}
            >
              <option value="quick">Quick · mọi curve hiện</option>
              <option value="explicit">Biên explicit</option>
            </select>
          </label>
          <label className="cad-modify-shift-toggle">
            <input
              type="checkbox"
              aria-label="Shift invert Trim/Extend"
              checked={state.shiftInvert}
              onChange={e => session.modify.edit({ shiftInvert: e.target.checked })}
            />
            Shift đảo {state.tool === 'trim' ? 'Trim → Extend' : 'Extend → Trim'}
          </label>
          {state.mode === 'explicit' && (
            <>
              <div className="cad-boundary-list">
                {choices.map(e => (
                  <label key={e.id}>
                    <input
                      type="checkbox"
                      aria-label={`${e.id} · ${e.type} boundary`}
                      checked={state.boundaryIds.includes(e.id)}
                      onChange={() => session.modify.toggleBoundary(e.id)}
                    />
                    {e.id.slice(0, 8)}
                    {e.type !== 'LINE' ? ` (${e.type})` : ''}
                    {e.locked ? ' 🔒' : ''}
                  </label>
                ))}
              </div>
              <button type="button" onClick={session.modify.acceptBoundaries}>
                Nhận bộ biên
              </button>
              <span>
                {state.boundariesAccepted ? `${state.boundaryIds.length} biên đã nhận` : 'Cần nhận bộ biên'}
              </span>
            </>
          )}
        </div>
      )}
      <div className="cad-modify-inputs">
        {state.tool === 'offset' && (
          <label>
            Khoảng cách mm
            <input
              aria-label="Offset distance (mm)"
              value={state.distanceText}
              onChange={e => session.modify.edit({ distanceText: e.target.value })}
              autoComplete="off"
            />
          </label>
        )}
        <label>
          Target
          <select
            aria-label="Modify target"
            value={state.targetId}
            onChange={e => session.modify.edit({ targetId: e.target.value })}
          >
            <option value="">Chọn trên canvas / danh sách…</option>
            {choices.map(e => (
              <option key={e.id} value={e.id}>
                {e.id.slice(0, 8)} · {e.type}
                {e.locked ? ' · locked' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          {state.tool === 'offset'
            ? 'Điểm chỉ phía'
            : state.effectiveTool === 'extend'
              ? 'Điểm gần đầu kéo'
              : 'Điểm phần cần bỏ'}
          <input
            aria-label="Modify pick (mm)"
            value={state.pickText}
            onChange={e => session.modify.edit({ pickText: e.target.value })}
            placeholder="x,y"
            autoComplete="off"
          />
        </label>
      </div>
      <div className="cad-modify-actions">
        <button type="button" onClick={() => session.modify.preview()}>
          Xem trước
        </button>
        <button type="button" disabled={!state.preview} onClick={session.modify.accept}>
          Xác nhận Modify
        </button>
        <button type="button" onClick={session.cancel}>
          Hủy Modify
        </button>
      </div>
      <small>
        {state.tool === 'offset'
          ? 'LINE/CIRCLE/ARC/POLYLINE · chọn rõ trong/ngoài hoặc hai phía; nguồn giữ nguyên.'
          : 'LINE/ARC/CIRCLE/POLYLINE · giữ Shift trên canvas để đảo nhanh Trim ↔ Extend · dung sai pick 2 mm.'}{' '}
        Xem trước không đổi bản vẽ.
      </small>
    </section>
  );
}

export function Pack2ToolPanel({
  session,
  entities,
}: {
  session: MiniCadSession;
  entities: Map<string, CADEntity>;
}) {
  const snap = session.getSnapshot();
  const choices = effectiveEntities(entities).filter(session.isVisible);

  if (snap.tool === 'fillet') {
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Fillet tool">
        <div className="cad-modify-heading">
          <strong>FILLET · mm</strong>
          <span>
            {snap.fillet.polylineMode
              ? 'Chế độ Polyline: chọn 1 POLYLINE để bo mọi góc thẳng'
              : snap.fillet.firstPick
                ? `Đã chọn đường 1 (${snap.fillet.firstPick.entityId.slice(0, 8)}) · Chọn đường 2 (Shift = R 0)`
                : 'Chọn 2 đường/cung · giữ Shift khi chọn đường 2 để ép R = 0 góc nhọn'}
          </span>
        </div>
        <div className="cad-modify-inputs">
          <label>
            Fillet radius (mm)
            <input
              aria-label="Fillet radius (mm)"
              value={snap.fillet.radiusText}
              onChange={e => session.editFillet({ radiusText: e.target.value })}
              autoComplete="off"
            />
          </label>
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Fillet Trim"
              checked={snap.fillet.trim}
              onChange={e => session.editFillet({ trim: e.target.checked })}
            />
            Trim
          </label>
        </div>
        <div className="cad-modify-actions">
          <button
            type="button"
            aria-pressed={snap.fillet.polylineMode}
            onClick={session.filletPolyline}
          >
            Polyline
          </button>
          <button type="button" onClick={session.cancel}>
            Hủy Fillet
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'chamfer') {
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Chamfer tool">
        <div className="cad-modify-heading">
          <strong>CHAMFER · mm</strong>
          <span>
            {snap.chamfer.polylineMode
              ? 'Chế độ Polyline: chọn 1 POLYLINE để vát mọi góc thẳng'
              : snap.chamfer.firstPick
                ? `Đã chọn đoạn 1 (${snap.chamfer.firstPick.entityId.slice(0, 8)}) · Chọn đoạn 2 (Shift = 0,0)`
                : 'Chọn đoạn 1 (D1) rồi đoạn 2 (D2) · giữ Shift khi chọn đoạn 2 để ép 0,0'}
          </span>
        </div>
        <div className="cad-modify-inputs">
          <label>
            Mode
            <select
              aria-label="Chamfer mode"
              value={snap.chamfer.mode}
              onChange={e =>
                session.editChamfer({ mode: e.target.value as 'distance' | 'angle' })
              }
            >
              <option value="distance">Distance (D1, D2)</option>
              <option value="angle">Angle (D1, θ°)</option>
            </select>
          </label>
          <label>
            D1 (mm)
            <input
              aria-label="Chamfer D1 (mm)"
              value={snap.chamfer.d1Text}
              onChange={e => session.editChamfer({ d1Text: e.target.value })}
              autoComplete="off"
            />
          </label>
          {snap.chamfer.mode === 'distance' ? (
            <label>
              D2 (mm)
              <input
                aria-label="Chamfer D2 (mm)"
                value={snap.chamfer.d2Text}
                onChange={e => session.editChamfer({ d2Text: e.target.value })}
                autoComplete="off"
              />
            </label>
          ) : (
            <label>
              Angle (deg)
              <input
                aria-label="Chamfer Angle (deg)"
                value={snap.chamfer.angleText}
                onChange={e => session.editChamfer({ angleText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
          <label className="cad-pack2-checkbox">
            <input
              type="checkbox"
              aria-label="Chamfer Trim"
              checked={snap.chamfer.trim}
              onChange={e => session.editChamfer({ trim: e.target.checked })}
            />
            Trim
          </label>
        </div>
        <div className="cad-modify-actions">
          <button
            type="button"
            aria-pressed={snap.chamfer.polylineMode}
            onClick={session.chamferPolyline}
          >
            Polyline
          </button>
          <button type="button" onClick={session.cancel}>
            Hủy Chamfer
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'stretch') {
    const stepText =
      snap.stretch.step === 'box1'
        ? 'Bước 1/3: Kéo hoặc chọn góc 1 cửa sổ Crossing (hoặc nhập x1,y1)'
        : snap.stretch.step === 'box2'
          ? 'Bước 1/3: Chọn góc 2 cửa sổ Crossing (hoặc nhập x2,y2)'
          : snap.stretch.step === 'base'
            ? 'Bước 2/3: Chọn điểm gốc basePoint (hoặc nhập x,y)'
            : 'Bước 3/3: Chọn điểm đích, nhập @dx,dy, <góc hoặc khoảng cách DDE (mm)';
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Stretch tool">
        <div className="cad-modify-heading">
          <strong>STRETCH · Crossing Window</strong>
          <span>{stepText}</span>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={session.cancel}>
            Hủy Stretch
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'break' || snap.tool === 'breakAtPoint') {
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Break tool">
        <div className="cad-modify-heading">
          <strong>{snap.tool === 'breakAtPoint' ? 'BREAKATPOINT · 0 mm gap' : 'BREAK · 2 điểm'}</strong>
          <span>
            {snap.tool === 'breakAtPoint'
              ? 'Chọn đối tượng rồi chọn điểm tách (0 mm)'
              : 'Chọn đối tượng tại P1 rồi chọn P2 để bỏ đoạn giữa'}
          </span>
        </div>
        <div className="cad-modify-inputs">
          <label>
            Target
            <select
              aria-label="Break target"
              value={snap.breakState.targetId}
              onChange={e => session.editBreak({ targetId: e.target.value })}
            >
              <option value="">Chọn trên canvas / danh sách…</option>
              {choices.map(e => (
                <option key={e.id} value={e.id}>
                  {e.id.slice(0, 8)} · {e.type}
                  {e.locked ? ' · locked' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            {snap.tool === 'breakAtPoint' ? 'Split point (mm)' : 'P1 (mm)'}
            <input
              aria-label={snap.tool === 'breakAtPoint' ? 'Break split point (mm)' : 'Break P1 (mm)'}
              value={snap.breakState.p1Text}
              onChange={e => session.editBreak({ p1Text: e.target.value })}
              placeholder="x,y"
              autoComplete="off"
            />
          </label>
          {snap.tool === 'break' && (
            <label>
              P2 (mm)
              <input
                aria-label="Break P2 (mm)"
                value={snap.breakState.p2Text}
                onChange={e => session.editBreak({ p2Text: e.target.value })}
                placeholder="x,y"
                autoComplete="off"
              />
            </label>
          )}
        </div>
        <div className="cad-modify-actions">
          <button
            type="button"
            aria-pressed={snap.tool === 'break'}
            onClick={() => session.start('break')}
          >
            Break (2pt)
          </button>
          <button
            type="button"
            aria-pressed={snap.tool === 'breakAtPoint'}
            onClick={() => session.start('breakAtPoint')}
          >
            Break at Point
          </button>
          <button type="button" onClick={session.applyBreakFromPanel}>
            Áp dụng Break
          </button>
          <button type="button" onClick={session.cancel}>
            Hủy Break
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'lengthen') {
    const valueLabel =
      snap.lengthen.mode === 'delta'
        ? 'Delta ΔL (mm)'
        : snap.lengthen.mode === 'percent'
          ? 'Percent (%)'
          : 'Total length (mm)';
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Lengthen tool">
        <div className="cad-modify-heading">
          <strong>LENGTHEN · mm</strong>
          <span>
            {snap.lengthen.mode === 'dynamic'
              ? snap.lengthen.pickEnd
                ? 'Chọn điểm đích mới cho đầu mút'
                : 'Chọn gần đầu mút LINE/ARC, sau đó chọn điểm đích'
              : 'Chọn gần đầu mút của LINE hoặc ARC để thay đổi độ dài'}
          </span>
        </div>
        <div className="cad-modify-inputs">
          <label>
            Mode
            <select
              aria-label="Lengthen mode"
              value={snap.lengthen.mode}
              onChange={e => session.editLengthen({ mode: e.target.value as LengthenMode })}
            >
              <option value="delta">Delta</option>
              <option value="percent">Percent</option>
              <option value="total">Total</option>
              <option value="dynamic">Dynamic</option>
            </select>
          </label>
          {snap.lengthen.mode !== 'dynamic' && (
            <label>
              {valueLabel}
              <input
                aria-label="Lengthen value"
                value={snap.lengthen.valueText}
                onChange={e => session.editLengthen({ valueText: e.target.value })}
                autoComplete="off"
              />
            </label>
          )}
          <label>
            Target
            <select
              aria-label="Lengthen target"
              value={snap.lengthen.targetId}
              onChange={e => session.editLengthen({ targetId: e.target.value })}
            >
              <option value="">Chọn trên canvas / danh sách…</option>
              {choices
                .filter(e => e.type === 'LINE' || e.type === 'ARC')
                .map(e => (
                  <option key={e.id} value={e.id}>
                    {e.id.slice(0, 8)} · {e.type}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Pick near end (mm)
            <input
              aria-label="Lengthen pick (mm)"
              value={snap.lengthen.pickText}
              onChange={e => session.editLengthen({ pickText: e.target.value })}
              placeholder="x,y"
              autoComplete="off"
            />
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={session.applyLengthenFromPanel}>
            Áp dụng Lengthen
          </button>
          <button type="button" onClick={session.cancel}>
            Hủy Lengthen
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'pedit') {
    const polys = choices.filter(e => e.type === 'POLYLINE');
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Pedit tool">
        <div className="cad-modify-heading">
          <strong>PEDIT · Polyline Close / Open</strong>
          <span>Chọn POLYLINE rồi bấm Close hoặc Open (1 Undo step)</span>
        </div>
        <div className="cad-modify-inputs">
          <label>
            Polyline
            <select
              aria-label="Pedit target"
              value={snap.pedit.targetId}
              onChange={e => session.editPedit(e.target.value)}
            >
              <option value="">Dùng lựa chọn hiện tại / chọn trên canvas…</option>
              {polys.map(e => (
                <option key={e.id} value={e.id}>
                  {e.id.slice(0, 8)} · {e.type === 'POLYLINE' && e.closed ? 'Closed' : 'Open'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={() => session.runPeditCloseOpen(true)}>
            Close
          </button>
          <button type="button" onClick={() => session.runPeditCloseOpen(false)}>
            Open
          </button>
          <button type="button" onClick={session.cancel}>
            Hủy Pedit
          </button>
        </div>
      </section>
    );
  }

  if (snap.tool === 'explode') {
    return (
      <section className="cad-modify-panel cad-pack2-panel" aria-label="Explode tool">
        <div className="cad-modify-heading">
          <strong>EXPLODE · Tách POLYLINE</strong>
          <span>Chọn một POLYLINE trên canvas để tách thành các đoạn LINE và ARC</span>
        </div>
        <div className="cad-modify-actions">
          <button type="button" onClick={session.cancel}>
            Hủy Explode
          </button>
        </div>
      </section>
    );
  }

  return null;
}

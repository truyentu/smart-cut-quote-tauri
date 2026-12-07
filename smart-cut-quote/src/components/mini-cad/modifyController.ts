import type { CADEntity, Point2D } from '../../lib/dxf-editor/types';
import { useEditorStore } from '../../lib/dxf-editor/store';
import type { ModifyGeometry, ModifyTool } from './modifyGeometry';
import { calculateExtendedCurveModify } from './breakLengthenCurves';
import { pickEntity } from './pointerSelection';
import { effectiveEntities, effectiveEntity, getLayerDocument } from './layerDocument';

export interface ModifyState {
  tool: ModifyTool;
  mode: 'quick' | 'explicit';
  boundaryIds: string[];
  boundariesAccepted: boolean;
  targetId: string;
  distanceText: string;
  pickText: string;
  shiftInvert: boolean;
  effectiveTool: ModifyTool;
  preview: ModifyGeometry | null;
}

const store = () => useEditorStore.getState();

/** Draft/candidate state only. Geometry is written exclusively through the session transaction. */
export function createModifyController(
  changed: (state: ModifyState | null) => void,
  message: (text: string) => void,
  commit: (name: string, after: Map<string, CADEntity>) => unknown,
  parse: (text: string) => Point2D | null,
  visible = (e: CADEntity) => effectiveEntity(e, getLayerDocument(store().entities)).visible,
) {
  let state: ModifyState | null = null;
  let context: Map<string, CADEntity> | null = null;
  let boundaryContext: Map<string, CADEntity> | null = null;

  const update = (patch: Partial<ModifyState>) => {
    if (state) {
      state = { ...state, ...patch };
      changed(state);
    }
  };

  function clearPreview() {
    context = null;
    if (state?.preview) update({ preview: null });
  }

  function reject(text: string) {
    clearPreview();
    message(text);
  }

  function resolveEffectiveTool(tool: ModifyTool, shiftInvert: boolean): ModifyTool {
    if (!shiftInvert || tool === 'offset') return tool;
    return tool === 'trim' ? 'extend' : 'trim';
  }

  function start(tool: ModifyTool) {
    context = null;
    boundaryContext = null;
    const selected = [...store().selectedIds];
    state = {
      tool,
      mode: 'quick',
      boundaryIds: [],
      boundariesAccepted: false,
      targetId: selected.length === 1 ? selected[0] : '',
      distanceText: '',
      pickText: '',
      shiftInvert: false,
      effectiveTool: tool,
      preview: null,
    };
    changed(state);
    message(
      `${tool.toUpperCase()}: ${
        tool === 'offset'
          ? 'Nhập khoảng cách, chọn target (LINE/CIRCLE/ARC/POLYLINE) và điểm chỉ phía.'
          : 'Quick Mode (mọi curve hiện) hoặc chọn bộ biên; chọn target và điểm phần cần bỏ/đầu cần kéo (giữ Shift đảo Trim ↔ Extend).'
      }`,
    );
  }

  function setMode(mode: ModifyState['mode']) {
    clearPreview();
    boundaryContext = null;
    update({ mode, boundaryIds: [], boundariesAccepted: false });
  }

  function toggleBoundary(id: string) {
    if (!state) return;
    const entity = store().entities.get(id);
    if (!entity || !visible(entity)) {
      reject('Biên phải là đối tượng đang hiển thị; đối tượng khóa vẫn được làm biên.');
      return;
    }
    clearPreview();
    boundaryContext = null;
    update({
      boundaryIds: state.boundaryIds.includes(id)
        ? state.boundaryIds.filter(b => b !== id)
        : [...state.boundaryIds, id],
      boundariesAccepted: false,
    });
  }

  function acceptBoundaries() {
    if (!state) return;
    clearPreview();
    if (
      !state.boundaryIds.length ||
      state.boundaryIds.some(id => {
        const e = store().entities.get(id);
        return !e || !visible(e);
      })
    ) {
      reject('Chọn ít nhất một biên hợp lệ rồi Nhận bộ biên.');
      return;
    }
    boundaryContext = store().entities;
    update({ boundariesAccepted: true });
    message('Đã nhận bộ biên; target luôn được loại khỏi phép tính biên.');
  }

  function edit(
    patch: Partial<Pick<ModifyState, 'targetId' | 'distanceText' | 'pickText' | 'shiftInvert'>>,
  ) {
    clearPreview();
    if (!state) return;
    const nextShift = patch.shiftInvert !== undefined ? patch.shiftInvert : state.shiftInvert;
    update({
      ...patch,
      effectiveTool: resolveEffectiveTool(state.tool, nextShift),
    });
  }

  function preview(shiftOverride?: boolean) {
    clearPreview();
    if (!state) return;
    try {
      const target = store().entities.get(state.targetId);
      if (!target) throw new Error('Chọn target trên canvas hoặc trong danh sách.');
      const effTarget = effectiveEntity(target, getLayerDocument(store().entities));
      if (
        !visible(target) ||
        !effTarget.visible ||
        effTarget.locked ||
        !['LINE', 'CIRCLE', 'ARC', 'POLYLINE', 'XLINE', 'RAY'].includes(target.type)
      ) {
        throw new Error('Target không hỗ trợ, bị ẩn hoặc khóa/xref.');
      }
      const pickPoint = parse(state.pickText);
      if (!pickPoint) {
        throw new Error('Điểm chọn chưa hợp lệ: nhập x,y hữu hạn trong ±1.000.000 mm.');
      }
      if (
        state.tool !== 'offset' &&
        state.mode === 'explicit' &&
        (!state.boundariesAccepted || boundaryContext !== store().entities)
      ) {
        throw new Error('Bộ biên chưa nhận hoặc document đã đổi; Nhận bộ biên lại.');
      }
      const boundaries = [...store().entities.values()].filter(
        e => visible(e) && (state!.mode === 'quick' || state!.boundaryIds.includes(e.id)),
      );
      const raw = state.distanceText.trim();
      const d = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ? Number(raw) : NaN;
      const effectiveShiftInvert = Boolean(
        typeof shiftOverride === 'boolean' ? shiftOverride || state.shiftInvert : state.shiftInvert,
      );
      const effectiveTool = resolveEffectiveTool(state.tool, effectiveShiftInvert);
      const result = calculateExtendedCurveModify(state.tool, target, boundaries, pickPoint, {
        distance: state.tool === 'offset' ? d : undefined,
        shiftInvert: effectiveShiftInvert,
      });
      context = store().entities;
      update({ preview: result, effectiveTool });
      message(
        `${effectiveTool.toUpperCase()}: Xem trước ${result.result.length} đối tượng; Xác nhận Modify để commit. Trắng: nguồn · Vàng: kết quả · Đỏ: phần bỏ.`,
      );
    } catch (cause) {
      reject(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function pick(p: Point2D, shiftOverride = false) {
    edit({ pickText: `${p.x},${p.y}` });
    preview(shiftOverride);
  }

  function canvasPoint(p: Point2D, shiftKey = false) {
    if (!state) return;
    const hit = pickEntity(effectiveEntities(store().entities).filter(visible), p, store().camera.zoom);
    if (state.tool !== 'offset' && state.mode === 'explicit' && !state.boundariesAccepted) {
      if (hit) toggleBoundary(hit);
      else reject('Chọn đối tượng làm biên rồi Nhận bộ biên.');
      return;
    }
    if (hit) edit({ targetId: hit });
    pick(p, shiftKey);
  }

  function candidate() {
    return context && context === store().entities ? state?.preview ?? null : null;
  }

  function accept() {
    if (!state?.preview) return;
    if (!candidate()) {
      reject('Document đã thay đổi; tạo lại preview trước khi xác nhận.');
      return;
    }
    const { tool, effectiveTool, targetId, preview: result } = state;
    const after = new Map(store().entities);
    if (tool !== 'offset') after.delete(targetId);
    result.result.forEach((entity, i) => {
      const id = tool === 'offset' || i > 0 ? crypto.randomUUID() : targetId;
      after.set(id, { ...entity, id });
    });
    commit(effectiveTool.toUpperCase(), after);
    if (state.boundariesAccepted) boundaryContext = store().entities;
    clearPreview();
    message(
      `${effectiveTool.toUpperCase()}: Đã xác nhận một transaction. Chọn điểm/target khác hoặc Escape kết thúc.`,
    );
  }

  return {
    start,
    setMode,
    toggleBoundary,
    acceptBoundaries,
    edit,
    preview,
    pick,
    canvasPoint,
    candidate,
    accept,
    clearPreview,
    cancel: () => {
      state = null;
      context = null;
      boundaryContext = null;
      changed(null);
    },
    active: () => state !== null,
    hasPreview: () => !!state?.preview,
  };
}

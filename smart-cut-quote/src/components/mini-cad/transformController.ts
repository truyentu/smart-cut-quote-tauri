import type { CADEntity, Point2D } from '../../lib/dxf-editor/types';
import { useEditorStore } from '../../lib/dxf-editor/store';
import type { TransformTool } from './transformGeometry';
import { effectiveEntity, getLayerDocument } from './layerDocument';
import { asAnyCadEntity, asStoreCadEntity, getCadAuxDocument } from './cadEntities';
import {
  solveRotateReferenceDeltaRad,
  solveScaleReferenceFactor,
  transformAnyEntities,
} from './universalTransforms';

export interface TransformState {
  tool: TransformTool;
  baseText: string;
  axisText: string;
  valueText: string;
  eraseSource: boolean;
  copy: boolean;
  referenceMode: boolean;
  refFromText: string;
  refToText: string;
  mirrtext: 0 | 1;
  pointTarget: 'base' | 'axis' | null;
  preview: CADEntity[] | null;
  confirming: boolean;
}

type Patch = Partial<
  Pick<
    TransformState,
    | 'baseText'
    | 'axisText'
    | 'valueText'
    | 'eraseSource'
    | 'copy'
    | 'referenceMode'
    | 'refFromText'
    | 'refToText'
    | 'mirrtext'
  >
>;

const store = () => useEditorStore.getState();
const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Draft-only controller. All writes go through one session history transaction. */
export function createTransformController(
  changed: (state: TransformState | null) => void,
  message: (text: string) => void,
  commit: (name: string, after: Map<string, CADEntity>) => unknown,
  parse: (text: string, base?: Point2D) => Point2D | null,
  finish: () => void,
  visible = (e: CADEntity) => effectiveEntity(e, getLayerDocument(store().entities)).visible,
) {
  let state: TransformState | null = null;
  let context: {
    map: Map<string, CADEntity>;
    selected: Set<string>;
    layers: ReturnType<typeof getLayerDocument>;
  } | null = null;

  const update = (patch: Partial<TransformState>) => {
    if (state) {
      state = { ...state, ...patch };
      changed(state);
    }
  };
  const valid = () =>
    !!context &&
    context.map === store().entities &&
    context.selected === store().selectedIds &&
    context.layers === getLayerDocument(store().entities);

  function clearPreview() {
    context = null;
    if (state?.preview || state?.confirming) update({ preview: null, confirming: false });
  }
  function reject(text: string) {
    clearPreview();
    message(text);
  }
  function start(tool: TransformTool) {
    context = null;
    const mirrtext = getCadAuxDocument(store().entities).units.mirrtext;
    state = {
      tool,
      baseText: '',
      axisText: '',
      valueText: '',
      eraseSource: false,
      copy: false,
      referenceMode: false,
      refFromText: '',
      refToText: '',
      mirrtext,
      pointTarget: null,
      preview: null,
      confirming: false,
    };
    changed(state);
    message(`${tool.toUpperCase()}: Chọn đối tượng, nhập tham số rồi Xem trước → Áp dụng.`);
  }
  function edit(patch: Patch) {
    if (!state || state.confirming) return;
    clearPreview();
    update({ ...patch, pointTarget: null });
  }
  function armPoint(pointTarget: 'base' | 'axis') {
    if (!state || state.confirming || (pointTarget === 'axis' && state.tool !== 'mirror')) return;
    clearPreview();
    update({ pointTarget });
    message(
      pointTarget === 'base'
        ? 'Chọn base/điểm trục 1 hoặc nhập x,y.'
        : 'Chọn điểm trục 2 hoặc nhập @dx,dy / @distance<angle từ điểm trục 1.',
    );
  }
  function pickPoint(p: Point2D) {
    if (!state?.pointTarget || state.confirming) return;
    const key = state.pointTarget === 'base' ? 'baseText' : 'axisText';
    edit({ [key]: `${p.x},${p.y}` });
  }
  function preview() {
    if (!state || state.confirming) return;
    clearPreview();
    try {
      const map = store().entities;
      const doc = getLayerDocument(map);
      const ids = [...store().selectedIds];
      if (!ids.length) throw Error('Chọn ít nhất một đối tượng trước khi Xem trước.');
      const targets = ids.map(id => map.get(id));
      if (targets.some(e => !e || !visible(e) || effectiveEntity(e, doc).locked)) {
        throw Error('Toàn bộ selection phải hiển thị, không khóa và không thuộc xref. Không sửa một phần.');
      }
      const base = parse(state.baseText);
      const axisEnd = state.tool === 'mirror' ? parse(state.axisText, base ?? undefined) : undefined;
      if (!base || (state.tool === 'mirror' && !axisEnd)) {
        throw Error('Base/trục chưa hợp lệ: nhập điểm WCS XY trong ±1.000.000 mm.');
      }

      const anyTargets = (targets as CADEntity[]).map(asAnyCadEntity);
      let result;

      if (state.tool === 'mirror') {
        result = transformAnyEntities(anyTargets, {
          tool: 'mirror',
          base,
          axisEnd: axisEnd!,
          mirrtext: state.mirrtext,
        });
      } else if (state.tool === 'rotate') {
        if (state.referenceMode) {
          const rawFrom = state.refFromText.trim();
          const rawTo = state.refToText.trim();
          const refFrom: number | Point2D | null = numeric.test(rawFrom)
            ? Number(rawFrom)
            : parse(rawFrom, base);
          const refTo: number | Point2D | null = numeric.test(rawTo)
            ? Number(rawTo)
            : parse(rawTo, base);
          if (refFrom === null || refTo === null) {
            throw Error('ROTATE Reference: nhập góc tham chiếu và góc đích hợp lệ (độ hoặc x,y).');
          }
          const angleRad = solveRotateReferenceDeltaRad(base, refFrom, refTo, { angleUnit: 'deg' });
          result = transformAnyEntities(anyTargets, {
            tool: 'rotate',
            base,
            angleRad,
          });
        } else {
          const raw = state.valueText.trim();
          const value = numeric.test(raw) ? Number(raw) : NaN;
          result = transformAnyEntities(anyTargets, {
            tool: 'rotate',
            base,
            valueDeg: value,
          });
        }
      } else {
        // scale
        if (state.referenceMode) {
          const rawFrom = state.refFromText.trim();
          const rawTo = state.refToText.trim();
          let factor: number;
          if (numeric.test(rawFrom) && numeric.test(rawTo)) {
            factor = solveScaleReferenceFactor(Number(rawFrom), Number(rawTo));
          } else {
            const pFrom = parse(rawFrom, base);
            const targetVal: number | Point2D | null = numeric.test(rawTo)
              ? Number(rawTo)
              : parse(rawTo, base);
            if (!pFrom || targetVal === null) {
              throw Error('SCALE Reference: nhập chiều dài tham chiếu L_ref và chiều dài mới L_new (> 1e-7 mm).');
            }
            factor = solveScaleReferenceFactor(base, pFrom, targetVal);
          }
          result = transformAnyEntities(anyTargets, {
            tool: 'scale',
            base,
            factor,
          });
        } else {
          const raw = state.valueText.trim();
          const value = numeric.test(raw) ? Number(raw) : NaN;
          result = transformAnyEntities(anyTargets, {
            tool: 'scale',
            base,
            factor: value,
          });
        }
      }

      if (result.noOp) {
        message('Transform không thay đổi geometry (no-op); không thêm history.');
        return;
      }
      context = { map, selected: store().selectedIds, layers: doc };
      update({ preview: result.entities.map(asStoreCadEntity), pointTarget: null });
      message(
        `${state.tool.toUpperCase()}${state.copy && state.tool !== 'mirror' ? ' (Copy)' : ''}: ${result.entities.length} đối tượng xem trước; Áp dụng để ghi một transaction.`,
      );
    } catch (cause) {
      reject(cause instanceof Error ? cause.message : String(cause));
    }
  }
  function candidate() {
    return valid() ? state?.preview ?? null : null;
  }
  function sync() {
    if (state?.preview && !valid()) {
      reject('Selection/document/layer đã đổi; tạo lại preview trước khi Áp dụng.');
    }
  }
  function commitResult() {
    const result = candidate();
    if (!state || !result) {
      reject('Preview đã đổi; Xem trước lại.');
      return;
    }
    const { tool, eraseSource, copy } = state;
    const after = new Map(store().entities);
    for (const entity of result) {
      if (tool === 'mirror' && eraseSource) after.delete(entity.id);
      const allocateNewId = tool === 'mirror' || ((tool === 'rotate' || tool === 'scale') && copy);
      const id = allocateNewId ? crypto.randomUUID() : entity.id;
      after.set(id, { ...entity, id });
    }
    // Close the confirmation before finish so session cancellation can clear the command.
    if (state.confirming) update({ confirming: false });
    commit(tool.toUpperCase(), after);
    finish();
  }
  function apply() {
    if (!state || state.confirming) return;
    if (!candidate()) {
      reject('Preview đã đổi; Xem trước lại.');
      return;
    }
    if (state.tool === 'mirror' && state.eraseSource) update({ confirming: true });
    else commitResult();
  }
  function confirmErase() {
    if (state?.confirming) commitResult();
  }
  function backFromErase() {
    if (state?.confirming) update({ confirming: false });
  }
  function submit(text: string) {
    if (!state || state.confirming) return;
    const trimmed = text.trim();
    const upper = trimmed.toUpperCase();
    if (state.pointTarget) {
      const p = parse(trimmed, state.pointTarget === 'axis' ? parse(state.baseText) ?? undefined : undefined);
      if (p) pickPoint(p);
      else reject('Điểm base/trục không hợp lệ; nhập lại x,y / @dx,dy / @distance<angle.');
      return;
    }
    if (state.tool !== 'mirror') {
      if (upper === 'C' || upper === 'COPY') {
        edit({ copy: !state.copy });
        message(`${state.tool.toUpperCase()}: Copy = ${state.copy ? 'ON' : 'OFF'}.`);
        return;
      }
      if (upper === 'R' || upper === 'REF' || upper === 'REFERENCE') {
        edit({ referenceMode: !state.referenceMode });
        message(`${state.tool.toUpperCase()}: Chế độ Reference = ${state.referenceMode ? 'ON' : 'OFF'}.`);
        return;
      }
    }
    if (state.tool === 'mirror') {
      reject('Nhập hai điểm trục trong panel hoặc chọn Nhặt điểm.');
      return;
    }
    edit({ valueText: trimmed });
    preview();
  }
  return {
    start,
    edit,
    armPoint,
    pickPoint,
    preview,
    candidate,
    clearPreview,
    sync,
    apply,
    confirmErase,
    backFromErase,
    submit,
    active: () => state !== null,
    modal: () => !!state?.confirming,
    cancel: () => {
      state = null;
      context = null;
      changed(null);
    },
  };
}

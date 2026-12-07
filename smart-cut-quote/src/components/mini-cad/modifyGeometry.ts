import type { CADEntity, LineEntity, Point2D } from '../../lib/dxf-editor/types';
export type ModifyTool = 'trim' | 'extend' | 'offset';
export interface ModifyGeometry { result: CADEntity[]; removed?: CADEntity }
const EPS = 1e-7, LIMIT = 1e6, PICK = 2, AMBIGUITY = .5;
const sub = (a: Point2D, b: Point2D) => ({ x:a.x-b.x, y:a.y-b.y });
const cross = (a: Point2D, b: Point2D) => a.x*b.y-a.y*b.x;
const dot = (a: Point2D, b: Point2D) => a.x*b.x+a.y*b.y;
const valid = (p: Point2D) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= LIMIT && Math.abs(p.y) <= LIMIT;
function checked(p: Point2D) {
  if (!valid(p)) throw new Error('Kết quả vượt giới hạn tọa độ ±1.000.000 mm.');
  return p;
}
function frame(line: LineEntity) {
  const d = sub(line.end,line.start), length = Math.hypot(d.x,d.y);
  if (!valid(line.start) || !valid(line.end) || length <= EPS) throw new Error('LINE suy biến hoặc tọa độ không hợp lệ.');
  return { length, unit:{x:d.x/length,y:d.y/length} };
}
/** Distances along target in mm, not dimensionless parameters. Boundaries stay finite. */
function intersections(target: LineEntity, boundaries: CADEntity[]) {
  const {unit} = frame(target), cuts: number[] = [];
  for (const boundary of boundaries) {
    if (boundary.id === target.id || !boundary.visible || boundary.type !== 'LINE') continue;
    const b = frame(boundary), delta = sub(boundary.start,target.start), denominator = cross(unit,b.unit);
    if (Math.abs(denominator) <= 1e-12) {
      if (Math.abs(cross(delta,unit)) <= EPS) throw new Error('Biên trùng/chồng đường target: chọn lại bộ biên rõ ràng.');
      continue;
    }
    const along = cross(delta,b.unit)/denominator, onBoundary = cross(delta,unit)/denominator;
    if (Number.isFinite(along) && onBoundary >= -EPS && onBoundary <= b.length+EPS) cuts.push(along);
  }
  return cuts;
}
/** Original analytical B01 subset. No IDs allocated and no input geometry mutated here. */
export function calculateModify(tool: ModifyTool, target: CADEntity, boundaries: CADEntity[], pick: Point2D, distance?: number): ModifyGeometry {
  if (!valid(pick)) throw new Error('Tọa độ chọn phải hữu hạn trong ±1.000.000 mm.');
  if (!target.visible || target.locked) throw new Error('Target phải đang hiển thị và không khóa.');
  if (target.type !== 'LINE' && (tool !== 'offset' || target.type !== 'CIRCLE')) throw new Error('Trim/Extend chỉ hỗ trợ LINE; Offset hỗ trợ LINE/CIRCLE.');
  if (tool === 'offset') {
    if (distance === undefined || !Number.isFinite(distance) || distance <= EPS || distance > LIMIT) throw new Error('Khoảng cách phải hữu hạn, >1e-7 và ≤1.000.000 mm.');
    if (target.type === 'CIRCLE') {
      if (!valid(target.center) || !Number.isFinite(target.radius) || target.radius <= EPS || target.radius > LIMIT) throw new Error('Circle nguồn không hợp lệ.');
      const side = Math.hypot(pick.x-target.center.x,pick.y-target.center.y)-target.radius;
      if (Math.abs(side) <= AMBIGUITY) throw new Error('Chưa rõ phía: chọn cách đường tròn hơn 0.5 mm.');
      const radius = target.radius+(side > 0 ? distance : -distance);
      if (radius <= EPS || radius > LIMIT) throw new Error('Offset làm bán kính ≤1e-7 hoặc >1.000.000 mm.');
      return {result:[{...target,radius}]};
    }
    const source = target as LineEntity, {unit} = frame(source), side = cross(unit,sub(pick,source.start));
    if (Math.abs(side) <= AMBIGUITY) throw new Error('Chưa rõ phía: chọn cách đường nguồn hơn 0.5 mm.');
    const d = side > 0 ? distance : -distance, shift = (p: Point2D) => checked({x:p.x-unit.y*d,y:p.y+unit.x*d});
    return {result:[{...source,start:shift(source.start),end:shift(source.end)}]};
  }
  const source = target as LineEntity, {length,unit} = frame(source), delta = sub(pick,source.start);
  const projected = dot(delta,unit);
  if (projected < -EPS || projected > length+EPS || Math.abs(cross(unit,delta)) > PICK) throw new Error('Điểm chọn phải nằm trên đoạn target, dung sai 2 mm.');
  const at = (s: number) => checked({x:source.start.x+unit.x*s,y:source.start.y+unit.y*s});
  const cuts = intersections(source,boundaries);
  if (tool === 'trim') {
    const sorted = cuts.filter(s => s > EPS && s < length-EPS).sort((a,b) => a-b);
    const inner = sorted.filter((s,i) => i === 0 || s-sorted[i-1] > EPS);
    if (!inner.length) throw new Error('Không có giao điểm bên trong hợp lệ; target được giữ nguyên.');
    if (inner.some(s => Math.abs(s-projected) <= AMBIGUITY)) throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
    const lo = Math.max(0,...inner.filter(s => s < projected)), hi = Math.min(length,...inner.filter(s => s > projected));
    const result: LineEntity[] = [];
    if (lo > EPS) result.push({...source,end:at(lo)});
    if (length-hi > EPS) result.push({...source,start:at(hi)});
    return {result,removed:{...source,start:at(lo),end:at(hi)}};
  }
  if (Math.abs(projected-length/2) <= AMBIGUITY) throw new Error('Điểm gần giữa đoạn (≤0.5 mm): chọn rõ đầu cần kéo.');
  const end = projected > length/2, forward = cuts.filter(s => end ? s > length+EPS : s < -EPS);
  if (!forward.length) throw new Error('Không gặp biên hữu hạn theo phía đầu đã chọn.');
  const endpoint = at(end ? Math.min(...forward) : Math.max(...forward));
  return {result:[end ? {...source,end:endpoint} : {...source,start:endpoint}]};
}

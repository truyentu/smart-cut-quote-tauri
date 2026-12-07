import type { PolylineEntity } from '../../lib/dxf-editor/types';

/** Bounded straight WCS XY paths. Closedness is topology, not an implicit duplicate vertex. */
export function validateStraightPath(entity: PolylineEntity): void {
  const v = entity.vertices;
  if (typeof entity.closed !== 'boolean' || v.length < (entity.closed ? 3 : 2) || v.length > 1000 || v.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1e6 || Math.abs(p.y) > 1e6)) throw new Error('LWPOLYLINE: cần 2–1000 đỉnh mở hoặc 3–1000 đỉnh kín, tọa độ trong ±1.000.000 mm.');
  for (let i = 0; i < v.length - (entity.closed ? 0 : 1); i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) <= 1e-7) throw new Error('LWPOLYLINE: cạnh quá ngắn hoặc lặp đỉnh đầu.');
  }
}

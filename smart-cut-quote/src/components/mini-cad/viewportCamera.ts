import type { BoundingBox, CADEntity, Camera } from '../../lib/dxf-editor/types';
import { getEntityBounds } from '../../lib/dxf-editor/geometry/geometryUtils';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { asAnyCadEntity, getCadAuxDocument, type BlockDefinition } from './cadEntities';
import { ellipseBoundingBox, splineBoundingBox } from './ellipseSplineGeometry';
import {
  computeDimensionGeometry,
  computeMLeaderGeometry,
  computeTextBoundingBox,
} from './annotationEngine';
import { computeHatchBoundingBox } from './hatchEngine';
import { computeEntityBoundingBox, computeInsertBoundingBox } from './blockEngine';

/** MiniCAD supports geometry whose fitted scale is far below the legacy 0.1 floor. */
export function clampCadZoom(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? Math.max(1e-8, Math.min(50, zoom)) : 1;
}

/** Preserve the existing all-entity, conservative ARC extents policy; skip infinite XLINE/RAY. */
export function fitCadCamera(
  entities: Iterable<CADEntity>,
  width: number,
  height: number,
  blocks?: ReadonlyMap<string, BlockDefinition>,
): Camera | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const aux = getCadAuxDocument(useEditorStore.getState().entities);
  const resolvedBlocks = blocks ?? aux.blocks;
  const precision = aux.units.precision;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for (const raw of entities) {
    const entity = asAnyCadEntity(raw);
    if (entity.type === 'XLINE' || entity.type === 'RAY') continue;
    let b: BoundingBox | null = null;
    if (entity.type === 'ELLIPSE') {
      b = ellipseBoundingBox(entity);
    } else if (entity.type === 'SPLINE') {
      b = splineBoundingBox(entity);
    } else if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      b = computeTextBoundingBox(entity);
    } else if (entity.type === 'DIMENSION') {
      b = computeDimensionGeometry(entity, precision).bounds;
    } else if (entity.type === 'MLEADER') {
      b = computeMLeaderGeometry(entity).bounds;
    } else if (entity.type === 'HATCH') {
      b = computeHatchBoundingBox(entity);
    } else if (entity.type === 'INSERT') {
      b = computeInsertBoundingBox(entity, resolvedBlocks);
    } else if (['LINE','CIRCLE','ARC','POLYLINE'].includes(entity.type)) {
      b = getEntityBounds(raw);
    } else {
      b = computeEntityBoundingBox(entity, resolvedBlocks);
    }
    if (!b || ![b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite) || b.minX>b.maxX || b.minY>b.maxY) continue;
    minX=Math.min(minX,b.minX);minY=Math.min(minY,b.minY);maxX=Math.max(maxX,b.maxX);maxY=Math.max(maxY,b.maxY);
  }
  if (!Number.isFinite(minX)) return null;
  const spanX=maxX-minX,spanY=maxY-minY,padding=Math.min(50,width/4,height/4);
  const zoom=clampCadZoom(Math.min(10,spanX>0?(width-2*padding)/spanX:Infinity,spanY>0?(height-2*padding)/spanY:Infinity));
  return {x:minX+spanX/2-width/(2*zoom),y:minY+spanY/2-height/(2*zoom),zoom};
}

export function cadZoomPercent(zoom: number): string {
  const percent=zoom*100;
  return percent>=1 ? String(Math.round(percent)) : String(Number(percent.toPrecision(3)));
}

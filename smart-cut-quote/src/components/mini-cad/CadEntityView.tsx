import { Line, Circle, Shape, Group } from 'react-konva';
import { arcSweep } from './curveGeometry';
import { BULGE_EPS, bulgeToArc } from './bulgeGeometry';
import { useEditorStore } from '../../lib/dxf-editor/store';
import type { CADEntity, Camera } from '../../lib/dxf-editor/types';
import { getLayerDocument, resolveStyle } from './layerDocument';
import { asAnyCadEntity, asStoreCadEntity, getCadAuxDocument } from './cadEntities';
import {
  isFullEllipse,
  sampleEllipsePoints,
  sampleSplinePoints,
  splinePreviewPolygon,
} from './ellipseSplineGeometry';
import { clipInfiniteGuideToViewport } from './xlineRayGeometry';
import {
  computeDimensionGeometry,
  computeMLeaderGeometry,
  drawCadTextOnContext,
  renderTextEntityOnContext,
  type Canvas2DTextLikeContext,
} from './annotationEngine';
import { generateHatchStrokeSegments, sampleHatchLoopPolygon } from './hatchEngine';
import { expandInsertPrimitives } from './blockEngine';
import { resolveMechanicalDashPattern } from './forgivingDxfCodec';
import { computeCenterMarkSegments } from './selectSimilarDimChain';

/** Maps display stroke color for light drawing sheets without ever mutating stored entity colors. */
export function resolveDisplayStrokeColor(
  color: string,
  appearance: 'light' | 'dark',
): string {
  const lower = color.trim().toLowerCase();
  if (appearance === 'dark') {
    return ['#000000', '#000', 'black'].includes(lower) ? '#cbd5e1' : color;
  }
  if (['#ffffff', '#fff', 'white', '#cbd5e1', '#000000', '#000', 'black'].includes(lower)) {
    return '#0f172a';
  }
  if (lower === '#a4e7c2') {
    return '#1565c0';
  }
  if (lower === '#00ffff' || lower === '#00e5ff') {
    return '#0284c7';
  }
  if (lower === '#ffff00') {
    return '#d97706';
  }
  return color;
}

export interface CadEntityViewProps {
  entity: CADEntity;
  camera: Camera;
  isSelected: boolean;
  displayWeight?: boolean;
  previewDash?: boolean;
  highlightColor?: string;
  appearance?: 'light' | 'dark';
}

/** Mini CAD appearance only. Raw entity style/flags are never flattened into storage. */
export function CadEntityView(props: CadEntityViewProps) {
  const map = useEditorStore(s => s.entities);
  const { entity, camera, isSelected, displayWeight, highlightColor } = props;
  const appearance: 'light' | 'dark' = props.appearance === 'dark' ? 'dark' : 'light';
  const style = resolveStyle(entity, getLayerDocument(map));
  if (!style.visible) return null;
  const color = style.color ?? '#94a3b8';
  const stroke =
    highlightColor ??
    (isSelected ? '#0066FF' : resolveDisplayStrokeColor(color, appearance));
  const width = (isSelected || highlightColor ? 2 : 1) / camera.zoom;
  const resolvedDash = resolveMechanicalDashPattern(style.lineType ?? undefined, 1 / camera.zoom);
  const common = {
    id: entity.id,
    stroke,
    strokeWidth: displayWeight ? Math.max(width, Number(style.lineWeight) || 0) : width,
    opacity: style.locked ? 0.4 : 1,
    dash: props.previewDash
      ? [5 / camera.zoom, 3 / camera.zoom]
      : resolvedDash ?? [],
    hitStrokeWidth: 10 / camera.zoom,
    perfectDrawEnabled: false,
  };
  if (entity.type === 'LINE') {
    return <Line {...common} points={[entity.start.x, entity.start.y, entity.end.x, entity.end.y]} />;
  }
  if (entity.type === 'CIRCLE') {
    return <Circle {...common} x={entity.center.x} y={entity.center.y} radius={entity.radius} />;
  }
  if (entity.type === 'ARC') {
    return (
      <Shape
        {...common}
        sceneFunc={(context, shape) => {
          context.beginPath();
          context.arc(
            entity.center.x,
            entity.center.y,
            entity.radius,
            entity.startAngle,
            entity.startAngle + arcSweep(entity),
            false,
          );
          context.strokeShape(shape);
        }}
      />
    );
  }
  if (entity.type === 'POLYLINE') {
    const hasBulge = entity.vertices.some(
      v => v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS,
    );
    if (!hasBulge) {
      return (
        <Line
          {...common}
          points={entity.vertices.flatMap(p => [p.x, p.y])}
          closed={entity.closed}
        />
      );
    }
    return (
      <Shape
        {...common}
        sceneFunc={(ctx, shape) => {
          const verts = entity.vertices;
          if (verts.length < 2) return;
          ctx.beginPath();
          ctx.moveTo(verts[0].x, verts[0].y);
          const segCount = entity.closed ? verts.length : verts.length - 1;
          for (let i = 0; i < segCount; i++) {
            const p1 = verts[i];
            const p2 = verts[(i + 1) % verts.length];
            const arc = bulgeToArc(p1, p2, p1.bulge);
            if (arc) {
              ctx.arc(arc.center.x, arc.center.y, arc.radius, arc.startAngle, arc.endAngle, !arc.ccw);
            } else {
              ctx.lineTo(p2.x, p2.y);
            }
          }
          if (entity.closed) ctx.closePath();
          ctx.strokeShape(shape);
        }}
      />
    );
  }
  const anyEntity = asAnyCadEntity(entity);
  if (anyEntity.type === 'ELLIPSE') {
    const pts = sampleEllipsePoints(anyEntity, 72);
    return (
      <Line
        {...common}
        points={pts.flatMap(p => [p.x, p.y])}
        closed={isFullEllipse(anyEntity)}
      />
    );
  }
  if (anyEntity.type === 'SPLINE') {
    const pts = sampleSplinePoints(anyEntity, 24);
    const curve = (
      <Line
        {...common}
        points={pts.flatMap(p => [p.x, p.y])}
        closed={anyEntity.closed}
      />
    );
    if (!isSelected) {
      return curve;
    }
    const polyPts = splinePreviewPolygon(anyEntity);
    if (polyPts.length < 2) {
      return curve;
    }
    return (
      <Group>
        <Line
          id={`${anyEntity.id}-control-polygon`}
          points={polyPts.flatMap(p => [p.x, p.y])}
          closed={anyEntity.closed}
          stroke="#64748b"
          strokeWidth={1 / camera.zoom}
          dash={[4 / camera.zoom, 4 / camera.zoom]}
          listening={false}
          perfectDrawEnabled={false}
        />
        {curve}
      </Group>
    );
  }
  if (anyEntity.type === 'XLINE' || anyEntity.type === 'RAY') {
    const safeZoom = Math.max(camera.zoom, 1e-8);
    const bounds = {
      minX: camera.x - 4000 / safeZoom,
      maxX: camera.x + 6000 / safeZoom,
      minY: camera.y - 4000 / safeZoom,
      maxY: camera.y + 6000 / safeZoom,
    };
    const clipped = clipInfiniteGuideToViewport(anyEntity, bounds);
    if (!clipped) return null;
    const [p1, p2] = clipped;
    return (
      <Line
        {...common}
        points={[p1.x, p1.y, p2.x, p2.y]}
        dash={[8 / safeZoom, 4 / safeZoom]}
      />
    );
  }
  const auxDoc = getCadAuxDocument(map);
  if (anyEntity.type === 'TEXT' || anyEntity.type === 'MTEXT') {
    return (
      <Shape
        {...common}
        sceneFunc={ctx => {
          const rawCtx =
            ((ctx as unknown as { _context?: Canvas2DTextLikeContext })._context ??
              (ctx as unknown as Canvas2DTextLikeContext));
          renderTextEntityOnContext(rawCtx, anyEntity, stroke);
        }}
      />
    );
  }
  if (anyEntity.type === 'DIMENSION') {
    const geom = computeDimensionGeometry(anyEntity, auxDoc.units.precision);
    return (
      <Group id={anyEntity.id}>
        {geom.segments.map(([a, b], idx) => (
          <Line
            key={`seg-${idx}`}
            points={[a.x, a.y, b.x, b.y]}
            stroke={stroke}
            strokeWidth={common.strokeWidth}
            opacity={common.opacity}
            dash={common.dash}
            hitStrokeWidth={common.hitStrokeWidth}
            perfectDrawEnabled={false}
          />
        ))}
        {geom.arrows.map(([p0, p1, p2], idx) => (
          <Line
            key={`arr-${idx}`}
            points={[p0.x, p0.y, p1.x, p1.y, p2.x, p2.y]}
            closed
            fill={stroke}
            stroke={stroke}
            strokeWidth={common.strokeWidth}
            opacity={common.opacity}
            perfectDrawEnabled={false}
          />
        ))}
        <Shape
          id={`${anyEntity.id}-label`}
          stroke={stroke}
          opacity={common.opacity}
          perfectDrawEnabled={false}
          sceneFunc={ctx => {
            const rawCtx =
              ((ctx as unknown as { _context?: Canvas2DTextLikeContext })._context ??
                (ctx as unknown as Canvas2DTextLikeContext));
            drawCadTextOnContext(rawCtx, {
              text: geom.labelText,
              position: geom.labelPosition,
              height: geom.textHeight,
              rotationRad: geom.labelAngleRad,
              color: stroke,
              align: 'center',
              baseline: 'bottom',
              flipY: true,
            });
          }}
        />
      </Group>
    );
  }
  if (anyEntity.type === 'MLEADER') {
    const geom = computeMLeaderGeometry(anyEntity);
    const [a0, a1, a2] = geom.arrow;
    return (
      <Group id={anyEntity.id}>
        {geom.segments.map(([a, b], idx) => (
          <Line
            key={`seg-${idx}`}
            points={[a.x, a.y, b.x, b.y]}
            stroke={stroke}
            strokeWidth={common.strokeWidth}
            opacity={common.opacity}
            dash={common.dash}
            hitStrokeWidth={common.hitStrokeWidth}
            perfectDrawEnabled={false}
          />
        ))}
        <Line
          points={[a0.x, a0.y, a1.x, a1.y, a2.x, a2.y]}
          closed
          fill={stroke}
          stroke={stroke}
          strokeWidth={common.strokeWidth}
          opacity={common.opacity}
          perfectDrawEnabled={false}
        />
        <Shape
          id={`${anyEntity.id}-label`}
          stroke={stroke}
          opacity={common.opacity}
          perfectDrawEnabled={false}
          sceneFunc={ctx => {
            const rawCtx =
              ((ctx as unknown as { _context?: Canvas2DTextLikeContext })._context ??
                (ctx as unknown as Canvas2DTextLikeContext));
            drawCadTextOnContext(rawCtx, {
              text: geom.lines.join('\n'),
              position: geom.textAnchor,
              height: geom.textHeight,
              rotationRad: 0,
              color: stroke,
              align: geom.textAlign,
              baseline: 'middle',
              flipY: true,
            });
          }}
        />
      </Group>
    );
  }
  if (anyEntity.type === 'HATCH') {
    if (anyEntity.solid || anyEntity.pattern.trim().toUpperCase() === 'SOLID') {
      return (
        <Shape
          {...common}
          fill={stroke}
          sceneFunc={ctx => {
            const rawCtx =
              ((ctx as unknown as {
                _context?: {
                  save?: () => void;
                  restore?: () => void;
                  beginPath?: () => void;
                  moveTo?: (x: number, y: number) => void;
                  lineTo?: (x: number, y: number) => void;
                  closePath?: () => void;
                  fill?: (rule?: CanvasFillRule) => void;
                  globalAlpha?: number;
                  fillStyle?: string;
                };
              })._context ??
                (ctx as unknown as {
                  save?: () => void;
                  restore?: () => void;
                  beginPath?: () => void;
                  moveTo?: (x: number, y: number) => void;
                  lineTo?: (x: number, y: number) => void;
                  closePath?: () => void;
                  fill?: (rule?: CanvasFillRule) => void;
                  globalAlpha?: number;
                  fillStyle?: string;
                }));
            rawCtx.save?.();
            rawCtx.beginPath?.();
            for (const loop of anyEntity.loops) {
              const pts = sampleHatchLoopPolygon(loop);
              if (pts.length < 3) continue;
              rawCtx.moveTo?.(pts[0].x, pts[0].y);
              for (let i = 1; i < pts.length; i++) {
                rawCtx.lineTo?.(pts[i].x, pts[i].y);
              }
              rawCtx.closePath?.();
            }
            rawCtx.globalAlpha = style.locked ? 0.2 : 0.35;
            rawCtx.fillStyle = stroke;
            rawCtx.fill?.('evenodd');
            rawCtx.restore?.();
          }}
        />
      );
    }
    const hatchSegments = generateHatchStrokeSegments(anyEntity);
    return (
      <Shape
        {...common}
        sceneFunc={(ctx, shape) => {
          ctx.beginPath();
          for (const [a, b] of hatchSegments) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
          ctx.strokeShape?.(shape);
        }}
      />
    );
  }
  if (anyEntity.type === 'CENTERMARK') {
    const segs = computeCenterMarkSegments(anyEntity);
    const centerDash = common.dash.length
      ? common.dash
      : (resolveMechanicalDashPattern('CENTER', 1 / camera.zoom) ?? []);
    return (
      <Group id={anyEntity.id}>
        {segs.map(([a, b], idx) => (
          <Line
            key={`cm-${idx}`}
            points={[a.x, a.y, b.x, b.y]}
            stroke={stroke}
            strokeWidth={common.strokeWidth}
            opacity={common.opacity}
            dash={props.previewDash ? common.dash : idx < 2 ? [] : centerDash}
            hitStrokeWidth={common.hitStrokeWidth}
            perfectDrawEnabled={false}
          />
        ))}
      </Group>
    );
  }
  if (anyEntity.type === 'CENTERLINE') {
    const centerDash = common.dash.length
      ? common.dash
      : (resolveMechanicalDashPattern('CENTER', 1 / camera.zoom) ?? []);
    return (
      <Line
        {...common}
        dash={props.previewDash ? common.dash : centerDash}
        points={[anyEntity.start.x, anyEntity.start.y, anyEntity.end.x, anyEntity.end.y]}
      />
    );
  }
  if (anyEntity.type === 'INSERT') {
    const expanded = expandInsertPrimitives(anyEntity, auxDoc.blocks);
    return (
      <Group id={anyEntity.id}>
        {expanded.map(primitive => (
          <CadEntityView
            key={primitive.id}
            entity={asStoreCadEntity(primitive)}
            camera={camera}
            isSelected={isSelected}
            appearance={props.appearance}
            displayWeight={displayWeight}
            previewDash={props.previewDash}
            highlightColor={highlightColor}
          />
        ))}
      </Group>
    );
  }
  return null;
}

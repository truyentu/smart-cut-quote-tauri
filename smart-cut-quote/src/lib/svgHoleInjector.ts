/**
 * SVG Hole Injector (Layered Z-Order for Part-in-Hole)
 *
 * Post-processes nesting SVG to overlay interior hole polygons onto placed items
 * while preserving visibility of child items nested inside host cutouts:
 * 1. Host holes (`nestedInHoleOf === undefined`) are injected BEFORE
 *    `<g id="hole_children">` so white hole cutouts never occlude nested children.
 * 2. Child holes (`nestedInHoleOf !== undefined`) are injected AFTER
 *    `<g id="hole_children">` (before `</svg>`) so bolt holes inside nested
 *    children still punch cleanly.
 */

type PointTuple = [number, number];

export interface HolePlacement {
  itemId: number;
  x: number;
  y: number;
  rotation: number; // degrees
  reflected?: boolean;
  extTransform?: boolean;
  nestedInHoleOf?: number;
}

type HolesMap = Map<number, PointTuple[][]>;

/**
 * Compute exact area-weighted polygon centroid via Shoelace formula
 * (matches jagua-rs `SPolygon::centroid()`, avoiding vertex-density bias).
 */
export function computePolygonAreaCentroid(points: PointTuple[]): { cx: number; cy: number } {
  if (points.length === 0) {
    return { cx: 0, cy: 0 };
  }
  const n =
    points.length > 1 &&
    points[0][0] === points[points.length - 1][0] &&
    points[0][1] === points[points.length - 1][1]
      ? points.length - 1
      : points.length;

  if (n < 3) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += points[i][0];
      sy += points[i][1];
    }
    return { cx: sx / n, cy: sy / n };
  }

  let twiceArea = 0;
  let cxAcc = 0;
  let cyAcc = 0;

  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    cxAcc += (x0 + x1) * cross;
    cyAcc += (y0 + y1) * cross;
  }

  if (Math.abs(twiceArea) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += points[i][0];
      sy += points[i][1];
    }
    return { cx: sx / n, cy: sy / n };
  }

  const factor = 1 / (3 * twiceArea);
  return { cx: cxAcc * factor, cy: cyAcc * factor };
}

/**
 * Apply optional x-axis reflection, rotation (degrees) around origin, then translate
 */
export function transformPoint(
  px: number,
  py: number,
  rotationDeg: number,
  tx: number,
  ty: number,
  reflected: boolean = false
): PointTuple {
  const yRefl = reflected ? -py : py;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = px * cos - yRefl * sin;
  const ry = px * sin + yRefl * cos;
  return [rx + tx, ry + ty];
}

function pointsToSvgString(points: PointTuple[]): string {
  return points.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');
}

export function buildExteriorMap(
  sparrowJsonString: string
): Map<number, { centroid: { cx: number; cy: number } }> {
  const map = new Map<number, { centroid: { cx: number; cy: number } }>();
  try {
    const json = JSON.parse(sparrowJsonString);
    if (!json.items) return map;

    for (const item of json.items) {
      let exterior: PointTuple[] | null = null;

      if (item.shape.type === 'simple_polygon') {
        exterior = item.shape.data;
      } else if (item.shape.type === 'polygon') {
        exterior = item.shape.data.outer;
      }

      if (exterior && exterior.length > 0) {
        map.set(item.id, { centroid: computePolygonAreaCentroid(exterior) });
      }
    }
  } catch (e) {
    console.warn('Failed to parse sparrow JSON for centroid extraction:', e);
  }
  return map;
}

function renderHolePolygons(
  holesMap: HolesMap,
  placements: HolePlacement[],
  exteriorMap: Map<number, { centroid: { cx: number; cy: number } }>
): string[] {
  const holeElements: string[] = [];

  for (const placement of placements) {
    const holes = holesMap.get(placement.itemId);
    if (!holes || holes.length === 0) continue;

    const useDirectExt = placement.extTransform === true;
    const extInfo = useDirectExt ? null : exteriorMap.get(placement.itemId);
    if (!useDirectExt && !extInfo) continue;

    for (const hole of holes) {
      const transformedPoints: PointTuple[] = useDirectExt
        ? hole.map(([x, y]) =>
            transformPoint(
              x,
              y,
              placement.rotation,
              placement.x,
              placement.y,
              Boolean(placement.reflected)
            )
          )
        : hole.map(([x, y]) => {
            const { cx, cy } = extInfo!.centroid;
            return transformPoint(
              x - cx,
              y - cy,
              placement.rotation,
              placement.x,
              placement.y,
              Boolean(placement.reflected)
            );
          });

      const pointsStr = pointsToSvgString(transformedPoints);
      holeElements.push(
        `<polygon points="${pointsStr}" fill="white" stroke="#666" stroke-width="0.3" opacity="1"/>`
      );
    }
  }

  return holeElements;
}

/**
 * Inject hole polygons into nesting SVG string with proper Part-in-Hole z-ordering.
 */
export function injectHolesIntoSvg(
  svgString: string,
  holesMap: HolesMap,
  placements: HolePlacement[],
  exteriorMap: Map<number, { centroid: { cx: number; cy: number } }>
): string {
  if (!holesMap || holesMap.size === 0) return svgString;

  const hostPlacements = placements.filter((p) => p.nestedInHoleOf === undefined);
  const childPlacements = placements.filter((p) => p.nestedInHoleOf !== undefined);

  const hostHoleElems = renderHolePolygons(holesMap, hostPlacements, exteriorMap);
  const childHoleElems = renderHolePolygons(holesMap, childPlacements, exteriorMap);

  let updated = svgString;

  if (hostHoleElems.length > 0) {
    const hostGroup = `\n<!-- Holes overlay -->\n<g class="nesting-holes">\n  ${hostHoleElems.join('\n  ')}\n</g>\n`;
    const holeChildrenIdx = updated.indexOf('<g id="hole_children">');
    const commonLineIdx = updated.indexOf('<g id="common_line_cuts"');
    const insertIdx =
      holeChildrenIdx !== -1
        ? holeChildrenIdx
        : commonLineIdx !== -1
        ? commonLineIdx
        : updated.lastIndexOf('</svg>');
    if (insertIdx !== -1) {
      updated = updated.slice(0, insertIdx) + hostGroup + updated.slice(insertIdx);
    }
  }

  if (childHoleElems.length > 0) {
    const childGroup = `\n<!-- Nested child holes overlay -->\n<g class="nesting-child-holes">\n  ${childHoleElems.join('\n  ')}\n</g>\n`;
    const commonLineIdx = updated.indexOf('<g id="common_line_cuts"');
    const closingIdx = commonLineIdx !== -1 ? commonLineIdx : updated.lastIndexOf('</svg>');
    if (closingIdx !== -1) {
      updated = updated.slice(0, closingIdx) + childGroup + updated.slice(closingIdx);
    }
  }

  return updated;
}

/**
 * Remove Sparrow/jagua-rs raw gross-density debug text (`h: ... | w: ... | d: ...% |`)
 * rendered at the top of nesting SVGs so operators only see the authoritative net utilization KPI.
 */
export function stripSparrowDebugText(svgString: string): string {
  if (!svgString) return svgString;
  return svgString.replace(
    /<text\b[^>]*>[^<]*\bh:\s*[\d.]+\s*\|\s*w:\s*[\d.]+\s*\|\s*d:\s*[\d.]+%[^<]*<\/text>/gi,
    ''
  );
}

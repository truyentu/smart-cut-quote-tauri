/**
 * SVG Hole Injector
 *
 * Post-processes nesting SVG to overlay hole polygons onto placed items.
 * jagua-rs v0.6.4 silently drops holes for item shapes, so we need to
 * re-inject them using the original hole data + placement transforms.
 *
 * Strategy: For each placed item that has holes, compute the same transform
 * (rotation + translation) and append hole polygons as white-filled SVG paths
 * on top of the item's exterior polygon.
 */

type PointTuple = [number, number];

interface Placement {
  itemId: number;
  x: number;
  y: number;
  rotation: number; // degrees
}

type HolesMap = Map<number, PointTuple[][]>;

/**
 * Compute the centroid of a polygon (used to match jagua-rs centering)
 */
function computeCentroid(points: PointTuple[]): { cx: number; cy: number } {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  return { cx: cx / points.length, cy: cy / points.length };
}

/**
 * Apply rotation (degrees) around origin, then translate
 */
function transformPoint(
  px: number,
  py: number,
  rotationDeg: number,
  tx: number,
  ty: number
): PointTuple {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = px * cos - py * sin;
  const ry = px * sin + py * cos;
  return [rx + tx, ry + ty];
}

/**
 * Convert polygon points to SVG polygon points string
 */
function pointsToSvgString(points: PointTuple[]): string {
  return points.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');
}

/**
 * Build centroid map from the exterior polygons of items in sparrow JSON.
 * jagua-rs centers each item (translates centroid to origin) before placement.
 */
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
        map.set(item.id, { centroid: computeCentroid(exterior) });
      }
    }
  } catch (e) {
    console.warn('Failed to parse sparrow JSON for centroid extraction:', e);
  }
  return map;
}

/**
 * Inject hole polygons into nesting SVG string.
 *
 * For each placed item that has holes:
 * 1. Center hole points (subtract exterior centroid — matching jagua-rs centering)
 * 2. Apply placement rotation + translation
 * 3. Append as SVG polygon with white fill
 */
export function injectHolesIntoSvg(
  svgString: string,
  holesMap: HolesMap,
  placements: Placement[],
  exteriorMap: Map<number, { centroid: { cx: number; cy: number } }>
): string {
  if (!holesMap || holesMap.size === 0) return svgString;

  const holeElements: string[] = [];

  for (const placement of placements) {
    const holes = holesMap.get(placement.itemId);
    if (!holes || holes.length === 0) continue;

    const extInfo = exteriorMap.get(placement.itemId);
    if (!extInfo) continue;

    const { cx, cy } = extInfo.centroid;

    for (const hole of holes) {
      // Center hole points (matching jagua-rs centering transform)
      const centeredPoints: PointTuple[] = hole.map(([x, y]) => [
        x - cx,
        y - cy,
      ]);

      // Apply placement transform (rotation + translation)
      const transformedPoints: PointTuple[] = centeredPoints.map(([x, y]) =>
        transformPoint(x, y, placement.rotation, placement.x, placement.y)
      );

      const pointsStr = pointsToSvgString(transformedPoints);
      holeElements.push(
        `<polygon points="${pointsStr}" fill="white" stroke="#666" stroke-width="0.3" opacity="1"/>`
      );
    }
  }

  if (holeElements.length === 0) return svgString;

  // Inject hole elements before closing </svg> tag
  const holesGroup = `\n<!-- Holes overlay -->\n<g class="nesting-holes">\n  ${holeElements.join('\n  ')}\n</g>\n`;

  const closingTagIndex = svgString.lastIndexOf('</svg>');
  if (closingTagIndex === -1) return svgString;

  return (
    svgString.slice(0, closingTagIndex) + holesGroup + svgString.slice(closingTagIndex)
  );
}

/**
 * DXF Repair Editor - Utility Functions Index
 */

// DXF Converter utilities
export {
  convertDxfToCADEntity,
  convertDxfEntitiesToCAD,
  convertCADEntityToDxf,
  generateDxfContent,
  calculateBoundingBox,
  validateEntity,
  cloneEntity,
} from './dxfConverter';

// Geometry utilities
export {
  distance,
  pointsEqual,
  midpoint,
  lerp,
  normalize,
  dot,
  cross,
  perpendicular,
  angleToPoint,
  pointAtAngle,
  distanceToLineSegment,
  nearestPointOnLineSegment,
  lineSegmentsIntersect,
  getEntityEndpoints,
  getEntityCenter,
  getEntityLength,
  pointInPolygon,
  isPointNearEntity,
  translateEntity,
  areLinesCollinear,
} from './geometry';

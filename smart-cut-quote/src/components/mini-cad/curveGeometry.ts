import type {ArcEntity,CircleEntity,Point2D} from '../../lib/dxf-editor/types';
export type CurveTool='arc3p'|'circle2p'|'circle3p';
export type CurveGeometry=Pick<CircleEntity,'type'|'center'|'radius'>|Pick<ArcEntity,'type'|'center'|'radius'|'startAngle'|'endAngle'>;
export interface CurveResult {geometry:CurveGeometry;signedSweep?:number}
export const isCurveTool=(tool:string):tool is CurveTool=>['arc3p','circle2p','circle3p'].includes(tool);
const EPS=1e-7,LIMIT=1e6,TAU=2*Math.PI;
const valid=(p:Point2D)=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=LIMIT&&Math.abs(p.y)<=LIMIT;
const distance=(a:Point2D,b:Point2D)=>Math.hypot(a.x-b.x,a.y-b.y);
const normalize=(angle:number)=>((angle%TAU)+TAU)%TAU;
export const curvePointCount=(tool:CurveTool)=>tool==='circle2p'?2:3;
function validPoints(points:Point2D[]){return points.every((p,i)=>valid(p)&&points.slice(0,i).every(q=>distance(p,q)>EPS));}
/** Translate before products to avoid cancellation for small curves far from WCS0. */
export function solveCurve(tool:CurveTool,points:Point2D[]):CurveResult|null{
  if(points.length!==curvePointCount(tool)||!validPoints(points))return null;
  const [a,b,c]=points;let center:Point2D,radius:number,cross=0;
  if(tool==='circle2p'){center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};radius=distance(a,b)/2;}
  else{
    const u={x:b.x-a.x,y:b.y-a.y},v={x:c.x-a.x,y:c.y-a.y};
    cross=u.x*v.y-u.y*v.x;
    const longest=Math.max(distance(a,b),distance(b,c),distance(c,a));
    if(Math.abs(cross)/longest<=Math.max(EPS,1e-9*longest))return null;
    const u2=u.x*u.x+u.y*u.y,v2=v.x*v.x+v.y*v.y;
    const offset={x:(u2*v.y-v2*u.y)/(2*cross),y:(u.x*v2-v.x*u2)/(2*cross)};
    center={x:a.x+offset.x,y:a.y+offset.y};radius=Math.hypot(offset.x,offset.y);
  }
  if(!valid(center)||!Number.isFinite(radius)||radius<=EPS||radius>LIMIT)return null;
  if(tool!=='arc3p')return {geometry:{type:'CIRCLE',center,radius}};
  const first=normalize(Math.atan2(a.y-center.y,a.x-center.x)),last=normalize(Math.atan2(c.y-center.y,c.x-center.x));
  const startAngle=cross>0?first:last,endAngle=cross>0?last:first;
  const sweep=normalize(endAngle-startAngle);
  if(sweep<=0)return null;
  return {geometry:{type:'ARC',center,radius,startAngle,endAngle},signedSweep:cross>0?sweep:-sweep};
}
export function curveCandidateValid(tool:CurveTool,points:Point2D[],candidate:Point2D){
  const next=[...points,candidate];
  return next.length<=curvePointCount(tool)&&validPoints(next)&&(next.length<curvePointCount(tool)||solveCurve(tool,next)!==null);
}
export function arcSweep(arc:Pick<ArcEntity,'startAngle'|'endAngle'>){return normalize(arc.endAngle-arc.startAngle);}
export function angleOnArc(angle:number,arc:Pick<ArcEntity,'startAngle'|'endAngle'>){return normalize(angle-arc.startAngle)<=arcSweep(arc)+1e-12;}
export function arcPoint(arc:Pick<ArcEntity,'center'|'radius'>,angle:number):Point2D{return {x:arc.center.x+arc.radius*Math.cos(angle),y:arc.center.y+arc.radius*Math.sin(angle)};}

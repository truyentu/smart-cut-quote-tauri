import type {CADEntity,Point2D} from '../../lib/dxf-editor/types';
import {arcPoint,arcSweep} from './curveGeometry';
export type TransformTool='rotate'|'mirror'|'scale';
export interface TransformRequest {tool:TransformTool;base:Point2D;axisEnd?:Point2D;value?:number}
export const isTransformTool=(tool:string):tool is TransformTool=>['rotate','mirror','scale'].includes(tool);
const EPS=1e-7,LIMIT=1e6,TAU=2*Math.PI;
const normalize=(a:number)=>((a%TAU)+TAU)%TAU;
const distance=(a:Point2D,b:Point2D)=>Math.hypot(a.x-b.x,a.y-b.y);
const validPoint=(p:Point2D)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=LIMIT&&Math.abs(p.y)<=LIMIT&&Object.keys(p).every(k=>k==='x'||k==='y');
function invalid():never{throw new Error('Transform: geometry không hỗ trợ, suy biến hoặc vượt giới hạn ±1.000.000 mm/R.');}
/** Closed local XY model: opaque/3D/width/bulge payloads must not be flattened. */
export function validateTransformEntity(e:CADEntity){
  const geometry:Record<string,string[]>={LINE:['start','end'],CIRCLE:['center','radius'],ARC:['center','radius','startAngle','endAngle'],POLYLINE:['vertices','closed']};
  const fields=geometry[e.type];if(!fields||Object.keys(e).some(k=>!['id','type','layer','color','visible','locked','lineType','lineWeight',...fields].includes(k)))invalid();
  if(e.type==='LINE'){if(!validPoint(e.start)||!validPoint(e.end)||distance(e.start,e.end)<=EPS)invalid();}
  else if(e.type==='POLYLINE'){
    if(!Array.isArray(e.vertices)||e.vertices.length<(e.closed?3:2)||!e.vertices.every(validPoint))invalid();
    const points=e.closed?[...e.vertices,e.vertices[0]]:e.vertices;
    if(points.slice(1).some((p,i)=>distance(points[i],p)<=EPS))invalid();
  }else if(e.type==='CIRCLE'||e.type==='ARC'){
    if(!validPoint(e.center)||!Number.isFinite(e.radius)||e.radius<=EPS||e.radius>LIMIT)invalid();
    if(e.type==='ARC'&&(!Number.isFinite(e.startAngle)||!Number.isFinite(e.endAngle)||arcSweep(e)<=Number.EPSILON||distance(arcPoint(e,e.startAngle),arcPoint(e,e.endAngle))<=EPS))invalid();
  }
}
/** Pure whole-set operation. IDs/styles are copied; Mirror IDs are allocated only at commit. */
export function calculateTransform(entities:CADEntity[],request:TransformRequest):{entities:CADEntity[];noOp:boolean}{
  if(!entities.length||!isTransformTool(request.tool)||!validPoint(request.base))invalid();
  entities.forEach(validateTransformEntity);
  const {tool,base,value}=request;let angle=0,k=1,ux=0,uy=0,noOp=false;
  if(tool==='rotate'){
    if(value===undefined||!Number.isFinite(value)||Math.abs(value)>36000)invalid();
    const degrees=value%360;noOp=Math.min(Math.abs(degrees),360-Math.abs(degrees))<=1e-10;angle=degrees*Math.PI/180;
  }else if(tool==='scale'){
    if(value===undefined||!Number.isFinite(value)||value<1e-6||value>1e6)invalid();
    k=value;noOp=Math.abs(k-1)<=1e-12;
  }else{
    const end=request.axisEnd;if(!end||!validPoint(end)||distance(base,end)<=EPS)invalid();
    const length=distance(base,end!);ux=(end!.x-base.x)/length;uy=(end!.y-base.y)/length;
  }
  if(noOp)return {entities,noOp:true};
  const cos=Math.cos(angle),sin=Math.sin(angle),axisAngle=Math.atan2(uy,ux);
  const point=(p:Point2D):Point2D=>{const x=p.x-base.x,y=p.y-base.y;
    return tool==='rotate'?{x:base.x+x*cos-y*sin,y:base.y+x*sin+y*cos}:tool==='scale'?{x:base.x+k*x,y:base.y+k*y}:{x:base.x+(2*ux*ux-1)*x+2*ux*uy*y,y:base.y+2*ux*uy*x+(2*uy*uy-1)*y};};
  const transformed=entities.map(e=>{
    if(e.type==='LINE')return {...e,start:point(e.start),end:point(e.end)};
    if(e.type==='POLYLINE')return {...e,vertices:e.vertices.map(point)};
    if(e.type==='CIRCLE')return {...e,center:point(e.center),radius:e.radius*k};
    return {...e,center:point(e.center),radius:e.radius*k,...(tool==='scale'?{}:tool==='rotate'?{startAngle:normalize(e.startAngle+angle),endAngle:normalize(e.endAngle+angle)}:{startAngle:normalize(2*axisAngle-e.endAngle),endAngle:normalize(2*axisAngle-e.startAngle)})};
  });
  transformed.forEach(validateTransformEntity);return {entities:transformed,noOp:false};
}

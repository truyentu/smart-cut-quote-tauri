import {expect,it} from 'vitest';
import {solveCurve,curveCandidateValid,arcSweep,angleOnArc} from '../curveGeometry';
const p=(x:number,y:number)=>({x,y});
const near=(a:number,b:number)=>expect(a).toBeCloseTo(b,10);
it('2P uses a diameter, not a radius, and is order independent',()=>{
  for(const points of [[p(10,20),p(30,20)],[p(30,20),p(10,20)]])expect(solveCurve('circle2p',points)?.geometry).toEqual({type:'CIRCLE',center:p(20,20),radius:10});
});
it('3P circle has a known translated center in all six permutations',()=>{
  const points=[p(13,20),p(10,23),p(7,20)];
  for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]])expect(solveCurve('circle3p',order.map(i=>points[i]))?.geometry).toEqual({type:'CIRCLE',center:p(10,20),radius:3});
});
it.each([
  ['CCW minor',[p(10,0),p(0,10),p(-10,0)],Math.PI,0,Math.PI],
  ['CW minor',[p(10,0),p(0,-10),p(-10,0)],-Math.PI,Math.PI,0],
  ['CCW major',[p(10,0),p(0,10),p(0,-10)],1.5*Math.PI,0,1.5*Math.PI],
  ['CW major',[p(10,0),p(0,-10),p(0,10)],-1.5*Math.PI,.5*Math.PI,0],
] as const)('encodes %s with native CCW angles while retaining signed input sweep',(_name,points,sweep,start,end)=>{
  const result=solveCurve('arc3p',[...points])!;expect(result.geometry.type).toBe('ARC');
  if(result.geometry.type!=='ARC')throw Error('ARC required');
  expect(result.geometry.center).toEqual(p(0,0));near(result.geometry.radius,10);near(result.signedSweep!,sweep);near(result.geometry.startAngle,start);near(result.geometry.endAngle,end);near(arcSweep(result.geometry),Math.abs(sweep));
});
it('CCW zero-crossing contains the through point and excludes the complementary arc',()=>{
  const q=Math.SQRT1_2*10,r=solveCurve('arc3p',[p(q,-q),p(10,0),p(q,q)])!;
  if(r.geometry.type!=='ARC')throw Error('ARC required');near(r.signedSweep!,Math.PI/2);expect(angleOnArc(0,r.geometry)).toBe(true);expect(angleOnArc(Math.PI,r.geometry)).toBe(false);
});
it.each(['arc3p','circle3p'] as const)('%s rejects collinear, repeated and near-collinear points',tool=>{
  for(const points of [[p(0,0),p(10,0),p(20,0)],[p(0,0),p(10,0),p(0,0)],[p(0,0),p(1e-8,0),p(0,1)],[p(0,0),p(500,1e-7),p(1000,0)]])expect(solveCurve(tool,points)).toBeNull();
});
it.each(['circle2p','circle3p','arc3p'] as const)('%s rejects nonfinite and out-of-range source coordinates',tool=>{
  for(const bad of [p(NaN,0),p(0,Infinity),p(1000001,0),p(0,-1000001)])expect(solveCurve(tool,[p(0,0),bad,p(10,10)])).toBeNull();
});
it('2P strictly enforces radius lower bound and accepts maximum radius',()=>{
  expect(solveCurve('circle2p',[p(0,0),p(2e-7,0)])).toBeNull();
  near(solveCurve('circle2p',[p(0,0),p(2.1e-7,0)])!.geometry.radius,1.05e-7);
  expect(solveCurve('circle2p',[p(-1e6,0),p(1e6,0)])?.geometry.radius).toBe(1e6);
  expect(solveCurve('circle2p',[p(-1e6,-1e6),p(1e6,1e6)])).toBeNull();
});
it('3P rejects a finite computed center beyond the coordinate bound',()=>{
  expect(solveCurve('circle3p',[p(999999,0),p(1e6,1),p(999999,2)])?.geometry.center).toEqual(p(999999,1));
  expect(solveCurve('circle3p',[p(999999,0),p(999998,2),p(999999,4)])).toBeNull();
});
it('3P rejects radius above 1e6 with center still in range',()=>{
  expect(solveCurve('circle3p',[p(-1e6,-1e6),p(1e6,-1e6),p(1e6,1e6)])).toBeNull();
});
it('translated small geometry remains stable near the WCS limit',()=>{
  const r=solveCurve('circle3p',[p(999999.125,999999),p(999999,999999.125),p(999998.875,999999)])!;
  expect(r.geometry.center).toEqual(p(999999,999999));near(r.geometry.radius,.125);
});
it('altitude tolerance is relative to longest edge, independent of point order',()=>{
  for(const y of [4e-7,6e-7]){
    const points=[p(0,0),p(250,y),p(500,0)];
    for(const order of [[0,1,2],[2,1,0],[1,0,2]])expect(solveCurve('arc3p',order.map(i=>points[i]))).toBeNull(); // radius also exceeds bound
  }
  expect(solveCurve('circle3p',[p(0,0),p(.001,.001),p(.002,0)])).not.toBeNull();
});
it('partial candidates validate every pair before the final solve',()=>{
  expect(curveCandidateValid('arc3p',[p(0,0)],p(0,0))).toBe(false);
  expect(curveCandidateValid('arc3p',[p(0,0)],p(1,0))).toBe(true);
  expect(curveCandidateValid('arc3p',[p(0,0),p(1,0)],p(0,0))).toBe(false);
  expect(curveCandidateValid('arc3p',[p(0,0),p(1,0)],p(2,0))).toBe(false);
  expect(curveCandidateValid('circle2p',[p(0,0)],p(1e-7,0))).toBe(false);
});
it('isolates absolute and longest-edge altitude guards while radius/center remain in range',()=>{
  for(const [length,x,threshold] of [[.01,.005,1e-7],[1000,.001,1e-6]]){
    for(const order of [[0,1,2],[2,1,0],[1,0,2]]){
      const below=[p(0,0),p(x,threshold*.99),p(length,0)],above=[p(0,0),p(x,threshold*1.01),p(length,0)];
      expect(solveCurve('circle3p',order.map(i=>below[i]))).toBeNull();expect(solveCurve('circle3p',order.map(i=>above[i]))).not.toBeNull();
    }
  }
});

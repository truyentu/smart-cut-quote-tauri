import type {MiniCadSession} from './session';
import {curvePointCount,type CurveTool} from './curveGeometry';
const fmt=(n:number)=>Number(n.toFixed(6)).toString();
export function CurvePanel({session,tool,input,onChange,onClear}:{session:MiniCadSession;tool:CurveTool;input:string;onChange:(text:string)=>void;onClear:()=>void}){
  const state=session.getSnapshot(),candidate=session.getInputCandidate(),result=session.curvePreview(candidate?.point??null);
  const labels=tool==='arc3p'?['Start','Through','End']:tool==='circle2p'?['Đầu đường kính 1','Đầu đường kính 2']:['Điểm chu vi 1','Điểm chu vi 2','Điểm chu vi 3'];
  return <section className="cad-curve-panel" aria-label="Draw curve">
    <h2>{tool==='arc3p'?'Arc 3P':tool==='circle2p'?'Circle 2P':'Circle 3P'}</h2>
    <p>Bước {state.points.length+1}/{curvePointCount(tool)} · {labels[state.points.length]}</p>
    <ol>{state.points.map((p,i)=><li key={i}>{labels[i]}: {fmt(p.x)}, {fmt(p.y)}</li>)}</ol>
    <label>Điểm WCS XY · mm<input aria-label="Curve point (mm)" value={input} onChange={e=>onChange(e.target.value)} placeholder="x,y / @dx,dy / @d&lt;góc" autoComplete="off"/></label>
    <div className="cad-curve-actions"><button aria-label="Preview curve point" onClick={()=>session.previewInput(input)}>Xem trước</button><button aria-label="Accept curve point" disabled={!candidate} onClick={()=>{session.acceptInput();onClear();}}>Nhận điểm</button><button aria-label="Curve Back" onClick={()=>{session.backCurve();onClear();}}>Quay lại</button><button aria-label="Cancel curve" onClick={()=>{session.cancel();onClear();}}>Hủy</button></div>
    {result&&<output aria-label="Curve geometry preview">Center: {fmt(result.geometry.center.x)}, {fmt(result.geometry.center.y)}<br/>R: {fmt(result.geometry.radius)} mm{result.signedSweep!==undefined&&<><br/>{result.signedSweep>0?'CCW':'CW'} {fmt(Math.abs(result.signedSweep)*180/Math.PI)}°</>}</output>}
    <small>Relative từ điểm cuối đã nhận. Back bỏ candidate trước, rồi điểm cuối. Esc/Undo hủy toàn bộ lệnh.</small>
  </section>;
}

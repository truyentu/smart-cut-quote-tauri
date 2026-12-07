import type {CADEntity} from '../../lib/dxf-editor/types';
import {useEditorStore} from '../../lib/dxf-editor/store';
import {getLayerDocument} from './layerDocument';
import {allMatchFields,geometryDraft,editGeometry,matchGeneral,advancedEditable,viewVisible,type GeometryDraft,type MatchFields} from './advancedProperties';
export type AdvancedMode='view'|'match'|'geometry';
export interface AdvancedState {open:boolean;mode:AdvancedMode;mask:ReadonlySet<string>|null;source:string;fields:MatchFields;draft:GeometryDraft|null;preview:CADEntity[]|null}
export const initialAdvancedState=():AdvancedState=>({open:false,mode:'view',mask:null,source:'',fields:{...allMatchFields},draft:null,preview:null});
const store=()=>useEditorStore.getState();
export function createAdvancedController(changed:(s:AdvancedState)=>void,message:(s:string)=>void,commit:(name:string,map:Map<string,CADEntity>)=>unknown,begin:()=>void,viewChanged:()=>void,blocked:()=>boolean){
  let state=initialAdvancedState();
  const signature=()=>[...store().selectedIds].sort().join('\0');
  const context=()=>({map:store().entities,doc:getLayerDocument(store().entities),selection:signature(),mask:state.mask});
  let seen=context(),previewContext:ReturnType<typeof context>|null=null;
  const equal=(c:ReturnType<typeof context>)=>c.map===store().entities&&c.doc===getLayerDocument(store().entities)&&c.selection===signature()&&c.mask===state.mask;
  const update=(patch:Partial<AdvancedState>)=>{state={...state,...patch};changed(state);};
  const hydrate=()=>{const ids=[...store().selectedIds],e=ids.length===1?store().entities.get(ids[0]):undefined;return e?geometryDraft(e):null;};
  function invalidate(){previewContext=null;update({preview:null});}
  function sync(){if(!equal(seen)){seen=context();previewContext=null;update({preview:null,draft:hydrate()});}}
  function cancel(){previewContext=null;seen=context();update({mode:'view',draft:null,preview:null});}
  function close(){cancel();update({open:false});}
  function open(mode:AdvancedMode='view'){if(blocked())return;begin();seen=context();update({open:true,mode,source:'',fields:{...allMatchFields},draft:hydrate(),preview:null});}
  function isVisible(e:CADEntity){return viewVisible(e,getLayerDocument(store().entities),state.mask);}
  function prune(){const ids=[...store().selectedIds].filter(id=>{const e=store().entities.get(id);return !!e&&isVisible(e);});if(ids.length!==store().selectedIds.size)store().setSelection(ids);}
  function maskChanged(mask:ReadonlySet<string>|null){const wasOpen=state.open;begin();previewContext=null;update({open:wasOpen,mask,mode:'view',draft:null,preview:null});prune();seen=context();viewChanged();}
  function isolate(){if(blocked())return;const entities=[...store().selectedIds].map(id=>store().entities.get(id)).filter((e):e is CADEntity=>!!e&&isVisible(e));if(!entities.length){message('Chọn ít nhất một object đang hiển thị để Isolate.');return;}maskChanged(new Set(entities.map(e=>e.layer)));message('Isolate view: không đổi layer flags/current/history.');}
  function restore(){if(blocked())return;maskChanged(null);message('Restore view: giữ nguyên On/Freeze/Lock; không phục hồi selection đã bỏ.');}
  function preview(){if(blocked()||state.mode==='view')return;sync();invalidate();try{
    const map=store().entities,ids=[...store().selectedIds];let result:CADEntity[];
    if(state.mode==='match')result=matchGeneral(map,state.source,ids,state.fields,state.mask);
    else{const e=ids.length===1?map.get(ids[0]):undefined;if(!e||!state.draft)throw Error('Chọn đúng một LINE/CIRCLE/ARC để sửa geometry.');advancedEditable(e,getLayerDocument(map),state.mask);result=[editGeometry(e,state.draft)];}
    if(result.every(e=>map.get(e.id)===e)){message('Không có thay đổi (no-op); giữ history.');return;}
    previewContext=context();update({preview:result});message('Advanced: xem trước '+result.length+' object; Apply ghi một transaction.');
  }catch(cause){message(cause instanceof Error?cause.message:String(cause));}}
  function candidate(){return previewContext&&equal(previewContext)?state.preview:null;}
  function apply(){if(blocked())return;const result=candidate();if(!result){invalidate();message('Context/preview đã đổi; Xem trước lại.');return;}const after=new Map(store().entities);result.forEach(e=>after.set(e.id,e));const name=state.mode==='match'?'MATCH PROPERTIES':'GEOMETRY PROPERTIES';commit(name,after);cancel();prune();message(name+': Đã Apply một transaction.');}
  return {open,close,cancel,sync,preview,candidate,apply,isolate,restore,isVisible,prune,clearPreview:()=>{if(state.preview)invalidate();},pending:()=>state.open&&state.mode!=='view',
    editGeometry:(patch:Partial<GeometryDraft>)=>{if(blocked())return;sync();invalidate();update({draft:{...(state.draft??{start:'',end:'',center:'',radius:''}),...patch}});},
    setSource:(source:string)=>{if(blocked())return;invalidate();update({source,draft:hydrate()});},
    setFields:(fields:Partial<MatchFields>)=>{if(blocked())return;invalidate();update({fields:{...state.fields,...fields},draft:hydrate()});},
    reset:()=>{state=initialAdvancedState();previewContext=null;seen=context();changed(state);},getSnapshot:()=>state};
}

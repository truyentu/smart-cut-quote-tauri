import {useEditorStore} from '../../lib/dxf-editor/store';
import type {CADEntity} from '../../lib/dxf-editor/types';
import {applyProperties,createLayer,deleteLayer,editLayer,effectiveEntity,getLayerDocument,makeCurrent,type GeneralPatch,type GeneralStyle} from './layerDocument';
export interface LayerUi {manager:boolean;filter:string;editing:string|null;draft:(GeneralStyle & {name:string})|null;properties:GeneralPatch|null;deleteId:string|null;displayWeight:boolean}
export const initialLayerUi = ():LayerUi => ({manager:false,filter:'',editing:null,draft:null,properties:null,deleteId:null,displayWeight:false});
const store=()=>useEditorStore.getState();
export function createLayerController(changed:(value:LayerUi)=>void,message:(value:string)=>void,commit:(name:string,map:Map<string,CADEntity>)=>unknown,idle:()=>boolean,visible=(e:CADEntity)=>effectiveEntity(e,getLayerDocument(store().entities)).visible,beforeEdit=()=>{}) {
  let state=initialLayerUi();
  let context:{map:Map<string,CADEntity>;selection:string}|null=null;
  const signature=()=>[...store().selectedIds].sort().join('\0');
  const update=(patch:Partial<LayerUi>)=>{state={...state,...patch};changed(state);};
  const capture=()=>{context??={map:store().entities,selection:signature()};};
  function cancelPending() {context=null;update({draft:null,properties:null,deleteId:null,...(state.editing==='new'?{editing:null}:{})});}
  function sync() {if(context && (context.map!==store().entities || context.selection!==signature())){cancelPending();message('Context đã đổi; đã hủy các trường chưa Apply.');}}
  const pending=()=>!!(state.draft||state.properties||state.deleteId);
  function run(name:string,operation:()=>Map<string,CADEntity>,confirm=false) {
    if(state.deleteId && !confirm)return;
    if(!idle()){message('Kết thúc/hủy lệnh hiện tại trước khi sửa layer/properties.');return;}
    if(context && (context.map!==store().entities || context.selection!==signature())){sync();return;}
    try {
      const before=store().entities,after=operation();cancelPending();
      if(after===before){message('Không có thay đổi; giữ nguyên history.');return;}
      commit(name,after);message(name+': Đã Apply một transaction.');
    }catch(error){message(error instanceof Error?error.message:String(error));}
  }
  function pickLayer(id:string) {if(state.deleteId)return;cancelPending();update({editing:id});}
  function stageLayer(patch:Partial<GeneralStyle & {name:string}>) {
    if(state.deleteId || !state.editing)return;sync();capture();
    const layer=getLayerDocument(store().entities).layers.get(state.editing);
    const base=state.draft??(layer?{name:layer.name,color:layer.color,lineType:layer.lineType,lineWeight:layer.lineWeight}:{name:'',color:'#ffffff',lineType:'Continuous',lineWeight:'0.25'});
    update({draft:{...base,...patch}});
  }
  function newLayer(){if(state.deleteId)return;cancelPending();update({editing:'new'});stageLayer({name:''});}
  function stageProperties(patch:GeneralPatch) {
    beforeEdit();
    if(state.deleteId)return;sync();capture();const next={...state.properties,...patch};
    for(const key of Object.keys(next) as (keyof GeneralPatch)[])if(next[key]==='')delete next[key];
    update({properties:Object.keys(next).length?next:null});
  }
  function applyLayer(){if(!state.draft||!state.editing)return;const id=state.editing,draft=state.draft;const {name,...style}=draft;run(id==='new'?'NEW LAYER':'LAYER STYLE',()=>id==='new'?createLayer(store().entities,name,style):editLayer(store().entities,id,draft));}
  function applyGeneral(){if(!state.properties)return;const patch=state.properties;run('PROPERTIES',()=>{if([...store().selectedIds].some(id=>{const e=store().entities.get(id);return !e||!visible(e);}))throw Error('Selection bị ẩn bởi view mask.');return applyProperties(store().entities,[...store().selectedIds],patch);});}
  function toggle(id:string,key:'on'|'frozen'|'locked'){const layer=getLayerDocument(store().entities).layers.get(id);if(layer)run('LAYER '+key.toUpperCase(),()=>editLayer(store().entities,id,{[key]:!layer[key]}));}
  function current(id:string){run('CURRENT LAYER',()=>makeCurrent(store().entities,id));}
  function requestDelete(id:string) {
    if(state.deleteId)return;
    const doc=getLayerDocument(store().entities),layer=doc.layers.get(id);
    if(!layer||layer.reserved||layer.external||doc.current===id||[...store().entities.values()].some(e=>e.layer===id)){message('Chỉ xóa layer trống, không current, không reserved/xref.');return;}
    cancelPending();capture();update({deleteId:id});
  }
  function confirmDelete(){const id=state.deleteId;if(id)run('DELETE LAYER',()=>deleteLayer(store().entities,id),true);}
  function prune(ids:Set<string>,map:Map<string,CADEntity>) {const doc=getLayerDocument(map);return new Set([...ids].filter(id=>{const e=map.get(id);return e && effectiveEntity(e,doc).visible;}));}
  return {open:()=>{beforeEdit();cancelPending();update({manager:true});},close:()=>{cancelPending();update({manager:false,editing:null});},
    reset:()=>{context=null;state=initialLayerUi();changed(state);},
    pickLayer,newLayer,stageLayer,stageProperties,applyLayer,applyGeneral,toggle,current,requestDelete,confirmDelete,cancelPending,sync,pending,prune,
    filter:(filter:string)=>update({filter}),displayWeight:(displayWeight:boolean)=>update({displayWeight}),
    getSnapshot:()=>state,modal:()=>!!state.deleteId,
  };
}

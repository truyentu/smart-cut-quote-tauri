import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer,createServerModuleRunner} from 'vite';

// Each run mutates only an isolated source copy, never the served app.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const dir=path.resolve(root,process.argv[2]??('debug_output/cad-mvp/hmr-session-'+Date.now()));
const app=path.join(dir,'sandbox/smart-cut-quote');
await fs.mkdir(app,{recursive:true});
await fs.cp(path.join(root,'smart-cut-quote/src'),path.join(app,'src'),{recursive:true,errorOnExist:true,force:false});
await fs.copyFile(path.join(root,'smart-cut-quote/package.json'),path.join(app,'package.json'));
await fs.symlink(path.join(root,'smart-cut-quote/node_modules'),path.join(app,'node_modules'),'junction');
const entry=path.join(app,'hmr-entry.ts');
await fs.writeFile(entry,`
import * as cad from './src/components/mini-cad/workspaceSession';
import * as layer from './src/components/mini-cad/layerDocument';
import {useEditorStore} from './src/lib/dxf-editor/store';
import * as dxf from './src/components/mini-cad/dxfDocument';
import * as styles from './src/components/mini-cad/dxfStyles';
globalThis.__cadHmrProbe={cad,layer,useEditorStore,dxf,styles,generation:(globalThis.__cadHmrProbe?.generation??0)+1};
if(import.meta.hot)import.meta.hot.accept();
`);
const server=await createServer({root:app,configFile:false,logLevel:'warn',
  resolve:{dedupe:['react','react-dom','zustand'],alias:{'@smart-cut/core':path.join(root,'packages/core/src')}},
  server:{port:0,host:'127.0.0.1',fs:{allow:[root]}},
  environments:{ssr:{dev:{hot:true}}},
});
let runner,detach;const checks=[],errors=[];
function check(name,fn){try{fn();checks.push({name,result:'PASS'});}catch(e){checks.push({name,result:'FAIL',error:e.message});errors.push(e);}}
const probe=()=>globalThis.__cadHmrProbe,store=()=>probe().useEditorStore.getState();
async function update(file){
  const before=probe().generation,p=path.join(app,'src/components/mini-cad',file);
  const content=await fs.readFile(p,'utf8');
  await fs.writeFile(p,content+'\n// isolated HMR regression '+Date.now()+'\n');
  const limit=Date.now()+20000;
  while(probe().generation===before&&Date.now()<limit)await new Promise(r=>setTimeout(r,20));
  assert.ok(probe().generation>before,'Vite did not deliver HMR update for '+file);
  console.log('HMR delivered:',file,'generation',probe().generation);
}
try{
 await server.listen();runner=createServerModuleRunner(server.environments.ssr);
 await runner.import('/hmr-entry.ts');
 assert.ok(probe());
 const cad=probe().cad,layer=probe().layer;
 let notifications=0;
 const unsubscribe=cad.subscribeCadWorkspace(()=>{notifications++;});
 const legacy=store();detach=cad.attachCadWorkspace();
 const a=cad.getCadWorkspace();['LINE','0,0','20,0',''].forEach(a.controller.submit);
 a.controller.layers.newLayer();a.controller.layers.stageLayer({name:'CUT_HMR',color:'#ff0000',lineType:'Dashed'});a.controller.layers.applyLayer();
 const aMap=store().entities,aHistory=store().undoStack,aDoc=layer.getLayerDocument(aMap);
 cad.createCadDrawing();const b=cad.getCadWorkspace();
 ['CIRCLE','50,40','5'].forEach(b.controller.submit);
 store().setSelection([...store().entities.keys()]);store().setCamera({x:123,y:-45,zoom:7});
 const bMap=store().entities,bHistory=store().undoStack,bCamera=store().camera,bSelection=store().selectedIds,bSettings=store().settings;
 const content=probe().dxf.writeDxfCopy(null,[...bMap.values()],layer.getLayerDocument(bMap));
 const source={path:'memory-hmr-source.dxf',sha256:createHash('sha256').update(content).digest('hex'),document:probe().dxf.inspectDxf(content).document};
 // Metadata-only source/receipt assertions: no native disk write is performed.
 b.source=source;b.notice='HMR retained notice';
 const receipt={path:'memory-export.dxf',sha256:source.sha256,content,documentId:b.id,entities:bMap};b.lastExport=receipt;
 const tabs=cad.getCadTabs(),token=cad.getCadContextToken();
 const handoff={handoffId:'isolated-hmr-handoff'};cad.queueQuoteEdit(handoff);
 await update('dxfStyles.ts');
 check('parser/writer dependency HMR retains exact active workspace/tabs',()=>{assert.equal(probe().cad.getCadWorkspace(),b);assert.equal(probe().cad.getCadTabs(),tabs);});
 check('active store geometry/history/camera/selection/settings retain identity',()=>{assert.equal(store().entities,bMap);assert.equal(store().undoStack,bHistory);assert.equal(store().camera,bCamera);assert.equal(store().selectedIds,bSelection);assert.equal(store().settings,bSettings);});
 check('old context is invalidated across HMR',()=>assert.ok(probe().cad.getCadContextToken()>token));
 check('old and new module APIs share the same tab registry',()=>assert.equal(cad.getCadTabs(),probe().cad.getCadTabs()));
 check('source, export receipt and notice retain exact ownership',()=>{assert.equal(probe().cad.getCadWorkspace().source,source);assert.equal(b.lastExport,receipt);assert.equal(b.notice,'HMR retained notice');});
 check('quote handoff retains exact identity across dependency reload',()=>assert.equal(probe().cad.getQuoteEditHandoff(handoff.handoffId),handoff));
 check('active and inactive drawings remain dirty',()=>{assert.equal(probe().cad.cadTabIsDirty(a.id),true);assert.equal(probe().cad.cadTabIsDirty(b.id),true);});
 check('switch remains attached and restores inactive map/history/layer metadata',()=>{probe().cad.switchCadDrawing(a.id);assert.equal(store().entities,aMap);assert.equal(store().undoStack,aHistory);assert.equal(probe().layer.getLayerDocument(aMap),aDoc);});
 await update('layerDocument.ts');
 check('layer module HMR retains the original metadata WeakMap for old snapshots',()=>assert.equal(probe().layer.getLayerDocument(aMap),aDoc));
 if(errors.length)throw new AggregateError(errors,'Initial HMR preservation assertions failed');
 // Repeat updates of the state owners and controller dependency, not just the writer.
 for(const file of ['workspaceSession.ts','layerDocument.ts','session.ts','dxfDocument.ts','dxfStyles.ts']){
   const token=probe().cad.getCadContextToken();await update(file);
   check(file+' retains both dirty tabs, layer metadata and controller',()=>{
     assert.equal(probe().cad.getCadTabs(),tabs);assert.equal(probe().cad.getCadWorkspace(),a);
     assert.equal(store().entities,aMap);assert.equal(probe().layer.getLayerDocument(aMap),aDoc);
     assert.equal(probe().cad.cadTabIsDirty(a.id),true);assert.equal(probe().cad.cadTabIsDirty(b.id),true);
     assert.ok(probe().cad.getCadContextToken()>token);
   });
 }
 check('retained commands execute Undo/Redo after layer metadata module reload',()=>{
   a.controller.undo();assert.equal(probe().layer.getLayerDocument(store().entities).layers.size,1);
   a.controller.redo();assert.deepEqual(store().entities,aMap);assert.equal(probe().layer.getLayerDocument(store().entities),aDoc);
   a.controller.undo();a.controller.undo();assert.equal(store().entities.size,0);a.controller.redo();a.controller.redo();assert.deepEqual(store().entities,aMap);
   probe().cad.switchCadDrawing(b.id);b.controller.undo();assert.equal(store().entities.size,0);b.controller.redo();assert.deepEqual(store().entities,bMap);
 });
 check('pre-update detach closure restores legacy store; new module reattaches same tabs',()=>{
   detach();detach=undefined;assert.equal(store().entities,legacy.entities);
   detach=probe().cad.attachCadWorkspace();assert.equal(probe().cad.getCadWorkspace(),b);assert.equal(probe().cad.getCadTabs(),tabs);
 });
 detach();detach=undefined;
 const retained=b.retained,tokenDetached=probe().cad.getCadContextToken();await update('workspaceSession.ts');
 check('route-detached HMR retains saved snapshot and reattaches without detached error',()=>{
   assert.equal(probe().cad.getCadWorkspace(),b);assert.equal(b.retained,retained);assert.ok(probe().cad.getCadContextToken()>tokenDetached);
   detach=probe().cad.attachCadWorkspace();assert.equal(store().entities,retained.entities);
 });
 check('new and close after HMR do not drop old dirty tabs',()=>{
   const id=probe().cad.createCadDrawing();assert.equal(probe().cad.getCadTabs().length,3);
   assert.ok(!tabs.some(tab=>tab.id===id));
   assert.equal(probe().cad.closeCadDrawing(a.id),false);assert.equal(probe().cad.closeCadDrawing(id),true);
   assert.equal(probe().cad.getCadTabs().length,2);
 });
 check('pre-reload workspace listeners and unsubscribe remain effective',()=>{
   const before=notifications,id=probe().cad.createCadDrawing();assert.ok(notifications>before);
   unsubscribe();const after=notifications;assert.equal(probe().cad.closeCadDrawing(id),true);assert.equal(notifications,after);
 });
 check('Open after HMR attaches a separate source without dropping existing dirty documents',()=>{
   probe().cad.openCadSource(source);const opened=probe().cad.getCadWorkspace();
   assert.notEqual(opened,b);assert.equal(opened.source,source);assert.equal(store().entities.size,1);
   assert.equal(probe().cad.getCadTabs().length,3);assert.equal(probe().cad.cadIsDirty(),false);
   assert.equal(probe().cad.closeCadDrawing(opened.id),true);assert.equal(probe().cad.getCadTabs().length,2);
 });
 check('layer revision counter continues monotonically after reload',()=>{
   const next=probe().layer.createLayer(aMap,'AFTER_HMR',{});
   assert.ok(probe().layer.getLayerDocument(next).revision>aDoc.revision);
 });
 if(errors.length)throw new AggregateError(errors,'HMR regression assertions failed');
}catch(e){console.error(e);process.exitCode=1;}
finally{
 try{detach?.();}catch(e){console.error('detach:',e.message);}
 await runner?.close();await server.close();
 const result={at:new Date().toISOString(),evidenceLayer:'real Vite7 SSR HMR transport/module re-evaluation; no native UI or file I/O',checks};
 await fs.writeFile(path.join(dir,'hmr-result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({checks:checks.length,passed:checks.filter(c=>c.result==='PASS').length,failed:checks.filter(c=>c.result==='FAIL').length}));
}
// Imported app services may own background timers. This isolated test process has
// written its evidence and closed its own Vite resources; do not keep it alive.
process.exit(process.exitCode??0);

// Exercise the actual stamp revision handler with synthetic blobs (no codec or device).
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
let ts;try{ts=require('../studio-ui/node_modules/typescript')}catch{ts=require('typescript')}
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'studio-ui/src/App.tsx'),'utf8');
const start=src.indexOf('  const updateSelectedStampConfig='),end=src.indexOf('  const selectedStampConfig=',start);
assert.ok(start>=0&&end>start);
const code=ts.transpileModule(src.slice(start,end)+'\nmodule.exports=updateSelectedStampConfig;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const raw=new Blob(['original bytes'],{type:'video/mp4'}),derived=new Blob(['stamped bytes'],{type:'video/mp4'});
function fixture(item){
 let current=item, warnings=0, writes=0;
 const mod={exports:{}};
 vm.runInNewContext(code,{module:mod,activeMedia:item,watermarkConfig:{perPhotoOverrideEnabled:true},
   updateWatermarkConfig(){},alert(){warnings++;},mediaTimemarkCode:()=> 'CODE',
   persistMediaRevision:(id,fn)=>{assert.equal(id,current.id);current=fn(current);writes++;},
   URL:{createObjectURL:blob=>{assert.equal(blob,raw);return 'blob:original'},revokeObjectURL(){}},window:{setTimeout(){}}
 });
 return {change:mod.exports,get item(){return current},get warnings(){return warnings},get writes(){return writes}};
}
const imported={id:'import-1',kind:'video',rawBlob:raw,stampedBlob:derived,isStamped:true,stampedConfig:{templateId:'timemark'},url:'blob:derived'};
const old=fixture(imported);old.change({templateId:'none'});
assert.equal(old.item.rawBlob,raw);assert.equal(old.item.stampedBlob,undefined);assert.equal(old.item.stampedConfig,undefined);
assert.equal(old.item.isStamped,false);assert.equal(old.item.url,'blob:original');assert.equal(old.item.watermarkOverride.templateId,'none');
const next=fixture(old.item);next.change({templateId:'timemark'});assert.equal(next.writes,1);assert.equal(next.warnings,0);
const locked=fixture({...imported,stampedBlob:undefined,captureWatermark:{templateId:'timemark'}});
locked.change({templateId:'none'});assert.equal(locked.warnings,1);assert.equal(locked.writes,0);
assert.equal(locked.item.rawBlob,raw);
const photo=fixture({...imported,kind:'photo'});photo.change({templateId:'none'});assert.equal(photo.item.isStamped,true);
assert.ok(src.includes('stampedBlob:stamped,isStamped:false,stampedConfig:stampConfig'));
assert.ok(src.includes('catch(error){URL.revokeObjectURL(updated.url);failure={error};return;}'));
console.log('PASS imported video revision: old cached flag cleared, repeat edits allowed, camera baked original locked, raw bytes retained');

 // Exercise the actual queued callback, including edits and trash races.
const hs=src.indexOf('  const persistStampedVideo='),he=src.indexOf('  /** Per-photo settings',hs);
assert.ok(hs>=0&&he>hs);
const hc=ts.transpileModule(src.slice(hs,he)+'\nmodule.exports=persistStampedVideo;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function race(){
 const item={id:'v',kind:'video',rawBlob:raw,url:'blob:raw',title:'old'};
 const state={writes:[],revoked:[],items:[item],targets:[item],fail:false,hold:null};
 const pendingMediaRef={current:new Map()},mediaSnapshotRef={current:[item]},mediaWriteQueueRef={current:new Map()},deletingMediaIdsRef={current:new Set()};
 const mod={exports:{}};
 vm.runInNewContext(hc,{module:mod,pendingMediaRef,mediaSnapshotRef,mediaWriteQueueRef,deletingMediaIdsRef,
   storeMedia:async v=>{state.writes.push(v);if(state.hold)await state.hold;if(state.fail)throw Error('quota');},
   setMediaItems:f=>state.items=f(state.items),setExportTargetItems:f=>state.targets=f(state.targets),
   URL:{createObjectURL:()=> 'blob:derived',revokeObjectURL:u=>state.revoked.push(u)},window:{setTimeout(){}}});
 return {item,state,pendingMediaRef,mediaSnapshotRef,mediaWriteQueueRef,deletingMediaIdsRef,save:mod.exports,
   edit(){const newer={...item,title:'new'};pendingMediaRef.current.set(item.id,newer);mediaSnapshotRef.current=[newer];state.items=[newer];return newer;}};
}
(async()=>{
 const cfg={templateId:'timemark'};
 const a=race();await a.save(a.item,derived,cfg);
 assert.equal(a.state.items[0].rawBlob,raw);assert.equal(a.state.items[0].stampedBlob,derived);
 assert.equal(a.state.targets[0],a.state.items[0]);
 const b=race();b.edit();await assert.rejects(b.save(b.item,derived,cfg),/đã thay đổi/);assert.equal(b.state.writes.length,0);
 const c=race();c.deletingMediaIdsRef.current.add('v');await assert.rejects(c.save(c.item,derived,cfg));assert.equal(c.state.writes.length,0);
 const d=race();let release;d.state.hold=new Promise(r=>release=r);
 const saving=d.save(d.item,derived,cfg);const rejection=assert.rejects(saving,/đã thay đổi/);
 await Promise.resolve();assert.equal(d.state.writes.length,1);
 const queued=d.mediaWriteQueueRef.current.get('v');assert.ok(queued);
 d.deletingMediaIdsRef.current.add('v');release();await queued;await rejection;
 assert.equal(d.state.items[0],d.item);assert.deepEqual(d.state.revoked,['blob:derived']);
 const e=race();e.state.fail=true;await assert.rejects(e.save(e.item,derived,cfg),/quota/);
 await e.mediaWriteQueueRef.current.get('v');assert.equal(e.state.items[0],e.item);assert.deepEqual(e.state.revoked,['blob:derived']);
 const f=race();let unblock;f.mediaWriteQueueRef.current.set('v',new Promise(r=>unblock=r));
 const pending=f.save(f.item,derived,cfg);const failed=assert.rejects(pending);f.edit();unblock();await failed;assert.equal(f.state.writes.length,0);
 const g=race();g.mediaSnapshotRef.current=[{...g.item}];await assert.rejects(g.save(g.item,derived,cfg));assert.equal(g.state.writes.length,0);
 console.log('PASS queued video derivative: stale metadata, deletion before/during write, restored identity, quota failure, ordered write');
})().catch(e=>{console.error(e);process.exitCode=1;});

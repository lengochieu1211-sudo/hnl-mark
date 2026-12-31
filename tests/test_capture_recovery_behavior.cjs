// Execute the actual recovery handlers from App.tsx with fault-injected dependencies.
// No physical Android, real IndexedDB, or browser download is claimed.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
let ts;try{ts=require('../studio-ui/node_modules/typescript')}catch{ts=require('typescript')}
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'studio-ui/src/App.tsx'),'utf8');
const start=src.indexOf('  const retainFailedCapture='),end=src.indexOf('  // Never show a captured original',start);
assert.ok(start>=0&&end>start);
const code=ts.transpileModule(src.slice(start,end)+'\nmodule.exports={retainFailedCapture,clearRecovery,recoverCapture};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function fixture(android=true){
 const state={items:[],busy:false,downloaded:false,serial:0,revoke:[],writes:[],exports:[],failStore:true,failExport:true};
 const recoveryRef={current:null},recoveryBusyRef={current:false},savedIds={current:new Set()};
 const mod={exports:{}};
 const ctx={module:mod,recoveryRef,recoveryBusyRef,savedIds,
 setRecoveryItem:v=>state.item=v,setRecoveryDownloaded:v=>state.downloaded=v,setRecoveryMessage:v=>state.msg=v,setRecoveryBusy:v=>state.busy=v,
 setMediaItems:f=>state.items=f(state.items),setActiveMediaId:v=>state.active=v,
 setWatermarkConfig:f=>{state.serial=f({photoCodeSeq:state.serial,autoTime:true}).photoCodeSeq;},
 nextPhotoSerialSequence:v=>v+1,localStorage:{setItem(){}},alert(){},
 URL:{revokeObjectURL:u=>state.revoke.push(u)},
 storeMedia:async item=>{state.writes.push(item);if(state.failStore)throw Error('QuotaExceededError');},
 isAndroidApk:()=>android,mediaExtension:()=> 'mp4',
 saveToDevice:async (blob,name)=>{state.exports.push({blob,name});if(state.failExport)throw Error('disk full');},
 Error,String,JSON};
 vm.runInNewContext(code,ctx);
 return {...mod.exports,state,recoveryRef,savedIds};
}
(async()=>{
 const item={id:'video-a',kind:'video',url:'blob:video',rawBlob:new Blob(['original bytes'],{type:'video/mp4'})};
 const a=fixture();a.retainFailedCapture(item,Error('quota'));
 assert.equal(a.recoveryRef.current,item);
 assert.throws(()=>a.retainFailedCapture({...item,id:'video-b'},Error('quota')));
 await a.recoverCapture(true);assert.equal(a.recoveryRef.current,item);assert.equal(a.state.items.length,0);assert.equal(a.state.busy,false);
 a.state.failStore=false;
 await Promise.all([a.recoverCapture(true),a.recoverCapture(true)]);
 assert.equal(a.state.writes.length,2);assert.equal(a.state.writes[1],item);assert.equal(a.state.items.length,1);assert.equal(a.state.serial,1);
 assert.equal(a.recoveryRef.current,null);assert.equal(a.savedIds.current.has(item.id),true);assert.equal(a.state.revoke.length,0);
 const b=fixture();b.retainFailedCapture(item,Error('quota'));await b.recoverCapture(false);
 assert.equal(b.recoveryRef.current,item);assert.equal(b.state.downloaded,false);assert.equal(b.state.revoke.length,0);
 b.state.failExport=false;await b.recoverCapture(false);
 assert.equal(b.state.exports[1].blob,item.rawBlob);assert.equal(b.recoveryRef.current,null);assert.equal(b.state.items.length,0);assert.equal(b.state.revoke[0],item.url);
 const c=fixture(false);c.retainFailedCapture(item,Error('quota'));c.state.failExport=false;await c.recoverCapture(false);
 assert.equal(c.recoveryRef.current,item);assert.equal(c.state.downloaded,true);assert.equal(c.state.revoke.length,0);
 c.clearRecovery({...item,id:'other'},false);assert.equal(c.recoveryRef.current,item);
 c.clearRecovery(item,false);assert.equal(c.recoveryRef.current,null);assert.equal(c.state.revoke[0],item.url);
 const cam=fs.readFileSync(path.join(root,'studio-ui/src/components/camera/CameraApkScreen.tsx'),'utf8');
 assert.ok(src.includes('captureBlocked={!!recoveryItem}')&&cam.includes('if(captureBlocked)return;'));
 console.log('PASS recovery fault injection: quota failure, retry, concurrent retry, native export failure/success, web confirmation, mismatched ID and capture guard');
})().catch(e=>{console.error(e);process.exitCode=1;});

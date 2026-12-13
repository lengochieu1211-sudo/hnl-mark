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
assert.ok(src.includes('catch(error){URL.revokeObjectURL(updated.url);throw error;}'));
console.log('PASS imported video revision: old cached flag cleared, repeat edits allowed, camera baked original locked, raw bytes retained');

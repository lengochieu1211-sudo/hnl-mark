import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {advanceScannerAuto,freshScannerAutoState,markScannerAutoCaptured,measureScannerAutoFrame,pauseScannerAuto,
 scannerAutoFinalFrameMatches,scannerAutoSceneDelta,scannerAutoQuadEligible} from '../studio-ui/src/services/scannerAutoCapture.ts';

const W=320,H=240;
const q=[{x:.14,y:.15},{x:.86,y:.15},{x:.86,y:.85},{x:.14,y:.85}];
const shifted=q.map(p=>({...p,x:p.x+.05}));
const tiny=q.map(p=>({x:.5+(p.x-.5)*.2,y:.5+(p.y-.5)*.2}));
const clipped=q.map((p,i)=>({...p,x:i===0?.003:p.x}));
function fixture(kind='text',dx=0){
 const data=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const px=x-dx,inside=px>W*.14&&px<W*.86&&y>H*.15&&y<H*.85;
  let v=inside?223:72;
  const text=inside&&px>62&&px<254&&y>55&&y<190&&y%15<3&&px%13<9;
  if(kind==='text'&&text)v=42;
  if(kind==='blank')v=inside?223:((x+y)%2?50:200);
  if(kind==='noise')v=inside?223+((x*37+y*59)%19)-9:72;
  if(kind==='dark')v=inside?(text?4:22):10;
  if(kind==='bright')v=252;
  if(kind==='absent')v=72;
  const i=(y*W+x)*4;data[i]=v;data[i+1]=v;data[i+2]=v;data[i+3]=255;
 }
 return {width:W,height:H,data};
}
function blurFrame(frame,r=4){
 const {data}=frame,copy=new Uint8ClampedArray(data.length);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let s=0,n=0;
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){s+=data[(Math.max(0,Math.min(H-1,y+j))*W+Math.max(0,Math.min(W-1,x+i)))*4];n++;}
  const k=(y*W+x)*4;copy[k]=copy[k+1]=copy[k+2]=s/n;copy[k+3]=255;
 }
 return {...frame,data:copy};
}
const sharp=measureScannerAutoFrame(fixture(),q),blank=measureScannerAutoFrame(fixture('blank'),q);
const noise=measureScannerAutoFrame(fixture('noise'),q);
const blurred=measureScannerAutoFrame(blurFrame(fixture()),q),dark=measureScannerAutoFrame(fixture('dark'),q),
 bright=measureScannerAutoFrame(fixture('bright'),q),absent=measureScannerAutoFrame(fixture('absent'),null),
 sameMiss={...sharp,quad:null},moved=measureScannerAutoFrame(fixture('text',16),shifted);
assert.ok(scannerAutoQuadEligible(q));assert.ok(!scannerAutoQuadEligible(tiny));assert.ok(!scannerAutoQuadEligible(clipped));
assert.ok(sharp.detail>blurred.detail);assert.ok(sharp.edgeFraction>blurred.edgeFraction);assert.equal(blank.detail,0);
assert.ok(scannerAutoSceneDelta(sharp.signature,absent.signature)>.045);
let state=freshScannerAutoState(),step;
const advance=(e,t,allowed=true)=>{step=advanceScannerAuto(state,e,t,allowed);state=step.state;return step;};
const reset=()=>state=freshScannerAutoState();
for(const [e,label] of [[dark,'light'],[bright,'light'],[blank,'blur'],[noise,'blur'],[blurred,'blur'],[absent,'searching'],
 [{...sharp,quad:tiny},'searching'],[{...sharp,quad:clipped},'searching']]){
 reset();for(const t of [100,800,1600,2400]){assert.equal(advance(e,t).status,label);assert.equal(step.capture,false);}
}
reset();for(const t of [100,800,1600,2400])assert.equal(advance(sharp,t,false).capture,false);
reset();assert.equal(advance(sharp,100).capture,false);assert.equal(advance(sharp,800).capture,false);
assert.equal(advance(sharp,1600).capture,true);assert.equal(step.status,'ready');
assert.ok(scannerAutoFinalFrameMatches(sharp,sharp));
assert.ok(!scannerAutoFinalFrameMatches(sharp,moved));assert.ok(!scannerAutoFinalFrameMatches(sharp,blurred));
assert.ok(!scannerAutoFinalFrameMatches(sharp,absent));assert.ok(!scannerAutoFinalFrameMatches(sharp,{...sharp,mean:NaN}));
state=markScannerAutoCaptured(state,sharp);
// Held same page, momentary estimate failure and stale/duplicate observations cannot shoot twice.
for(const t of [1800,2600,3400,4200]){assert.equal(advance(sharp,t).status,'next');assert.equal(step.capture,false);}
for(const t of [5000,5800])assert.equal(advance(sameMiss,t).status,'next');
assert.equal(advance(absent,6600).status,'next');
assert.equal(advance(absent,6600).status,'next'); // repeated timestamp
assert.equal(advance(sharp,7400).status,'next'); // same page returns; latch remains
assert.equal(advance(absent,8200).status,'next');
assert.equal(advance(absent,9000).status,'searching');assert.equal(state.latched,false);
assert.equal(advance(sharp,9800).capture,false);assert.equal(advance(sharp,10600).capture,false);
assert.equal(advance(sharp,11400).capture,true);
state=markScannerAutoCaptured(state,sharp);
state=pauseScannerAuto(state);assert.equal(state.latched,true);
assert.equal(advance(sharp,12200,false).capture,false);assert.equal(state.latched,true);
reset();advance(sharp,100);advance(moved,800);assert.equal(step.status,'moving');assert.equal(advance(moved,1600).capture,false);
assert.equal(advance(moved,2400).capture,true);
reset();advance(sharp,100);advance(sharp,900);state=pauseScannerAuto(state);
assert.equal(advance(sharp,1700).capture,false);assert.equal(advance(sharp,2500).capture,false);assert.equal(advance(sharp,3300).capture,true);
reset();advance(sharp,100);advance(sharp,900);assert.equal(advance(sharp,6000).capture,false);
reset();advance(sharp,100);advance(sharp,200);assert.equal(advance(sharp,300).capture,false); // dwell not just frame count
const ui=readFileSync(new URL('../studio-ui/src/components/scanner/DocumentScannerScreen.tsx',import.meta.url),'utf8');
assert.ok(ui.includes('const [scanAutoEnabled,setScanAutoEnabled]=useState(false)'));
assert.ok(ui.includes('scanAutoStateRef.current=freshScannerAutoState();toggleScannerAuto(false)'));
assert.ok(ui.includes("document.visibilityState!=='visible'")&&ui.includes('document.removeEventListener(\'visibilitychange\''));
assert.ok(ui.includes('waitForScannerFrame(video,lastVideoTime,lastPresentedFrames,requestAbort.signal)')); // fresh-frame gate before sampling
assert.ok(ui.includes('scanCameraAdjustments.current===0')&&ui.includes('!scanPendingFrames.current.length&&!scanFinishRequestedRef.current'));
assert.ok(ui.includes("scanSplitMode!=='one'")&&ui.includes("performance.now()-request.sampledAt>=1000"));
const shutter=ui.split('const captureScanFrame=async(request?:ScannerAutoRequest)=>')[1].split('const startScanCamera=')[0];
assert.ok(shutter.indexOf('scannerAutoFinalFrameMatches')<shutter.indexOf('scanPendingFrames.current.push'));
assert.ok(shutter.indexOf('scanPendingFrames.current.push')<shutter.indexOf('markScannerAutoCaptured'));
assert.ok(shutter.indexOf('finally{scanCaptureLock.current=false')>shutter.indexOf('scanPendingFrames.current.push'));
assert.ok(ui.includes("onClick={()=>void captureScanFrame()}"),'Manual shutter independent of auto');
assert.ok(ui.includes("toggleScannerAuto(false);setScanQueueError(message)"));
assert.ok(ui.includes("toggleScannerAuto(false);scanFinishRequestedRef.current=true"));
assert.ok(ui.includes("disabled={scanPendingCount>0} onClick={()=>{if(scanPendingFrames.current.length||scanSavingRef.current)return;"));
console.log('PASS Smart Scan auto: synthetic sharp/blur/dark/blank/clipped/small/motion, stable dwell, duplicate latch, explicit removal, pause, final-raster gate, manual & queue safety.');
console.log(JSON.stringify({sharpDetail:sharp.detail,blurredDetail:blurred.detail,sharpEdges:sharp.edgeFraction,blurredEdges:blurred.edgeFraction}));

// Exercise real HNL R65 detector output, not only hand-authored corners.
import {createRequire} from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url),ts=require('../studio-ui/node_modules/typescript');
const load=(name,imports={})=>{
 const js=ts.transpileModule(readFileSync(new URL('../studio-ui/src/services/'+name+'.ts',import.meta.url),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
 }).outputText;
 const mod={exports:{}};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:p=>{if(!(p in imports))throw Error(p);return imports[p];},
  Uint8Array,Uint32Array,Int32Array,Uint8ClampedArray,Float32Array,Blob,Math,Map,Set,Date,console,Number,Error,Array,TextEncoder,TextDecoder,setTimeout});
 return mod.exports;
};
const detector=load('documentScanner',{'./scannerEdits':load('scannerEdits'),'./scannerPrintLayout':load('scannerPrintLayout')});
const detectEvidence=kind=>{
 const frame=fixture(kind),found=detector.detectDocumentEdges(frame,'paper');
 return measureScannerAutoFrame(frame,found.confidence==='estimated'&&detector.validCorners(found.corners)?found.corners:null);
};
const realSharp=detectEvidence('text'),realBlank=detectEvidence('blank'),realAbsent=detectEvidence('absent');
assert.ok(realSharp.quad&&scannerAutoQuadEligible(realSharp.quad));
reset();advance(realSharp,100);advance(realSharp,800);assert.equal(advance(realSharp,1600).capture,true);
state=markScannerAutoCaptured(state,realSharp);
assert.equal(advance(realBlank,2400).status,'next','Blank paper is still a detected document, not removal');
assert.equal(advance(realAbsent,3200).status,'next');assert.equal(advance(realAbsent,4000).status,'searching');
reset();assert.equal(advance(realBlank,100).status,'blur');assert.equal(advance(realAbsent,900).status,'searching');
const sample=fixture(),benchStart=performance.now();
for(let i=0;i<100;i++)measureScannerAutoFrame(sample,q);
console.log('PASS existing R65 detector + automatic-shutter gate with synthetic paper/blank/empty scene; frame quality sampling avg '+((performance.now()-benchStart)/100).toFixed(2)+' ms (local synthetic benchmark).');

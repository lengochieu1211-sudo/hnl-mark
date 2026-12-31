/** Synthetic-only scan fidelity regression. No user documents/identity data. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('../studio-ui/node_modules/typescript'),root=path.join(__dirname,'../studio-ui/src/services');
const W=240,H=150;
const source=new Uint8ClampedArray(W*H*4);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
 let rgb=[242,230,192]; // pale patterned card paper
 if(y>20&&y<112&&x>20&&x<185&&y%12<4&&x%13<9)rgb=[58,55,51]; // text strokes
 if(x>195&&y>90)rgb=[160,35,42]; // color marking
 if(y<12)rgb=[250,249,248];
 const i=(y*W+x)*4;source.set([...rgb,255],i);
}
let lastQuality,lastPixels;
const ImageData=class{constructor(data,width,height){this.data=data;this.width=width;this.height=height}};
const document={createElement(){const c={width:0,height:0,pix:null,getContext(){return {
 setTransform(){},drawImage(){},getImageData(){const a=new Uint8ClampedArray(c.width*c.height*4);
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const k=(Math.floor(y*H/c.height)*W+Math.floor(x*W/c.width))*4;a.set(source.subarray(k,k+4),(y*c.width+x)*4)}
 return new ImageData(a,c.width,c.height)},putImageData(p){c.pix=p}
 }},toBlob(cb,type,quality){lastQuality=quality;lastPixels=c.pix;cb(new Blob([c.pix.data],{type}))}};return c}};
const load=(name,imports={})=>{const code=ts.transpileModule(fs.readFileSync(path.join(root,name+'.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;const mod={exports:{}};vm.runInNewContext(code,{module:mod,exports:mod.exports,require:p=>imports[p],document,ImageData,createImageBitmap:async()=>({width:W,height:H,close(){}}),Blob,Uint8Array,Uint16Array,Uint32Array,Int32Array,Uint8ClampedArray,Float32Array,Math,Map,Set,Date,console,Number,Error,Array,setTimeout,TextEncoder,TextDecoder});return mod.exports};
const scan=load('documentScanner',{'./scannerEdits':load('scannerEdits'),'./scannerPrintLayout':load('scannerPrintLayout')});
const hi=scan.scanRenderLimits('high'),standard=scan.scanRenderLimits(undefined),preview=scan.scanRenderLimits('high',760);
let cases=0;const pass=name=>{cases++;console.log('PASS',name)};
assert.equal(standard.outputEdge,2200);assert.equal(standard.sourceEdge,2400);assert.equal(standard.jpegQuality,.94);assert.equal(scan.safeScanQuality('bogus'),'standard');pass('legacy defaults and invalid quality safe');
assert.equal(hi.sourceEdge,3400);assert.equal(hi.outputEdge,3000);assert.equal(hi.jpegQuality,.97);pass('high quality limits');
for(const [w,h] of [[3000,1893],[1906,1200],[4000,3000],[10000,10000],[1600,3000],[10,8]]){
 const o=scan.scanOutputSize(w,h,hi);assert.ok(o.w<=w&&o.h<=h);assert.ok(Math.max(o.w,o.h)<=3000);assert.ok(o.w*o.h<=7200000);assert.ok(Math.abs(o.w/o.h-w/h)<.15);pass('high size '+w+'x'+h+' bounded without upscale');
}
assert.equal(preview.outputEdge,760);assert.equal(preview.jpegQuality,.94);pass('bounded preview');
const q=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],original=new Blob([source],{type:'image/png'});
const cloned=source.slice();
(async()=>{
 await scan.flattenDocument(original,q,'color',undefined,{renderQuality:'high',sharpness:'off'});
 assert.equal(lastQuality,.97);assert.equal(lastPixels.width,W);assert.equal(lastPixels.height,H);const base=lastPixels.data.slice();
 await scan.flattenDocument(original,q,'detail',undefined,{renderQuality:'high',sharpness:'auto',sharpnessLevel:65});
 const detail=lastPixels.data;assert.equal(lastQuality,.97);assert.deepEqual(source,cloned);
 const idx=(x,y)=>(y*W+x)*4;
 // Compare selected synthetic black stroke and adjacent paper.
 const p=idx(26,25),t=idx(26,24);
 const l=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
 const contrast=(a)=>Math.abs(l(a,p)-l(a,t));
 // Average luma across all known central ink positions is darker, not invented text.
 let lo=0,ld=0,n=0;
 for(let y=25;y<108;y++)for(let x=27;x<180;x++){const i=idx(x,y);if(base[i]<100){lo+=l(base,i);ld+=l(detail,i);n++;}}
 assert.ok(n>0&&ld/n<lo/n-8);pass('new text profile increases ink contrast ('+(lo/n).toFixed(1)+' -> '+(ld/n).toFixed(1)+')');
 const k=idx(215,125);assert.ok(detail[k]>detail[k+1]*3&&detail[k]>detail[k+2]*3);pass('colored mark remains colored, original immutable');
 await scan.flattenDocument(original,q,'detail',undefined,{renderQuality:'standard',sharpness:'off'});
 assert.equal(lastQuality,.94);pass('legacy JPEG encode selected explicitly');
 const page={id:'sample',original,processed:new Blob(['cached']),corners:q,filter:'color',sharpness:'off',detectionConfidence:'estimated'};
 const copy=await scan.renderScanPrintCopy(page,'print-color');
 assert.equal(lastQuality,.97);assert.equal(lastPixels.width,W);assert.equal(lastPixels.height,H);assert.equal(page.filter,'color');assert.equal(await page.processed.text(),'cached');
 assert.equal(copy.type,'image/jpeg');assert.deepEqual(source,cloned);pass('print copy uses original, high render and keeps saved derivative');
 await scan.renderScanPrintCopy(page,'print-gray',undefined,760);
 assert.equal(lastQuality,.94);for(let i=0;i<lastPixels.data.length;i+=4){assert.equal(lastPixels.data[i],lastPixels.data[i+1]);assert.equal(lastPixels.data[i+1],lastPixels.data[i+2]);}
 pass('print preview runs same grayscale pipeline without changing record');
 await assert.rejects(scan.renderScanPrintCopy({...page,autoProcessPending:true},'print-color'),/kiểm tra bốn góc/);pass('unsafe pending page rejected for print copy');
 const c=new AbortController();c.abort();await assert.rejects(scan.flattenDocument(original,q,'detail',c.signal,{renderQuality:'high'}),/Đã hủy/);pass('abort before decode');
 const ui=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components/scanner/DocumentScannerScreen.tsx'),'utf8');
 for(const fragment of ["id:'detail',name:'Nét chữ giữ màu'","renderQuality:'high'","renderQuality:scanQualityDraft","renderQuality:latest.renderQuality","renderQuality:safeScanQuality(page.renderQuality)","scanQualityDraft!==safeScanQuality(editing.renderQuality)","width:{ideal:3200},height:{ideal:2400}"])assert.ok(ui.includes(fragment),fragment);
 pass('capture, editor, restore and export quality wiring');
 console.log('TOTAL',cases,'detail/quality scenarios PASS');
})().catch(e=>{console.error(e);process.exit(1)});

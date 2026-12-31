import assert from 'node:assert/strict';
import {applyScanPrintTone,correctScanIllumination} from '../studio-ui/src/services/scannerEdits.ts';
import {DEFAULT_PRINT_PROFILE,safePrintProfile,readPrintProfile,savePrintProfile,SCAN_PRINT_PROFILE_KEY} from '../studio-ui/src/services/scannerEdits.ts';
const d=DEFAULT_PRINT_PROFILE;
assert.deepEqual(safePrintProfile(undefined),d);
assert.deepEqual(safePrintProfile({strength:-20,brightness:999,contrast:-8,sharpness:NaN,quality:'xxx'}),
 {strength:0,brightness:115,contrast:80,sharpness:null,quality:'high'});
assert.deepEqual(safePrintProfile({strength:'95',brightness:Infinity,contrast:null,sharpness:0,quality:'standard'}),
 {...d,sharpness:0,quality:'standard'});
console.log('PASS strict bounds and safe defaults, manual zero sharpness');
const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
const profile={strength:55,brightness:96,contrast:108,sharpness:42,quality:'standard'};
assert.deepEqual(readPrintProfile(storage),d);assert.ok(savePrintProfile(profile,storage));
assert.deepEqual(readPrintProfile(storage),profile);
assert.deepEqual(Object.keys(JSON.parse(values.get(SCAN_PRINT_PROFILE_KEY))).sort(),Object.keys(d).sort());
values.set(SCAN_PRINT_PROFILE_KEY,'bad json');assert.deepEqual(readPrintProfile(storage),d);
assert.equal(savePrintProfile(profile,{setItem(){throw Error('denied')}}),false);
console.log('PASS local numeric-only preset save, reload, corrupt/denied storage');
const ramp=new Uint8ClampedArray(256*4);
for(let i=0;i<256;i++)ramp.set([i,i,i,255],i*4);
for(const mode of ['print-color','print-gray']){
 const full=ramp.slice(),zero=ramp.slice(),half=ramp.slice(),legacy=ramp.slice();
 await applyScanPrintTone(full,256,1,mode,undefined,100);
 await applyScanPrintTone(zero,256,1,mode,undefined,0);
 await applyScanPrintTone(half,256,1,mode,undefined,50);
 await applyScanPrintTone(legacy,256,1,mode);
 assert.deepEqual(full,legacy);
 assert.deepEqual(zero,ramp);
 for(let i=0;i<256;i++){
  assert.ok(Math.abs(half[i*4]-(full[i*4]+ramp[i*4])/2)<=1.5);
  if(i>0&&mode==='print-gray')assert.ok(half[i*4]>=half[(i-1)*4]);
 }
}
console.log('PASS graded print intensity, default parity, soft grayscale curve');
const w=120,h=90,base=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const v=Math.round(168+70*x/w);
 base.set([v,v,v,255],(y*w+x)*4);
}
const zero=base.slice(),full=base.slice(),half=base.slice(),legacy=base.slice();
await correctScanIllumination(zero,w,h,'clean-paper',undefined,0);
await correctScanIllumination(full,w,h,'clean-paper',undefined,100);
await correctScanIllumination(half,w,h,'clean-paper',undefined,50);
await correctScanIllumination(legacy,w,h,'clean-paper');
assert.deepEqual(base,zero);assert.deepEqual(full,legacy);
for(let i=0;i<base.length;i+=4)assert.ok(Math.abs(half[i]-(base[i]+full[i])/2)<=1.5);
assert.ok(full[0]>base[0]+20);
const c=new AbortController();c.abort();await assert.rejects(correctScanIllumination(base.slice(),w,h,'clean-paper',c.signal,0),/Đã hủy/);
console.log('PASS graded shadow correction, no-op 0 and cancellation');

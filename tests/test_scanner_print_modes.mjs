/** Synthetic printer-oriented regression; no real documents or private data. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyScanPrintTone,correctScanIllumination,isScanPrintMode} from '../studio-ui/src/services/scannerEdits.ts';
let n=0;const pass=(s)=>{n++;console.log('PASS',s)};
const l=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const w=360,h=240;
const source=new Uint8ClampedArray(w*h*4);
const idx=(x,y)=>(y*w+x)*4;
// Neutral paper with shadow, small dark text, low-contrast gray ink and red/blue marks.
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const shade=Math.round(168+72*x/(w-1)),i=idx(x,y);
 let rgb=[shade,shade,shade];
 if(x>40&&x<250&&y>38&&y<108&&y%10<3)rgb=[60,60,60];
 if(x>40&&x<220&&y>120&&y<152&&y%8<2)rgb=[132,132,132];
 if(x>265&&y>145&&y<195)rgb=[154,37,48];
 if(x>265&&y>200)rgb=[35,76,164];
 source.set([...rgb,255],i);
}
const snapshot=source.slice();
const render=async(mode)=>{const p=source.slice();await correctScanIllumination(p,w,h,'clean-paper');await applyScanPrintTone(p,w,h,mode);return p};
const color=await render('print-color'),gray=await render('print-gray');
const pixel=(a,x,y)=>Array.from(a.slice(idx(x,y),idx(x,y)+3));
const mean=(a,x0,x1,y0,y1)=>{let sum=0,count=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){sum+=l(...pixel(a,x,y));count++;}return sum/count};
const bg0=mean(source,10,350,5,30),bgC=mean(color,10,350,5,30),bgG=mean(gray,10,350,5,30);
assert.ok(bgC>bg0+20&&bgG>bg0+20);pass('shadowed paper brighter: '+[bg0,bgC,bgG].map(v=>v.toFixed(1)).join(' / '));
const ink0=l(...pixel(source,100,51)),inkC=l(...pixel(color,100,51)),inkG=l(...pixel(gray,100,51));
assert.ok(inkC<ink0&&inkG<ink0);pass('dark ink contrast increased: '+[ink0,inkC,inkG].map(v=>v.toFixed(1)).join(' / '));
assert.ok(l(...pixel(gray,100,128))<l(...pixel(gray,100,130))-40);pass('low contrast gray stroke retained');
const red=pixel(color,280,165),blue=pixel(color,280,215);
assert.ok(red[0]>2*red[1]&&red[0]>2*red[2]);assert.ok(blue[2]>2*blue[0]&&blue[2]>blue[1]);pass('color markings retain channel dominance');
for(let i=0;i<gray.length;i+=4){assert.equal(gray[i],gray[i+1]);assert.equal(gray[i+1],gray[i+2]);assert.equal(gray[i+3],255);}
pass('grayscale output and alpha');
assert.deepEqual(source,snapshot);pass('source array preserved by copy');
const ramp=new Uint8ClampedArray(256*4);
for(let i=0;i<256;i++)ramp.set([i,i,i,255],i*4);
await applyScanPrintTone(ramp,256,1,'print-gray');
for(let i=1;i<256;i++)assert.ok(ramp[i*4]>=ramp[(i-1)*4]);
assert.ok(new Set(Array.from({length:256},(_,i)=>ramp[i*4])).size>100);pass('continuous monotone tone curve, not binary cutoff');
assert.ok(isScanPrintMode('print-color')&&isScanPrintMode('print-gray')&&!isScanPrintMode('detail')&&!isScanPrintMode('saved'));pass('opt-in preset validation');
const a=new AbortController();a.abort();await assert.rejects(applyScanPrintTone(source.slice(),w,h,'print-gray',a.signal),/Đã hủy/);pass('abort before tone');
await assert.rejects(applyScanPrintTone(new Uint8ClampedArray(3),1,1,'print-color'),/Sai kích thước/);pass('malformed dimensions rejected');
const ui=fs.readFileSync(new URL('../studio-ui/src/components/scanner/DocumentScannerScreen.tsx',import.meta.url),'utf8');
const scan=fs.readFileSync(new URL('../studio-ui/src/services/documentScanner.ts',import.meta.url),'utf8');
for(const v of ["id:'print-color',name:'In rõ – màu'","id:'print-gray',name:'In rõ – đen trắng'","useState<'saved'|ScanPrintMode>('saved')","kind==='pdf'&&isScanPrintMode(pdfPrintMode)","renderScanPrintCopy(firstPrintPage,pdfPrintMode,controller.signal,760,printProfile)","await getPrintCopy(chosen[i],pdfPrintMode,controller.signal,printProfile)","FILTERS.some(x=>x.id===page.filter)"])assert.ok(ui.includes(v),v);
const block=ui.split(' const getPrintCopy=')[1].split(' const exportSelected=')[0];
assert.ok(block.includes('unchangedScanProcessingInputs(current,latest)'));assert.ok(!/await putScan\(|saveProcessedScanIfCurrent\(/.test(block));
const fn=scan.split('export async function renderScanPrintCopy')[1].split('export interface PdfExportOptions')[0];
assert.ok(fn.includes('flattenDocument(page.original,page.corners,mode,signal'));assert.ok(fn.includes("renderQuality:config.quality"));
assert.ok(fn.includes('operations:page.transformOps,warpGrid:page.warpGrid'));
assert.ok(scan.indexOf('await correctScanIllumination(out')<scan.indexOf('await applyScanPrintTone(out')&&scan.indexOf('await applyScanPrintTone(out')<scan.indexOf('await sharpenScanPixels(out'));
pass('PDF preset defaults, live preview, source geometry, no cache write, concurrency guard and restore wiring');
console.log('TOTAL',n,'print-mode scenarios PASS');

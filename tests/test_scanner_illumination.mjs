import assert from 'node:assert/strict';
import fs from 'node:fs';
import {correctScanIllumination} from '../studio-ui/src/services/scannerEdits.ts';
const l=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
let n=0;
const pass=(s)=>{n++;console.log('PASS',s)};
/** Synthetic non-sensitive page with known clean ground truth. */
function fixture(w,h,shade='smooth'){
 const pixels=new Uint8ClampedArray(w*h*4),paper=[],ink=[],stamp=[],qr=[],picture=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/w,v=y/h,i=(y*w+x)*4;
  const factor=shade==='smooth'?.48+.5*u:shade==='diagonal'?.48+.48*(u+v)/2:shade==='hard'?(u<.49?.51:.95):shade==='white'?1:shade==='vignette'?.48+.52*Math.max(0,1-Math.hypot(u-.5,v-.5)/.72):.8;
  let rgb=[243,243,243],what=paper;
  if(u>.12&&u<.86&&v>.12&&v<.7&&Math.floor(v*90)%4===0&&Math.floor(u*120)%5<4){rgb=[29,31,30];what=ink;}
  if(u>.18&&u<.36&&v>.75&&v<.86&&(Math.floor(u*100)%3===0||Math.floor(v*100)%3===0)){rgb=[180,40,45];what=stamp;}
  if(u>.65&&u<.8&&v>.75&&v<.9&&((Math.floor(u*100)+Math.floor(v*100))%2===0)){rgb=[9,9,9];what=qr;}
  if(shade==='mixed'&&u>.72&&v>.22&&v<.62){rgb=[170,80,25];what=picture;}
  for(let c=0;c<3;c++)pixels[i+c]=rgb[c]*factor;
  pixels[i+3]=255;what.push(i);
 }
 return {w,h,pixels,paper,ink,stamp,qr,picture};
}
function stats(a,idx){const v=idx.map(i=>l(a,i));const mean=v.reduce((s,x)=>s+x,0)/v.length;
 return {mean,sd:Math.sqrt(v.reduce((s,x)=>s+(x-mean)**2,0)/v.length),min:Math.min(...v.slice(0,50000)),max:Math.max(...v.slice(0,50000))};}
function noAlphaChange(a,b){for(let i=3;i<a.length;i+=4)assert.equal(a[i],b[i]);}
for(const type of ['smooth','diagonal','hard','vignette']){
 const a=fixture(480,640,type),before=a.pixels.slice();
 const s0=stats(before,a.paper);
 for(const mode of ['shadow','clean-paper']){
  const out=await correctScanIllumination(before.slice(),a.w,a.h,mode);
  const s1=stats(out,a.paper),ik=stats(out,a.ink),qr=stats(out,a.qr);
  console.log(type,mode,'paper stddev',s0.sd.toFixed(1),'->',s1.sd.toFixed(1),'mean',s0.mean.toFixed(1),'->',s1.mean.toFixed(1),'ink',ik.mean.toFixed(1),'QR',qr.mean.toFixed(1));
  assert.ok(s1.sd<s0.sd*.64,type+' background variation');
  assert.ok(s1.mean>s0.mean+20,type+' background brightness');
  assert.ok(ik.mean<42,type+' ink retained');
  assert.ok(qr.mean<14,type+' QR finder contrast retained');
  for(const i of a.stamp){assert.ok(out[i]>out[i+1]*3);assert.ok(out[i]>out[i+2]*3);}
  noAlphaChange(before,out);assert.deepEqual(a.pixels,before);
  pass(type+' '+mode+' paper, ink, color stamp, QR, alpha, original');
  if(type==='smooth'&&mode==='clean-paper'&&process.env.HNL_SCAN_FIXTURE_DIR){
   fs.mkdirSync(process.env.HNL_SCAN_FIXTURE_DIR,{recursive:true});
   fs.writeFileSync(process.env.HNL_SCAN_FIXTURE_DIR+'/before.rgba',before);
   fs.writeFileSync(process.env.HNL_SCAN_FIXTURE_DIR+'/after.rgba',out);
  }
 }
}
const white=fixture(480,640,'white');
const clean=await correctScanIllumination(white.pixels.slice(),white.w,white.h,'shadow');
assert.deepEqual(clean,white.pixels);pass('already bright page shadow no-op');
const mixed=fixture(480,640,'mixed');const mx=await correctScanIllumination(mixed.pixels.slice(),mixed.w,mixed.h,'clean-paper');
const center=mixed.picture.filter(i=>Math.floor(i/4)%mixed.w>mixed.w*.82&&Math.floor(i/4/mixed.w)>mixed.h*.31&&Math.floor(i/4/mixed.w)<mixed.h*.55);
assert.ok(center.length>0);for(const i of center)assert.deepEqual(mx.slice(i,i+3),mixed.pixels.slice(i,i+3));pass('colored picture interior unchanged');
for(const rgb of [[20,20,20],[160,48,75],[52,60,55]]){
 const a=new Uint8ClampedArray(120*160*4);for(let i=0;i<a.length;i+=4)a.set([...rgb,255],i);
 const out=await correctScanIllumination(a.slice(),120,160,'clean-paper');
 assert.deepEqual(a,out);pass('no reliable neutral paper '+rgb.join('/'));
}
const a=fixture(480,640),b=fixture(960,1280);
const aa=await correctScanIllumination(a.pixels.slice(),a.w,a.h,'clean-paper'),bb=await correctScanIllumination(b.pixels.slice(),b.w,b.h,'clean-paper');
assert.ok(Math.abs(stats(aa,a.paper).mean-stats(bb,b.paper).mean)<3);pass('normalized preview/export background brightness');
const alpha=fixture(120,160);alpha.pixels[3]=0;const old=alpha.pixels.slice(0,4);await correctScanIllumination(alpha.pixels,120,160,'shadow');assert.deepEqual(alpha.pixels.slice(0,4),old);pass('transparent pixel unchanged');
const tiny=new Uint8ClampedArray(10*10*4);assert.equal(await correctScanIllumination(tiny,10,10,'shadow'),tiny);pass('tiny image no-op');
await assert.rejects(correctScanIllumination(tiny,9,10,'shadow'),/Sai kích thước/);pass('invalid buffer rejected');
const c=new AbortController();c.abort();await assert.rejects(correctScanIllumination(a.pixels.slice(),a.w,a.h,'shadow',c.signal),/Đã hủy/);pass('abort before processing');
const d=new AbortController();setTimeout(()=>d.abort(),2);await assert.rejects(correctScanIllumination(b.pixels.slice(),b.w,b.h,'shadow',d.signal),/Đã hủy/);pass('abort during processing');
const t=performance.now();const large=fixture(1200,1600);await correctScanIllumination(large.pixels,large.w,large.h,'clean-paper');console.log('1.92 MP synthetic CPU elapsed ms:',Math.round(performance.now()-t));pass('large image bounded processing');
const service=fs.readFileSync(new URL('../studio-ui/src/services/documentScanner.ts',import.meta.url),'utf8'),screen=fs.readFileSync(new URL('../studio-ui/src/components/scanner/DocumentScannerScreen.tsx',import.meta.url),'utf8');
assert.ok(service.indexOf('await correctScanIllumination(out')<service.indexOf('await sharpenScanPixels(out'));
assert.match(service,/illumination\?rgb:modifyFilter/);
assert.match(screen,/id:'shadow',name:'Khử bóng'/);assert.match(screen,/id:'clean-paper',name:'Nền sáng giữ màu'/);
assert.match(screen,/flattenDocument\(editing.original,cornerDraft,filterDraft/);assert.match(screen,/FILTERS.some\(x=>x.id===page.filter\)/);
pass('preview/save/restore filter wiring, correction before sharpen and old presets intact');
console.log('TOTAL illumination scenarios',n,'PASS');

import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const JSZip=require('../studio-ui/node_modules/jszip');
import {inspectHnlZip,readCheckedZipEntry} from '../studio-ui/src/services/zipSafety.ts';
const limits={maxBytes:100_000,maxEntries:5,entryLimit:n=>n==='manifest.json'?2048:n==='media/'?0:/^media\/\d{4}\.png$/.test(n)?90_000:-1};
async function make(data,compression='STORE',extra=false){
 const z=new JSZip();z.file('manifest.json',JSON.stringify({app:'HNLMark',format:1,items:[]}));
 z.file('media/0000.png',data);
 if(extra)z.file('media/0001.png',new Uint8Array([1,2,3]));
 return z.generateAsync({type:'uint8array',compression});
}
const source=Uint8Array.from([3,4,5,6,7]),stored=await make(source);
for(const method of ['STORE','DEFLATE']){
 const raw=await make(source,method),dir=await inspectHnlZip(new Blob([raw]),limits),z=await JSZip.loadAsync(raw);
 const restored=await readCheckedZipEntry(z,dir,'media/0000.png','image/png',source.length);
 assert.equal(restored.type,'image/png');assert.deepEqual(new Uint8Array(await restored.arrayBuffer()),source);
}
console.log('PASS normal STORE and DEFLATE ZIP media roundtrip / MIME and bytes');
const oversized=await make(new Uint8Array(110_000).fill(80),'DEFLATE');
assert.ok(oversized.length<100_000);
await assert.rejects(inspectHnlZip(new Blob([oversized]),limits),/vượt giới hạn/);
console.log('PASS small compressed ZIP with oversized expansion rejected before inflate');
function central(raw,name){
 const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
 for(let i=0;i<raw.length-46;i++){
  if(v.getUint32(i,true)!==0x02014b50)continue;
  const n=v.getUint16(i+28,true);
  if(new TextDecoder().decode(raw.slice(i+46,i+46+n))===name)return i;
 }
 throw Error('Missing fixture central entry');
}
const bad=stored.slice(),c=central(bad,'media/0000.png'),view=new DataView(bad.buffer);
const local=view.getUint32(c+42,true),start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
bad[start]^=255;
const badDir=await inspectHnlZip(new Blob([bad]),limits),badZip=await JSZip.loadAsync(bad);
await assert.rejects(readCheckedZipEntry(badZip,badDir,'media/0000.png'),/CRC/);
console.log('PASS data corruption rejected at CRC check');
const forged=await make(new Uint8Array(80_000).fill(65),'DEFLATE'),fv=new DataView(forged.buffer),fc=central(forged,'media/0000.png');
fv.setUint32(fc+24,5,true); // metadata claims only five bytes
const forgedDir=await inspectHnlZip(new Blob([forged]),limits);
await assert.rejects(async()=>readCheckedZipEntry(await JSZip.loadAsync(forged),forgedDir,'media/0000.png','image/png',5));
console.log('PASS forged decompressed size rejected independently of declared metadata');
const dup=await make(source,'STORE',true),di=central(dup,'media/0001.png');
dup.set(new TextEncoder().encode('media/0000.png'),di+46);
await assert.rejects(inspectHnlZip(new Blob([dup]),limits),/trùng/);
console.log('PASS duplicate central path rejected');
const unknown=new JSZip();unknown.file('manifest.json','{}');unknown.file('unexpected.bin',source);
await assert.rejects(inspectHnlZip(new Blob([await unknown.generateAsync({type:'uint8array'})]),limits),/không thuộc/);
console.log('PASS unrelated ZIP contents refused');
const scan=new JSZip();scan.file('manifest.json','{}');scan.file('original/a.bin',source);scan.file('processed/a.jpg',source);
const sb=await scan.generateAsync({type:'uint8array'}),sl={maxBytes:10_000,maxEntries:8,entryLimit:n=>n==='manifest.json'?1000:n.endsWith('/')?0:1000};
const sd=await inspectHnlZip(new Blob([sb]),sl),sz=await JSZip.loadAsync(sb),jpeg=await readCheckedZipEntry(sz,sd,'processed/a.jpg','image/jpeg',10);
assert.equal(jpeg.type,'image/jpeg');assert.deepEqual(new Uint8Array(await jpeg.arrayBuffer()),source);
console.log('PASS scanner JPEG byte and MIME preserved');

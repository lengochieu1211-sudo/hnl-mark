/** HNL backups are deliberately small, ordinary ZIP32 files. Check the central
 * directory BEFORE JSZip allocates/decompresses bytes, then stream each entry
 * with an independent size + CRC limit. No network or third-party data. */
import type JSZip from 'jszip';
type ZipEntry={size:number;crc:number;directory:boolean};
type ZipLimits={maxBytes:number;maxEntries:number;entryLimit:(name:string)=>number};
export type CheckedZip=Map<string,ZipEntry>;
const fail=(message:string)=>new Error('ZIP không hợp lệ: '+message);
const MANIFEST_LIMIT=2*1024*1024;
export const HNL_MANIFEST_LIMIT=MANIFEST_LIMIT;
export async function inspectHnlZip(blob:Blob,limits:ZipLimits):Promise<CheckedZip>{
 if(blob.size<22||blob.size>limits.maxBytes)throw fail('kích thước tệp vượt giới hạn');
 const start=Math.max(0,blob.size-65557);
 const tail=new DataView(await blob.slice(start).arrayBuffer());
 let e=-1;
 for(let i=tail.byteLength-22;i>=0;i--){
  if(tail.getUint32(i,true)===0x06054b50&&i+22+tail.getUint16(i+20,true)===tail.byteLength){e=i;break;}
 }
 if(e<0)throw fail('thiếu thư mục trung tâm');
 const entries=tail.getUint16(e+10,true),length=tail.getUint32(e+12,true),offset=tail.getUint32(e+16,true);
 if(tail.getUint16(e+4,true)!==0||tail.getUint16(e+6,true)!==0||tail.getUint16(e+8,true)!==entries||
   entries===0||entries>limits.maxEntries||length>2*1024*1024||offset+length!==start+e)
   throw fail('nhiều ổ đĩa, ZIP64 hoặc danh sách tệp vượt giới hạn');
 const bytes=new Uint8Array(await blob.slice(offset,offset+length).arrayBuffer()),v=new DataView(bytes.buffer);
 let pos=0,total=0;const result:CheckedZip=new Map();const localOffsets=new Set<number>();
 for(let i=0;i<entries;i++){
  if(pos+46>length||v.getUint32(pos,true)!==0x02014b50)throw fail('mục thư mục trung tâm bị lỗi');
  const flags=v.getUint16(pos+8,true),method=v.getUint16(pos+10,true),crc=v.getUint32(pos+16,true);
  const packed=v.getUint32(pos+20,true),size=v.getUint32(pos+24,true);
  const n=v.getUint16(pos+28,true),extra=v.getUint16(pos+30,true),comment=v.getUint16(pos+32,true),disk=v.getUint16(pos+34,true),local=v.getUint32(pos+42,true);
  const end=pos+46+n+extra+comment;
  if(end>length||!n||n>255||localOffsets.has(local)||disk!==0||(flags&1)!==0||![0,8].includes(method)||local+30+packed>offset)
   throw fail('mục tệp hỏng hoặc không được hỗ trợ');
  const nameBytes=bytes.subarray(pos+46,pos+46+n);
  if(nameBytes.some(x=>x<32||x>126))throw fail('tên tệp không hợp lệ');
  const name=String.fromCharCode(...nameBytes),directory=name.endsWith('/');
  if(!/^[A-Za-z0-9_.\/-]+$/.test(name)||name.startsWith('/')||name.split('/').some(x=>x==='..'||x==='.')||result.has(name))
   throw fail('đường dẫn lạ hoặc trùng lặp');
  const limit=limits.entryLimit(name);
  if(!Number.isFinite(limit)||limit<0||size>limit||directory&&(size!==0||packed!==0)||
     !directory&&size===0||method===0&&packed!==size)
   throw fail('tệp vượt giới hạn hoặc không thuộc bản sao lưu: '+name);
  total+=size;if(total>limits.maxBytes)throw fail('tổng dung lượng giải nén vượt giới hạn');
  localOffsets.add(local);result.set(name,{size,crc,directory});pos=end;
 }
 if(pos!==length||!result.has('manifest.json'))throw fail('thiếu manifest hoặc thư mục không khớp');
 return result;
}
const crcTable=new Uint32Array(256);
for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crcTable[n]=c>>>0;}
/** Enforce bounds as data is inflated, even if the declared central size
 * was forged. A Blob is assembled from bounded chunks without copying all
 * bytes into another large ArrayBuffer. */
export function readCheckedZipEntry(zip:JSZip,entries:CheckedZip,name:string,type='application/octet-stream',limit=Infinity):Promise<Blob>{
 const expected=entries.get(name),entry=zip.file(name);
 if(!expected||expected.directory||!entry||expected.size>limit)return Promise.reject(fail('thiếu hoặc vượt giới hạn: '+name));
 return new Promise((resolve,reject)=>{
  const chunks:Uint8Array<ArrayBuffer>[]=[];let size=0,crc=0xffffffff,done=false;
  // JSZip exposes internalStream in its public JS API but 3.10's
  // TypeScript declaration omits it. Check capability before use.
  type Stream={on(event:'data'|'error'|'end',callback:(data:any)=>void):Stream;pause():Stream;resume():Stream};
  const streamEntry=entry as unknown as {internalStream?:(type:'uint8array')=>Stream};
  if(typeof streamEntry.internalStream!=='function'){reject(fail('không có bộ giải nén có giới hạn'));return;}
  const stream=streamEntry.internalStream('uint8array');
  const stop=(err:unknown)=>{if(done)return;done=true;stream.pause();chunks.length=0;reject(err);};
  stream.on('data',(chunk:Uint8Array)=>{
   if(done)return;
   size+=chunk.length;if(size>expected.size||size>limit){stop(fail('dữ liệu giải nén vượt khai báo: '+name));return;}
   for(let i=0;i<chunk.length;i++)crc=(crc>>>8)^crcTable[(crc^chunk[i])&255];
   // Copy one chunk only: JSZip's backing buffer may be reused by inflate.
   const safe=new Uint8Array(chunk.length);safe.set(chunk);chunks.push(safe);
  }).on('error',stop).on('end',()=>{
   if(done)return;
   if(size!==expected.size||((crc^0xffffffff)>>>0)!==expected.crc){stop(fail('CRC hoặc kích thước không khớp: '+name));return;}
   done=true;resolve(new Blob(chunks,{type}));
  }).resume();
 });
}

/** Portable ORIGINAL-media archive. Never replaces or deletes old media. */
import JSZip from 'jszip';
import type {MediaItem} from '../types/hnl';
import {mediaTimemarkCode} from './timemarkSerial';
import {storeMediaBatchNew} from './mediaStorage';
import {mediaExtension,stampedArchiveMime} from './mediaExtensions';
import {inspectHnlZip,readCheckedZipEntry,HNL_MANIFEST_LIMIT} from './zipSafety';
interface Entry {name:string;mime:string;size:number;stampedName?:string;sourceIsStamped?:boolean;meta:Omit<MediaItem,'rawBlob'|'stampedBlob'|'url'>}
const MAX_ARCHIVE_BYTES=512*1024*1024;
const MAX_ARCHIVE_ITEMS=300;
// Reject malformed edit metadata before any blob is inflated or committed.
// Older archives legitimately omit optional HD/erase fields; required v1
// fields must be usable by the editor without repair or silent data changes.
function validateMediaMeta(meta:Entry['meta']):void{
 const bad=()=>Error('Thông tin chỉnh ảnh trong bản sao lưu không hợp lệ.');
 if(!meta||typeof meta!=='object'||!['photo','video'].includes(meta.kind)||typeof meta.createdAt!=='string'||!Number.isFinite(Date.parse(meta.createdAt)))throw bad();
 for(const k of ['title','location','coordinates','photoCode','customNote','templateId','resolutionLabel','sizeLabel'] as const)if(typeof meta[k]!=='string')throw bad();
 const e=meta.edits;
 if(!e||typeof e!=='object'||!['free','1:1','4:3','3:4','16:9','9:16'].includes(e.cropRatio)||
 ![e.rotationDeg,e.brightness,e.contrast,e.saturation].every(Number.isFinite)||
 ![-270,-180,-90,0,90,180,270,360].includes(e.rotationDeg)||
 typeof e.flipHorizontal!=='boolean'||typeof e.centeredFrame!=='boolean')throw bad();
 if(e.smartErase!==undefined){
  if(!Array.isArray(e.smartErase)||e.smartErase.length>1000)throw bad();
  for(const op of e.smartErase)if(!op||!op.rect||!['auto','up','down','left','right','blur'].includes(op.direction)||
   ![op.rect.x,op.rect.y,op.rect.w,op.rect.h].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw bad();
 }
 for(const cfg of [meta.captureWatermark,meta.watermarkOverride,meta.stampedConfig])
  if(cfg!==undefined&&(!cfg||typeof cfg!=='object'||Array.isArray(cfg)||
    cfg.customPos!==undefined&&(!cfg.customPos||!Number.isFinite(cfg.customPos.xPct)||!Number.isFinite(cfg.customPos.yPct))))throw bad();
}
export async function createProjectZip(items:MediaItem[],onProgress?:(pct:number)=>void):Promise<Blob>{
 if(!items.length||items.length>MAX_ARCHIVE_ITEMS)throw Error('Mỗi ZIP sao lưu cần từ 1 đến 300 ảnh/video. Hãy chọn từng nhóm trong thư viện.');
 const zip=new JSZip();const manifest:{app:string,format:number,createdAt:string,items:Entry[]}={app:'HNLMark',format:1,createdAt:new Date().toISOString(),items:[]};let total=0;
 for(const item of items){const blob=item.rawBlob||await(await fetch(item.url)).blob();if(!blob.size)throw Error('Ảnh/video gốc trống: '+item.title);
 total+=blob.size;if(total>MAX_ARCHIVE_BYTES)throw Error('Dự án vượt 512MB, hãy chia ra các ZIP nhỏ để không tràn bộ nhớ.');
 const ext=mediaExtension(blob.type,item.kind,item.title);
 const name=`media/${manifest.items.length.toString().padStart(4,'0')}.${ext}`;
 const {rawBlob,stampedBlob,url,...meta}=item;void rawBlob;void url;
 let stampedName: string|undefined;
 if(stampedBlob?.size){
   total+=stampedBlob.size;if(total>MAX_ARCHIVE_BYTES)throw Error('Dự án vượt 512MB, chia ZIP nhỏ hơn.');
   stampedName=`media/${manifest.items.length.toString().padStart(4,'0')}_stamped.${mediaExtension(stampedBlob.type,item.kind)}`;
   zip.file(stampedName,stampedBlob,{compression:'STORE'});
 }
 zip.file(name,blob,{compression:'STORE'});manifest.items.push({name,mime:blob.type,size:blob.size,stampedName,sourceIsStamped:item.kind==='video'&&item.isStamped===true&&!stampedBlob,meta:{...meta,timemarkCode:mediaTimemarkCode(item)}});
 }
 const manifestJson=JSON.stringify(manifest,null,2);if(new Blob([manifestJson]).size>HNL_MANIFEST_LIMIT)throw Error('Thông tin sao lưu quá lớn. Chia nhỏ nhóm ảnh.');
 zip.file('manifest.json',manifestJson);
 const archive=await zip.generateAsync({type:'blob',compression:'STORE'},m=>onProgress?.(m.percent));
 if(archive.size>MAX_ARCHIVE_BYTES)throw Error('ZIP vượt 512 MB sau đóng gói. Hãy chọn nhóm ảnh/video nhỏ hơn.');
 return archive;
}
export async function restoreProjectZip(zipBlob:Blob):Promise<MediaItem[]>{
 if(zipBlob.size>MAX_ARCHIVE_BYTES)throw Error('ZIP vượt giới hạn 512MB');
 const dir=await inspectHnlZip(zipBlob,{maxBytes:MAX_ARCHIVE_BYTES,maxEntries:MAX_ARCHIVE_ITEMS*2+2,entryLimit:name=>name==='manifest.json'?HNL_MANIFEST_LIMIT:name==='media/'?0:/^media\/\d{4}(?:_stamped)?\.(jpg|jpeg|png|webp|heic|heif|avif|gif|mp4|webm|mov|m4v|3gp|ogv)$/.test(name)?MAX_ARCHIVE_BYTES:-1});
 const zip=await JSZip.loadAsync(zipBlob);
 const manifest=JSON.parse(await (await readCheckedZipEntry(zip,dir,'manifest.json','application/json',HNL_MANIFEST_LIMIT)).text()) as {app:string;format:number;items:Entry[]};
 if(manifest.app!=='HNLMark'||manifest.format!==1||!Array.isArray(manifest.items)||manifest.items.length>MAX_ARCHIVE_ITEMS)throw Error('Cấu trúc dự án không hợp lệ');
 const prepared:MediaItem[]=[];let sum=0;const used=new Set<string>();
 for(const entry of manifest.items){
 if(!entry)throw Error('Thông tin tệp trong bản sao lưu không hợp lệ');validateMediaMeta(entry.meta);
 if(!/^media\/\d{4}\.(jpg|jpeg|png|webp|heic|heif|avif|gif|mp4|webm|mov|m4v|3gp|ogv)$/.test(entry.name))throw Error('Tên tệp không hợp lệ');
 if(typeof entry.mime!=='string'||!entry.mime.startsWith(entry.meta.kind==='video'?'video/':'image/')||!Number.isSafeInteger(entry.size)||entry.size<=0||entry.size>MAX_ARCHIVE_BYTES)throw Error('Tệp media sai định dạng');
 if(used.has(entry.name)||dir.get(entry.name)?.size!==entry.size||sum+entry.size>MAX_ARCHIVE_BYTES)throw Error('Kích thước media hoặc đường dẫn không hợp lệ');
 used.add(entry.name);sum+=entry.size;
 const blob=await readCheckedZipEntry(zip,dir,entry.name,entry.mime,entry.size);const id=`restored-${Date.now()}-${prepared.length}-${crypto.randomUUID()}`;
 let stamped:Blob|undefined;
 if(entry.stampedName){
   const stampedMime=stampedArchiveMime(entry.stampedName,entry.name);
   if(!stampedMime.startsWith(entry.meta?.kind==='video'?'video/':'image/'))throw Error('Ảnh/video có dấu sai định dạng');
   const declared=dir.get(entry.stampedName);
   if(!declared||used.has(entry.stampedName)||sum+declared.size>MAX_ARCHIVE_BYTES)throw Error('Ảnh/video có dấu thiếu, trùng hoặc vượt giới hạn');
   used.add(entry.stampedName);sum+=declared.size;
   stamped=await readCheckedZipEntry(zip,dir,entry.stampedName,stampedMime,declared.size);
 }
 const media={...entry.meta,timemarkCode:mediaTimemarkCode(entry.meta),id,rawBlob:blob,stampedBlob:stamped,url:''} as MediaItem;
 prepared.push(media);
 }
 if(!prepared.length)throw Error('ZIP không có ảnh/video để khôi phục');
 // Decompress and validate the ENTIRE archive before a single all-or-nothing IDB write.
 await storeMediaBatchNew(prepared);
 return prepared.map(media=>({...media,url:URL.createObjectURL(media.stampedBlob||media.rawBlob!)}));
}

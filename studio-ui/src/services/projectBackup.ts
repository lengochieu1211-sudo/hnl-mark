/** Portable ORIGINAL-media archive. Never replaces or deletes old media. */
import JSZip from 'jszip';
import type {MediaItem} from '../types/hnl';
import {mediaTimemarkCode} from './timemarkSerial';
import {storeMediaBatchNew} from './mediaStorage';
import {mediaExtension,stampedArchiveMime} from './mediaExtensions';
interface Entry {name:string;mime:string;size:number;stampedName?:string;sourceIsStamped?:boolean;meta:Omit<MediaItem,'rawBlob'|'stampedBlob'|'url'>}
const MAX_ARCHIVE_BYTES=512*1024*1024;
const MAX_ARCHIVE_ITEMS=300;
export async function createProjectZip(items:MediaItem[]):Promise<Blob>{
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
 zip.file('manifest.json',JSON.stringify(manifest,null,2));
 const archive=await zip.generateAsync({type:'blob',compression:'STORE'});
 if(archive.size>MAX_ARCHIVE_BYTES)throw Error('ZIP vượt 512 MB sau đóng gói. Hãy chọn nhóm ảnh/video nhỏ hơn.');
 return archive;
}
export async function restoreProjectZip(zipBlob:Blob):Promise<MediaItem[]>{
 if(zipBlob.size>MAX_ARCHIVE_BYTES)throw Error('ZIP vượt giới hạn 512MB');
 const zip=await JSZip.loadAsync(zipBlob);const file=zip.file('manifest.json');if(!file)throw Error('Không phải bản sao lưu HNL Mark (thiếu manifest)');
 const manifest=JSON.parse(await file.async('string')) as {app:string;format:number;items:Entry[]};
 if(manifest.app!=='HNLMark'||manifest.format!==1||!Array.isArray(manifest.items)||manifest.items.length>MAX_ARCHIVE_ITEMS)throw Error('Cấu trúc dự án không hợp lệ');
 const prepared:MediaItem[]=[];let sum=0;
 for(const entry of manifest.items){
 if(!/^media\/\d{4}\.(jpg|jpeg|png|webp|heic|heif|avif|gif|mp4|webm|mov|m4v|3gp|ogv)$/.test(entry.name))throw Error('Tên tệp không hợp lệ');
 if(!entry.mime?.match(/^(image|video)\//)||!Number.isSafeInteger(entry.size)||entry.size<=0||entry.size>MAX_ARCHIVE_BYTES)throw Error('Tệp media sai định dạng');
 const data=zip.file(entry.name);if(!data)throw Error('Thiếu '+entry.name);
 const bytes=await data.async('uint8array');sum+=bytes.byteLength;if(bytes.byteLength!==entry.size||sum>MAX_ARCHIVE_BYTES)throw Error('Kích thước media không hợp lệ');
 const raw=new ArrayBuffer(bytes.byteLength);new Uint8Array(raw).set(bytes);
 const blob=new Blob([raw],{type:entry.mime});const id=`restored-${Date.now()}-${prepared.length}-${crypto.randomUUID()}`;
 let stamped:Blob|undefined;
 if(entry.stampedName){
   const stampedMime=stampedArchiveMime(entry.stampedName,entry.name);
   if(!stampedMime.startsWith(entry.meta?.kind==='video'?'video/':'image/'))throw Error('Ảnh/video có dấu sai định dạng');
   const file=zip.file(entry.stampedName);if(!file)throw Error('Thiếu ảnh/video có dấu');
   stamped=new Blob([await file.async('arraybuffer')],{type:stampedMime});
   sum+=stamped.size;if(sum>MAX_ARCHIVE_BYTES)throw Error('Vượt giới hạn giải nén');
 }
 if(!entry.meta||typeof entry.meta!=='object'||!['photo','video'].includes(entry.meta.kind)||
   typeof entry.meta.createdAt!=='string'||!Number.isFinite(Date.parse(entry.meta.createdAt)))
   throw Error('Thông tin tệp trong bản sao lưu không hợp lệ');
 const media={...entry.meta,timemarkCode:mediaTimemarkCode(entry.meta),id,rawBlob:blob,stampedBlob:stamped,url:''} as MediaItem;
 prepared.push(media);
 }
 if(!prepared.length)throw Error('ZIP không có ảnh/video để khôi phục');
 // Decompress and validate the ENTIRE archive before a single all-or-nothing IDB write.
 await storeMediaBatchNew(prepared);
 return prepared.map(media=>({...media,url:URL.createObjectURL(media.stampedBlob||media.rawBlob!)}));
}

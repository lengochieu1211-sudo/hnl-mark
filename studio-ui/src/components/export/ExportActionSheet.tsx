import {DisclosureChevron} from '../common/DisclosureHeader';
import {mediaStampCode} from '../../services/timemarkSerial';
import React,{useEffect,useRef,useState} from 'react';
import {Download,Share2,Files,FolderArchive,CheckCircle2,AlertCircle,Loader2,X,Upload} from 'lucide-react';
import type {MediaItem,WatermarkConfig} from '../../types/hnl';
import {createTimemarkPhoto} from '../../services/timemarkRenderer';
import {isRenderableStamp} from '../../services/stampRenderer';
import {mediaWatermarkConfig} from '../../services/watermarkLocation';
import {stampImportedVideo} from '../../services/importedVideoStamp';
import {saveToDevice,shareFromDevice,isAndroidApk} from '../../services/deviceBridge';
import {createProjectZip} from '../../services/projectBackup';
import {mediaExtension} from '../../services/mediaExtensions';
interface Props {isOpen:boolean;targetItems:MediaItem[];onClose:()=>void;watermarkConfig:WatermarkConfig;onRestoreBackup?:(file:File)=>Promise<void>;onStampedMedia?:(item:MediaItem,stamped:Blob,config:WatermarkConfig)=>Promise<MediaItem>;onValidateVideo?:(item:MediaItem)=>void}
export const ExportActionSheet:React.FC<Props>=({isOpen,targetItems,onClose,watermarkConfig,onRestoreBackup,onStampedMedia,onValidateVideo})=>{
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(false);
 const [advanced,setAdvanced]=useState(false);
 const [prepared,setPrepared]=useState<{item:MediaItem;blob:Blob;name:string}|null>(null);
 const picker=useRef<HTMLInputElement>(null);
 const exportAbort=useRef<AbortController|null>(null);
 const busyRef=useRef(false);
 useEffect(()=>()=>{exportAbort.current?.abort();(window as any).__hnlStudioExporting=false;},[]);
 if(!isOpen)return null;
 const close=()=>{if(!busyRef.current){setPrepared(null);setMessage('');setError(false);setAdvanced(false);onClose();}};
 const run=async(task:()=>Promise<void>,success:string|(()=>string))=>{
 if(busyRef.current)return;busyRef.current=true;(window as any).__hnlStudioExporting=true;setBusy(true);setError(false);setMessage('Đang xử lý tệp thật…');
 try{await task();setMessage(typeof success==='function'?success():success);}catch(e){const cancelled=(e as Error)?.name==='AbortError';setError(!cancelled);setMessage(cancelled?'Đã hủy lưu/chia sẻ. Tệp vẫn được giữ.':e instanceof Error?e.message:String(e));}finally{busyRef.current=false;(window as any).__hnlStudioExporting=false;setBusy(false);}
 };
 const getBlob=async(item:MediaItem)=>{if(item.rawBlob?.size)return item.rawBlob;const response=await fetch(item.url);if(!response.ok)throw Error('Không đọc được tệp gốc.');const blob=await response.blob();if(!blob.size)throw Error('Tệp gốc rỗng.');return blob;};
 const photoWeb=targetItems.length===1&&targetItems[0].kind==='photo'&&!isAndroidApk();
 const publishPrepared=(sharing:boolean)=>{
  const current=prepared;
  if(!current||targetItems.length!==1||targetItems[0]!==current.item)return;
  // No decode, fetch or await before invoking the OS picker: Safari requires
  // a fresh user gesture, not the click from before the long render.
  void run(()=>sharing?shareFromDevice(current.blob,current.name):saveToDevice(current.blob,current.name),
    sharing?'Đã mở trình chia sẻ. Chọn Lưu hình ảnh nếu có.':'Đã yêu cầu tải xuống. Kiểm tra tệp trong trình duyệt.');
 };
 const saveSelected=()=>run(async()=>{
 setPrepared(null);
 if(targetItems.length!==1)throw Error('Lưu từng ảnh/video; dùng Xuất nhiều để tạo ZIP.');
 const it=targetItems[0],blob=await getBlob(it);
 const ext=mediaExtension(blob.type,it.kind,it.title);
 const name=`HNLMark_Original_${Date.now()}.${ext}`;
 if(photoWeb){setPrepared({item:it,blob,name});return;}
 await saveToDevice(blob,name);
 },photoWeb?'Ảnh gốc đã sẵn sàng. Chọn cách lưu bên dưới.':'Đã lưu bản gốc vào máy; dữ liệu ảnh/video gốc không thay đổi.');
 const share=()=>run(async()=>{
 setPrepared(null);
 if(targetItems.length!==1)throw Error('Chia sẻ một tệp mỗi lần');const it=targetItems[0],blob=await getBlob(it);
 const name=`HNLMark_Original_${Date.now()}.${mediaExtension(blob.type,it.kind,it.title)}`;
 if(photoWeb){setPrepared({item:it,blob,name});return;}
 await shareFromDevice(blob,name);
 },photoWeb?'Ảnh gốc đã sẵn sàng. Chọn cách lưu bên dưới.':'Đã gửi yêu cầu mở trình chia sẻ (xác nhận gửi ở ứng dụng đích).');
 const saveStamped=(sharing:boolean)=>run(async()=>{
   if(targetItems.length!==1)throw Error('Vui lòng chọn một ảnh hoặc video.');
   const it=targetItems[0];
   if(it.kind==='photo')setPrepared(null);
   let blob:Blob;
   let validatedItem=it;
   if(it.kind==='video'){
     onValidateVideo?.(it);
     const cfg=mediaWatermarkConfig({...watermarkConfig,...it.watermarkOverride},it);
     const code=mediaStampCode(cfg.templateId,it);
     if(it.isStamped&&!it.stampedBlob){ // Camera source frames were stamped while recording.
       blob=await getBlob(it);
     }else if(it.stampedBlob?.size&&it.stampedConfig&&it.stampedCode===code&&!!cfg.dateTimeIso&&JSON.stringify(it.stampedConfig)===JSON.stringify(cfg)){
       blob=it.stampedBlob;
     }else{
       // Imported video: decode, play and re-encode stamped frames, never modify the source.
       setMessage('Đang phát và chèn dấu vào video… 0%');
       const controller=new AbortController();exportAbort.current=controller;
       try{
         blob=await stampImportedVideo(await getBlob(it),cfg,code,pct=>setMessage(pct>=0?`Đang chèn dấu video… ${pct}%`:`Đang chèn dấu video… ${Math.abs(pct)} giây`),controller.signal);
         if(controller.signal.aborted)throw Error('Đã hủy xử lý video.');
         if(onStampedMedia)validatedItem=await onStampedMedia(it,blob,cfg);
       }finally{exportAbort.current=null;}
     }
   }else{
     const cfg=mediaWatermarkConfig({...watermarkConfig,...it.captureWatermark,...it.watermarkOverride},it);
     if(!isRenderableStamp(cfg.templateId))throw Error('Mẫu dấu không hỗ trợ xuất ảnh. Ảnh gốc vẫn được giữ.');
     // Always render from the immutable ORIGINAL: an old stampedBlob may contain
     // another template, date/time or edit state. Never export stale pixels.
     blob=await createTimemarkPhoto(await getBlob(it),cfg,mediaStampCode(cfg.templateId,it),it.orientationDeg||0,it.edits);
   }
   if(it.kind==='video')onValidateVideo?.(validatedItem);
   const extension=it.kind==='video'?(blob.type.includes('mp4')?'mp4':'webm'):'jpg';
   const filename=`HNLMark_Timemark_${Date.now()}.${extension}`;
   if(it.kind==='photo'&&!isAndroidApk()){setPrepared({item:it,blob,name:filename});return;}
   if(sharing)await shareFromDevice(blob,filename);
   else await saveToDevice(blob,filename);
 },()=>targetItems[0]?.kind==='photo'&&!isAndroidApk()?'Ảnh đã sẵn sàng. Chọn cách lưu bên dưới.':sharing?'Đã mở trình chia sẻ tệp có dấu (xác nhận trong ứng dụng nhận).':'Đã lưu tệp có dấu vào máy.');
 const backup=()=>run(async()=>{const zip=await createProjectZip(targetItems,pct=>setMessage('Đang tạo ZIP sao lưu… '+Math.floor(pct)+'%'));
 setMessage('Đang lưu ZIP vào máy…');
 await saveToDevice(zip,`HNLMark_Backup_${Date.now()}.zip`);
 },'Đã tạo ZIP bao gồm ảnh/video GỐC và dữ liệu chỉnh sửa.');
 return <div className="fixed inset-0 z-[410] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm" onClick={close}>
  <div role="dialog" aria-modal="true" aria-label="Lưu và chia sẻ" data-hnl-screen="export-sheet" className="w-full max-w-md max-h-[95dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-[#0D1729] border border-white/15 p-4 pb-6 shadow-2xl"
    onClick={e=>e.stopPropagation()} style={{paddingBottom:'max(20px,var(--hnl-safe-bottom))'}}>
   <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
    <div><h2 className="text-sm font-bold">Lưu & Chia sẻ</h2><p className="text-[11px] text-[#94A3B8]">{targetItems.length} tệp · dữ liệu thật</p></div>
    <button className="min-w-11 min-h-11 rounded-full hover:bg-white/10 grid place-items-center" disabled={busy} onClick={close} aria-label="Đóng"><X size={19}/></button>
   </div>
   {message&&<p role="status" className={'mb-3 rounded-xl px-3 py-2 text-xs '+(error?'bg-red-900/30 text-red-200':'bg-[#183326] text-[#A7F3D0]')}>{message}</p>}
    <div className="space-y-2">
     {photoWeb&&<p className="text-[11px] text-[#94A3B8]">iPhone: chọn Chia sẻ → Lưu hình ảnh, hoặc Tải tệp.</p>}
     {photoWeb&&prepared&&prepared.item===targetItems[0]&&<div className="rounded-xl border border-[#E2B74B]/40 bg-[#17253D] p-3 space-y-2" aria-label="Ảnh đã chuẩn bị">
       <button type="button" disabled={busy} onClick={()=>publishPrepared(true)} className="w-full min-h-11 rounded-lg bg-[#E2B74B] text-[#071121] font-bold text-sm">Lưu vào Ảnh / Chia sẻ</button>
       <button type="button" disabled={busy} onClick={()=>publishPrepared(false)} className="w-full min-h-11 rounded-lg border border-white/15 text-white text-sm">Tải tệp xuống</button>
     </div>}
     {targetItems.length>1?<><button type="button" disabled={busy} onClick={backup}
       className="w-full min-h-11 flex gap-3 items-center rounded-xl bg-[#E2B74B] text-[#071121] font-semibold text-xs px-4 text-left disabled:opacity-40"><FolderArchive size={19}/>Sao lưu dự án ZIP ({targetItems.length})</button>
       <p className="text-xs text-[#94A3B8]">Gói ZIP giữ ảnh/video gốc và dữ liệu chỉnh sửa. Lưu hoặc chia sẻ tệp có dấu từng tệp.</p></>:<>
     {(!photoWeb||!prepared||prepared.item!==targetItems[0])&&<button disabled={busy||targetItems.length!==1}
       onClick={()=>saveStamped(false)} className="w-full min-h-[52px] flex gap-3 items-center rounded-xl bg-[#E2B74B] text-[#071121] font-semibold text-sm px-4 text-left disabled:opacity-40"><Download size={19}/>Lưu ảnh / video có dấu vào máy</button>}
     {!photoWeb&&<button disabled={busy||targetItems.length!==1}
       onClick={()=>saveStamped(true)} className="w-full min-h-[50px] flex gap-3 items-center rounded-xl bg-[#17253D] text-[#E2B74B] font-semibold text-sm px-4 text-left disabled:opacity-40"><Share2 size={19}/>Chia sẻ ảnh / video có dấu</button>}</>}
     {targetItems[0]?.kind==='video'&&!targetItems[0]?.isStamped&&<p className="text-xs text-[#94A3B8]">Video nhập từ máy sẽ được xuất lại với mẫu dấu đã chọn; bản gốc không thay đổi.</p>}
     {targetItems.length===1&&<button type="button" disabled={busy} aria-expanded={advanced} data-hnl-disclosure-trigger="true" onClick={()=>setAdvanced(v=>!v)}
       className="hnl-disclosure-trigger px-3 rounded-xl border border-white/10 text-[#F8FAFC] text-xs"><span className="hnl-disclosure-title">Tệp gốc và sao lưu · Tùy chọn nâng cao</span><DisclosureChevron/></button>}
     {targetItems.length===1&&advanced&&<div className="space-y-2">
       <button disabled={busy||targetItems.length!==1} onClick={saveSelected} className="w-full min-h-[44px] flex gap-3 items-center rounded-xl bg-[#17253D] text-white text-sm px-4 text-left disabled:opacity-40"><Download size={19}/>{targetItems[0]?.kind==='video'&&targetItems[0]?.isStamped&&!targetItems[0]?.stampedBlob?'Lưu bản ghi có dấu (không có video gốc không dấu)':'Lưu ảnh/video gốc'}</button>
       <button disabled={busy||targetItems.length!==1} onClick={share} className="w-full min-h-[44px] flex gap-3 items-center rounded-xl bg-[#17253D] text-white text-sm px-4 text-left disabled:opacity-40"><Share2 size={19}/>{targetItems[0]?.kind==='video'&&targetItems[0]?.isStamped&&!targetItems[0]?.stampedBlob?'Chia sẻ bản ghi có dấu':'Chia sẻ tệp gốc'}</button>
       {targetItems.length===1&&<button disabled={busy||!targetItems.length} onClick={backup} className="w-full min-h-[44px] flex gap-3 items-center rounded-xl bg-[#17253D] text-white text-sm px-4 text-left disabled:opacity-40"><FolderArchive size={19}/>Sao lưu dự án ZIP ({targetItems.length})</button>}
     </div>}
{onRestoreBackup&&<><input ref={picker} type="file" accept=".zip,application/zip" hidden onChange={e=>{const f=e.target.files?.[0];if(f)run(()=>onRestoreBackup(f),'Đã khôi phục dự án ZIP vào thư viện mới, không xóa dữ liệu cũ.');e.currentTarget.value='';}}/>
      <button disabled={busy} className="w-full min-h-[44px] flex gap-3 items-center px-4 text-sm text-[#94A3B8]" onClick={()=>picker.current?.click()}><Upload size={17}/>Khôi phục dự án ZIP</button></>}
   </div>
   <p className="pt-3 text-[11px] text-[#94A3B8]">Bản gốc được giữ riêng. Mọi mẫu dấu dùng chung bộ vẽ preview và xuất ảnh/video.</p>
   {busy&&<div className="flex items-center justify-between gap-3 mt-2">
      <p className="text-xs text-[#E2B74B] flex items-center gap-2"><Loader2 size={16} className="animate-spin"/>Đang xử lý tệp…</p>
      {exportAbort.current&&<button type="button" className="min-h-10 px-3 rounded-lg bg-red-900/40 text-red-200 text-xs" onClick={()=>{exportAbort.current?.abort();setMessage('Đang hủy xử lý, video gốc được giữ nguyên…');}}>Hủy xử lý</button>}
    </div>}
  </div>
 </div>;
};

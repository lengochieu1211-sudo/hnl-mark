import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  FolderOpen,
  MonitorSmartphone,
  Share2,
  Stamp,
} from 'lucide-react';
import {
  AppRoute,
  ImageEdits,
  MediaItem,
  ViewportPreset,
  WatermarkConfig,
} from './types/hnl';
import { DEFAULT_WATERMARK_CONFIG, VIEWPORT_PRESETS, WATERMARK_TEMPLATES } from './data/templates';
import {quickTemplateSelectionPatch} from './services/quickTemplateSelection';
import { DEFAULT_IMAGE_EDITS, INITIAL_MEDIA_ITEMS } from './data/mockMedia';
import { HnlLogoPlaceholder } from './components/common/HnlBrandMark';
import { CameraApkScreen } from './components/camera/CameraApkScreen';
import { DocumentScannerScreen } from './components/scanner/DocumentScannerScreen';
import { HomeScreen } from './components/home/HomeScreen';
import { LibraryScreen } from './components/library/LibraryScreen';
import { CameraRollScreen } from './components/library/CameraRollScreen';
import { StampsAndSettingsScreen } from './components/stamps/StampsAndSettingsScreen';
import { ExportScreen } from './components/export/ExportScreen';
import { ExportActionSheet } from './components/export/ExportActionSheet';
import { ViewportTesterModal } from './components/qa/ViewportTesterModal';
import {storeMedia,loadMedia,removeMedia,listTrashedMedia,restoreTrashedMedia,purgeExpiredTrash,type TrashMediaSummary} from './services/mediaStorage';
import {restoreProjectZip} from './services/projectBackup';
import {migrateLegacyWebLibrary} from './services/legacyWebMigration';
import {setupAndroidBridge,saveToDevice,isAndroidApk,pickDeviceGallery} from './services/deviceBridge';
import {mediaExtension} from './services/mediaExtensions';
import { createTimemarkPhoto,createTimemarkCode } from './services/timemarkRenderer';
import {nextPhotoSerialSequence} from './services/photoSerial';
import {captureStampCode,mediaStampCode,mediaTimemarkCode} from './services/timemarkSerial';
import {isRenderableStamp} from './services/stampRenderer';
import {mediaWatermarkConfig,readPhotoExifGps} from './services/watermarkLocation';

function formatLocalIsoNow(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

export default function App() {
  // Mở thẳng Camera APK toàn màn hình theo thiết lập đã xác nhận
  const [route, setRoute] = useState<AppRoute>('camera');
  const [reviewMediaId,setReviewMediaId] = useState('');
  const backRef=useRef<()=>boolean>(()=>false);
  const [libraryReady,setLibraryReady]=useState(false);
  const [libraryLoadError,setLibraryLoadError]=useState('');
  const [trashItems,setTrashItems]=useState<TrashMediaSummary[]>([]);
  const savedIds=useRef(new Set<string>());
  // At most one failed capture, retained in RAM until an explicit recovery.
  const recoveryRef=useRef<MediaItem|null>(null);
  const [recoveryItem,setRecoveryItem]=useState<MediaItem|null>(null);
  const [recoveryMessage,setRecoveryMessage]=useState('');
  const [recoveryDownloaded,setRecoveryDownloaded]=useState(false);
  const [recoveryBusy,setRecoveryBusy]=useState(false);
  const recoveryBusyRef=useRef(false);
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(recoveryRef.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  const restoreInput=useRef<HTMLInputElement|null>(null);
  const [stampsSubTab, setStampsSubTab] = useState<'templates' | 'customize' | 'editor'>('templates');

  const [mediaItems, setMediaItems] = useState<MediaItem[]>(INITIAL_MEDIA_ITEMS);
  const [activeMediaId, setActiveMediaId] = useState<string>('');
  const mediaSnapshotRef=useRef<MediaItem[]>(INITIAL_MEDIA_ITEMS);
  const pendingMediaRef=useRef(new Map<string,MediaItem>());
  const mediaWriteQueueRef=useRef(new Map<string,Promise<void>>());
  const deletingMediaIdsRef=useRef(new Set<string>());
  // The displayed media and persisted media share the same revision stream.
  useEffect(()=>{mediaSnapshotRef.current=mediaItems;},[mediaItems]);

  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>(()=>{
    let saved:Partial<WatermarkConfig>={};
    try { saved=JSON.parse(localStorage.getItem('hnlmark-watermark-settings-v1')||'{}') as Partial<WatermarkConfig>; }
    catch { /* Never block camera if WebView storage is unavailable. */ }
    return {...DEFAULT_WATERMARK_CONFIG,...saved,dateTimeIso:saved.autoTime===false&&saved.dateTimeIso?saved.dateTimeIso:formatLocalIsoNow(),
      timemarkLogoEnabled: saved.timemarkLogoEnabled===true};
  });

  // Action Sheet state
  const [exportSheetOpen, setExportSheetOpen] = useState<boolean>(false);
  const [exportTargetItems, setExportTargetItems] = useState<MediaItem[]>([]);

  // QA Viewport & Keyboard simulation state
  const [qaModalOpen, setQaModalOpen] = useState<boolean>(false);
  const [activePreset, setActivePreset] = useState<ViewportPreset>(VIEWPORT_PRESETS[0]);
  const [simulateKeyboard, setSimulateKeyboard] = useState<boolean>(false);
  const [windowSize, setWindowSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 393,
    h: typeof window !== 'undefined' ? window.innerHeight : 873,
  });

  useEffect(() => {
    const onResize = () => setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Live clock tick when autoTime is enabled
  useEffect(() => {
    if (!watermarkConfig.autoTime) return;
    const timer = window.setInterval(() => {
      setWatermarkConfig((prev) => ({ ...prev, dateTimeIso: formatLocalIsoNow() }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [watermarkConfig.autoTime]);

  const emptyPreview:MediaItem={id:'no-media',title:'Ảnh minh họa (chưa chọn ảnh)',kind:'photo',origin:'newly-picked',url:'./demo-camera-rear.jpg',createdAt:formatLocalIsoNow(),resolutionLabel:'Chưa có ảnh',sizeLabel:'—',location:'',coordinates:'',photoCode:'',customNote:'',templateId:'timemark',edits:{...DEFAULT_IMAGE_EDITS}};
  useEffect(()=>{
    let alive=true;
    let migrationWarning='';
    migrateLegacyWebLibrary().catch(error=>{
      console.warn('Không thể chuyển thư viện Web cũ; ảnh gốc vẫn an toàn:',error);
      migrationWarning='Chưa thể chuyển ảnh Web cũ: '+String(error)+'. Kho ảnh cũ vẫn giữ nguyên. Hãy giải phóng dung lượng và nhấn Thử tải lại.';
    }).then(()=>loadMedia()).then(items=>{
      if(!alive)return;
      const newestFirst=[...items].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
      // A camera shot/import can commit while the initial read is in flight.
      // Merge rather than replacing newer in-memory items with an older snapshot.
      setMediaItems(current=>{
        const byId=new Map(newestFirst.map(item=>[item.id,item]));
        for(const item of current)byId.set(item.id,item);
        return [...byId.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
      });
      setLibraryLoadError(migrationWarning);
      if(newestFirst[0])setActiveMediaId(current=>current||newestFirst[0].id);
    }).catch(err=>{console.error('Không đọc được thư viện:',err);if(alive)setLibraryLoadError(String(err));}).finally(()=>{if(alive)setLibraryReady(true);});
    return ()=>{alive=false};
  },[]);
  useEffect(()=>{void listTrashedMedia().then(setTrashItems).catch(error=>console.warn('Chưa thể đọc thùng rác:',error));},[]);
  const retryLibraryLoad=async()=>{
    setLibraryReady(false);
    try{
      await migrateLegacyWebLibrary();
      const recovered=(await loadMedia()).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
      setMediaItems(recovered);
      setTrashItems(await listTrashedMedia());
      setActiveMediaId(recovered[0]?.id||'');
      setLibraryLoadError('');
    }catch(error){
      setLibraryLoadError(error instanceof Error?error.message:String(error));
    }finally{setLibraryReady(true);}
  };
  const restoreLibraryZip=async(file:File)=>{
    const restored=await restoreProjectZip(file);
    if(!restored.length)throw Error('ZIP không chứa ảnh/video để khôi phục');
    setMediaItems(old=>[...restored,...old]);
    setActiveMediaId(restored[0].id);
  };
  const importPickedFiles=async (files:File[])=>{
    if(!files.length)return {imported:0,failed:0,errors:[] as string[]};
    const all:MediaItem[]=[];
    let imported=0;const failures:string[]=[];
    const startingSerial=watermarkConfig.photoCodeSeq;
    for(const [i,file] of files.entries()){
      try{
      const detectedType=file.type.startsWith('image/')||file.type.startsWith('video/')?file.type:
        /\.mov$/i.test(file.name)?'video/quicktime':/\.3gp$/i.test(file.name)?'video/3gpp':/\.m4v$/i.test(file.name)?'video/x-m4v':/\.mp4$/i.test(file.name)?'video/mp4':/\.webm$/i.test(file.name)?'video/webm':
        /\.(jpg|jpeg)$/i.test(file.name)?'image/jpeg':/\.png$/i.test(file.name)?'image/png':/\.webp$/i.test(file.name)?'image/webp':/\.heic$/i.test(file.name)?'image/heic':/\.heif$/i.test(file.name)?'image/heif':'';
      if(!detectedType){failures.push(file.name+': không hỗ trợ định dạng');continue;}
      const mediaFile=file.type===detectedType?file:new File([file],file.name,{type:detectedType,lastModified:file.lastModified});
      const now=new Date();
      const exifCoords=detectedType==='image/jpeg'?await readPhotoExifGps(mediaFile).catch(()=>undefined):undefined;
      const timemarkCode=createTimemarkCode();
      const item:MediaItem={timemarkCode,id:`import-${Date.now()}-${i}-${Math.random().toString(36).slice(2,6)}`,
      title:file.name.replace(/\.[^/.]+$/,'')||'Tệp mới chọn',kind:detectedType.startsWith('video/')?'video':'photo',
      origin:'newly-picked',url:URL.createObjectURL(mediaFile),rawBlob:mediaFile,createdAt:now.toISOString(),
      resolutionLabel:detectedType.startsWith('video/')?'Video thiết bị':'Ảnh thiết bị',
      sizeLabel:`${(file.size/1048576).toFixed(1)} MB`,location:'',coordinates:exifCoords||'',photoCode:captureStampCode(watermarkConfig.templateId,watermarkConfig.showPhotoCode,
        watermarkConfig.photoCodePrefix,nextPhotoSerialSequence(startingSerial,imported),timemarkCode),
      customNote:'',templateId:watermarkConfig.templateId,
      // Imported media must not silently switch back to Timemark when a different
      // template was selected. Snapshot only when per-photo mode is enabled.
      watermarkOverride:watermarkConfig.perPhotoOverrideEnabled?{
        ...watermarkConfig,dateTimeIso:now.toISOString(),autoTime:false
      }:undefined,
      edits:{...DEFAULT_IMAGE_EDITS}};
      // Persist EACH original before adding to UI; native picker processes sequentially.
      await storeMedia(item);all.push(item);imported++;
      setMediaItems(old=>[item,...old]);setActiveMediaId(item.id);
      }catch(error){failures.push(file.name+': '+String(error));}
    }
    if(all.length){setRoute('library');
      setWatermarkConfig(prev=>{const next={...prev,photoCodeSeq:nextPhotoSerialSequence(prev.photoCodeSeq,imported)};
        try{localStorage.setItem('hnlmark-watermark-settings-v1',JSON.stringify({...next,dateTimeIso:next.autoTime?'':next.dateTimeIso}));}catch{}
        return next;});
    }
    if(failures.length&&!isAndroidApk())alert(`Đã nhập ${imported}/${files.length} tệp. Các tệp lỗi vẫn còn nguyên trên máy:\n${failures.slice(0,3).join('\n')}`);
    return {imported,failed:files.length-imported,errors:failures};
  };
  const pickerRef=useRef(importPickedFiles);
  pickerRef.current=importPickedFiles;
  useEffect(()=>{setupAndroidBridge(files=>pickerRef.current(files),(tab)=>{
    if((window as any).__hnlStudioRecording===true||(window as any).__hnlStudioExporting===true||(window as any).__hnlStudioScanTask===true||(window as any).__hnlStudioRestoring===true){alert('Hãy chờ xử lý và lưu hoàn tất.');return;}
    if(recoveryRef.current){alert('Còn tệp chưa lưu. Hãy cứu tệp trước khi đổi màn hình.');return;}
    if(tab==='capture')setRoute('camera');if(tab==='library')setRoute('library');
    if(tab==='stamp'){setStampsSubTab('templates');setRoute('stamps');}if(tab==='export')setRoute('export');
  },()=>backRef.current());},[]);
  // Real Android system Back. Recording/finalization must be finished before navigation.
  backRef.current=()=>{
    if(recoveryRef.current){alert('Còn tệp chưa lưu. Hãy cứu tệp trước khi thoát.');return true;}
    if(exportSheetOpen){if((window as any).__hnlStudioExporting){alert('Đang xuất tệp, hãy hoàn tất trước khi rời ứng dụng.');return true;}setExportSheetOpen(false);return true;}
    if((window as any).__hnlStudioRestoring===true){alert('Đang khôi phục ZIP. Hãy chờ hoàn tất.');return true;}
    if(qaModalOpen){setQaModalOpen(false);return true;}
    if((window as any).__hnlStudioRecording===true){alert('Hãy dừng quay và lưu video trước khi thoát camera.');return true;}
    if(route==='review'){setRoute('camera');return true;}
    if(route==='scanner'){if((window as any).__hnlStudioScanTask===true){alert('Đang xử lý tài liệu; hãy hoàn tất hoặc hủy xử lý trước khi rời ứng dụng.');return true;}setRoute('library');return true;}
    if(route!=='home'){setRoute('home');return true;}
    return false;
  };
  const activeMedia = useMemo(() => {
    return mediaItems.find((m) => m.id === activeMediaId) ?? mediaItems[0];
  }, [mediaItems, activeMediaId]);

  const effectiveViewportW = activePreset.width > 0 ? activePreset.width : windowSize.w;
  const effectiveViewportH = activePreset.height > 0 ? activePreset.height : windowSize.h;
  const isLandscapeViewport = effectiveViewportW > effectiveViewportH * 1.2;

  // Persist only user-driven changes; never write the live clock once per second.
  const updateWatermarkConfig = (patch: Partial<WatermarkConfig>) => {
    setWatermarkConfig(prev=>{
      const next={...prev,...patch};
      try{localStorage.setItem('hnlmark-watermark-settings-v1',JSON.stringify({...next,dateTimeIso:next.autoTime?'':next.dateTimeIso}));}
      catch(e){ console.warn('Không lưu được cấu hình dấu offline:',e); }
      return next;
    });
  };

  const retainFailedCapture=(item:MediaItem,error:unknown)=>{
    if(recoveryRef.current&&recoveryRef.current.id!==item.id)throw Error('Hãy cứu tệp đang chờ trước');
    recoveryRef.current=item;setRecoveryItem(item);setRecoveryDownloaded(false);
    setRecoveryMessage('Chưa lưu được vào thư viện: '+String(error));
  };
  const clearRecovery=(item:MediaItem,keepUrl:boolean)=>{
    if(recoveryRef.current?.id!==item.id)return;
    recoveryRef.current=null;setRecoveryItem(null);setRecoveryDownloaded(false);setRecoveryMessage('');
    if(!keepUrl)URL.revokeObjectURL(item.url);
  };
  const recoverCapture=async(toLibrary:boolean)=>{
    const item=recoveryRef.current;if(!item||recoveryBusyRef.current)return;
    recoveryBusyRef.current=true;setRecoveryBusy(true);
    try{
      if(toLibrary){
        // Retry the original only: no second capture, no re-encode, no duplicate ID.
        await storeMedia(item);
        if(item.kind==='video')savedIds.current.add(item.id);
        setMediaItems(old=>old.some(m=>m.id===item.id)?old:[item,...old]);
        setActiveMediaId(item.id);
        clearRecovery(item,true);
        setWatermarkConfig(prev=>{const next={...prev,photoCodeSeq:nextPhotoSerialSequence(prev.photoCodeSeq)};
          try{localStorage.setItem('hnlmark-watermark-settings-v1',JSON.stringify({...next,dateTimeIso:next.autoTime?'':next.dateTimeIso}));}catch{}
          return next;});
        alert(item.kind==='photo'?'Đã cứu ảnh gốc vào thư viện. Có thể tạo dấu từ ảnh gốc.':'Đã cứu video vào thư viện.');
      }else{
        if(!item.rawBlob?.size)throw Error('Không có dữ liệu tệp để cứu');
        const android=isAndroidApk();
        await saveToDevice(item.rawBlob,`HNLMark_Recovery_${item.id}.${mediaExtension(item.rawBlob.type,item.kind)}`);
        if(android){clearRecovery(item,false);alert('Đã lưu tệp cứu hộ ra máy; chưa nhập vào thư viện HNL.');}
        else{setRecoveryDownloaded(true);setRecoveryMessage('Đã yêu cầu trình duyệt tải xuống. Hãy mở tệp đã tải để kiểm tra trước khi xác nhận.');}
      }
    }catch(error){setRecoveryMessage('Chưa cứu được tệp: '+String(error)+'. Tệp vẫn được giữ trong phiên hiện tại.');}
    finally{recoveryBusyRef.current=false;setRecoveryBusy(false);}
  };
  // Never show a captured original as safely saved before IndexedDB commits.
  const handleCapturePhoto = async(newPhoto:MediaItem):Promise<void>=>{
    // First commit the original so a failed stamp/export never destroys the shutter result.
    if(recoveryRef.current)throw Error('Hãy cứu tệp đang chờ trước');
    try{await storeMedia(newPhoto);}catch(error){retainFailedCapture(newPhoto,error);throw error;}
    let item=newPhoto;
    try{
      const config=newPhoto.captureWatermark||watermarkConfig;
      if(!isRenderableStamp(config.templateId))throw Error('Mẫu dấu không có bộ xuất. Ảnh gốc vẫn được giữ.');
      if(!newPhoto.rawBlob)throw Error('Không có ảnh gốc để tạo dấu');
      const stamped=await createTimemarkPhoto(newPhoto.rawBlob,mediaWatermarkConfig(config,newPhoto),mediaStampCode(config.templateId,newPhoto),newPhoto.orientationDeg||0,newPhoto.edits);
      if(!stamped.size)throw Error('Ảnh có dấu không có dữ liệu');
      // Publish the derived preview only after its bytes have been committed.
      const derived={...newPhoto,stampedBlob:stamped,isStamped:config.templateId!=='none',url:URL.createObjectURL(stamped)};
      try{await storeMedia(derived);}
      catch(error){URL.revokeObjectURL(derived.url);throw error;}
      item=derived;
    }catch(e){
      alert('Ảnh gốc đã được giữ trong Thư viện HNL nhưng CHƯA lưu ảnh có dấu: '+String(e));
    }
    setMediaItems(prev=>[item,...prev]);
    setActiveMediaId(item.id);
    setWatermarkConfig(prev=>{
      const next={...prev,photoCodeSeq:nextPhotoSerialSequence(prev.photoCodeSeq)};
      try{localStorage.setItem('hnlmark-watermark-settings-v1',JSON.stringify({...next,dateTimeIso:next.autoTime?'':next.dateTimeIso}));}catch{}
      return next;
    });
    if(isAndroidApk()&&item.stampedBlob&&(item.isStamped||(newPhoto.captureWatermark||watermarkConfig).templateId==='none')){
      try{await saveToDevice(item.stampedBlob,`HNLMark_${item.isStamped?'Timemark':'NoStamp'}_${Date.now()}.jpg`);}
      catch(e){alert('Ảnh có dấu còn trong Thư viện HNL nhưng chưa lưu xuống máy: '+String(e));}
    }
  };
  const handleSaveVideo = async(newVideo:MediaItem):Promise<void>=>{
    if(savedIds.current.has(newVideo.id))return;
    if(recoveryRef.current)throw Error('Hãy cứu tệp đang chờ trước');
    try{await storeMedia(newVideo);}catch(error){retainFailedCapture(newVideo,error);throw error;}
    savedIds.current.add(newVideo.id);
    setMediaItems(prev=>[newVideo,...prev]);
    setActiveMediaId(newVideo.id);
    setWatermarkConfig(prev=>{
      const next={...prev,photoCodeSeq:nextPhotoSerialSequence(prev.photoCodeSeq)};
      try{localStorage.setItem('hnlmark-watermark-settings-v1',JSON.stringify({...next,dateTimeIso:next.autoTime?'':next.dateTimeIso}));}catch{}
      return next;
    });
    if(isAndroidApk()&&newVideo.rawBlob){
      try{await saveToDevice(newVideo.rawBlob,`HNLMark_${newVideo.isStamped?'Timemark':'NoStamp'}_${Date.now()}.${mediaExtension(newVideo.rawBlob.type,'video')}`);}
      catch(e){alert('Video có dấu vẫn trong Thư viện HNL nhưng chưa lưu xuống máy: '+String(e));}
    }
  };

  const handlePickLocalMedia = (files: FileList | null) => {
    if(!files?.length)return;
    importPickedFiles(Array.from(files)).catch(e=>alert('Không thể nhập ảnh/video: '+String(e)));
  };

  const persistMediaRevision=(id:string,transform:(item:MediaItem)=>MediaItem)=>{
    if(deletingMediaIdsRef.current.has(id))return; // no new writes after deletion begins
    const current=pendingMediaRef.current.get(id)||mediaSnapshotRef.current.find(item=>item.id===id);
    if(!current)return;
    const updated=transform(current);
    pendingMediaRef.current.set(id,updated);
    mediaSnapshotRef.current=mediaSnapshotRef.current.map(item=>item.id===id?updated:item);
    setMediaItems(prev=>prev.map(item=>item.id===id?updated:item));
    // A prior write may finish AFTER a new edit: commit revisions strictly in order.
    const before=mediaWriteQueueRef.current.get(id)||Promise.resolve();
    const write=before.catch(()=>{}).then(()=>storeMedia(updated));
    mediaWriteQueueRef.current.set(id,write);
    void write.catch(error=>{
      console.error('Không lưu được thay đổi ảnh/video:',error);
      alert('Không lưu được chỉnh sửa vào thư viện offline. Hãy kiểm tra bộ nhớ: '+String(error));
    });
  };

  // The export sheet owns a snapshot. Never commit a derivative over a newer
  // edit or a deleted/restored item, even if the ID is the same.
  const persistStampedVideo=async(item:MediaItem,stamped:Blob,stampConfig:WatermarkConfig)=>{
    const id=item.id;
    const current=()=>pendingMediaRef.current.get(id)||mediaSnapshotRef.current.find(m=>m.id===id);
    const stillCurrent=()=>!deletingMediaIdsRef.current.has(id)&&current()===item;
    const stale=()=>Error('Video đã thay đổi hoặc chuyển vào thùng rác. Hãy mở lại Lưu & Chia sẻ.');
    if(item.kind!=='video'||!item.rawBlob?.size||!stamped.size)throw Error('Video gốc hoặc bản có dấu không có dữ liệu.');
    if(!stillCurrent())throw stale();
    const before=mediaWriteQueueRef.current.get(id)||Promise.resolve();
    let accepted:MediaItem|undefined;
    let failure:{error:unknown}|undefined;
    // Register synchronously so deletion waits for an in-flight derivative.
    const write=before.then(async()=>{
      if(!stillCurrent())return;
      const updated={...item,stampedBlob:stamped,isStamped:false,stampedConfig:stampConfig,stampedCode:mediaStampCode(stampConfig.templateId,item),url:URL.createObjectURL(stamped)};
      try{await storeMedia(updated);}
      catch(error){URL.revokeObjectURL(updated.url);failure={error};return;}
      if(!stillCurrent()){URL.revokeObjectURL(updated.url);return;}
      pendingMediaRef.current.set(id,updated);
      mediaSnapshotRef.current=mediaSnapshotRef.current.map(m=>m.id===id?updated:m);
      setMediaItems(old=>old.map(m=>m.id===id?updated:m));
      setExportTargetItems(old=>old.map(m=>m===item?updated:m));
      window.setTimeout(()=>URL.revokeObjectURL(item.url),10000);
      accepted=updated;
    });
    mediaWriteQueueRef.current.set(id,write);
    await write;
    if(failure)throw failure.error;
    if(!accepted)throw stale();
    return accepted;
  };

  /** Per-photo settings must be persisted on that item's own record, never in
   * the global template. Keep captured original source and undo stale stamps. */
  const updateSelectedStampConfig=(patch:Partial<WatermarkConfig>)=>{
    if(patch.perPhotoOverrideEnabled!==undefined||patch.photoCodeSeq!==undefined||patch.photoCodePrefix!==undefined){
      updateWatermarkConfig(patch);return;
    }
    if(!activeMedia||activeMedia.id==='no-media'){updateWatermarkConfig(patch);return;}
    // Reject locked-media edits before touching the global camera settings.
    if(activeMedia.kind==='video'&&activeMedia.isStamped&&!activeMedia.stampedBlob){
      alert('Video này đã chèn dấu trực tiếp. Để đổi dấu cho lần quay tiếp theo, chọn Dấu cho camera.');return;
    }
    // Preserve the existing shared-mode behavior for explicit editable-media edits.
    if(!watermarkConfig.perPhotoOverrideEnabled)updateWatermarkConfig(patch);
    persistMediaRevision(activeMedia.id,m=>{
      let url=m.url;
      // Invalidate previously encoded imported video as well as photo previews.
      if(m.rawBlob&&m.stampedBlob){
        url=URL.createObjectURL(m.rawBlob);
        const old=m.url;window.setTimeout(()=>URL.revokeObjectURL(old),10000);
      }
      return {...m,timemarkCode:mediaTimemarkCode(m),watermarkOverride:{...m.watermarkOverride,...patch},
        // An imported video derivative is not a burned-in original. The guard
        // above still prevents changing camera video with an irreversibly baked stamp.
        isStamped:m.kind==='video'?false:m.isStamped,
        stampedBlob:undefined,stampedConfig:undefined,stampedCode:undefined,url};
    });
  };
  const selectedStampConfig=activeMedia?{
    ...mediaWatermarkConfig({...watermarkConfig,...activeMedia.captureWatermark,...activeMedia.watermarkOverride},activeMedia),
    perPhotoOverrideEnabled:watermarkConfig.perPhotoOverrideEnabled
  }:watermarkConfig;

  const handleUpdateEdits = (mediaId: string, nextEdits: ImageEdits) => {
    persistMediaRevision(mediaId,m=>{
      if(m.kind!=='photo'||!m.rawBlob||!m.stampedBlob)return {...m,edits:nextEdits};
      const previousUrl=m.url;
      const url=URL.createObjectURL(m.rawBlob);
      window.setTimeout(()=>URL.revokeObjectURL(previousUrl),10000);
      return {...m,edits:nextEdits,stampedBlob:undefined,url};
    });
  };

  const handleUpdateMediaMetadata = (
    id: string,
    patch: Partial<
      Pick<MediaItem, 'createdAt' | 'location' | 'coordinates' | 'customNote' | 'photoCode' | 'title'>
    >,
  ) => {
    persistMediaRevision(id,m=>{
      const next={...m,...patch};
      if(m.kind==='photo'){
        const stampMetadata={
          ...(patch.createdAt?{dateTimeIso:patch.createdAt,autoTime:false}:{}),
          ...(patch.location!==undefined?{locationText:patch.location}:{}),
          ...(patch.coordinates!==undefined?{coordinates:patch.coordinates}:{}),
          ...(patch.customNote!==undefined?{customNote:patch.customNote}:{})};
        // Captured photos retain their immutable capture preset. Imported photos
        // have no capture preset, so keep edits in the per-photo override.
        if(m.captureWatermark)next.captureWatermark={...m.captureWatermark,...stampMetadata};
        else next.watermarkOverride={...m.watermarkOverride,...stampMetadata};
        // Do not show/export an out-of-date JPEG after metadata changed.
        next.stampedBlob=undefined;
        if(m.rawBlob&&m.stampedBlob){
          next.url=URL.createObjectURL(m.rawBlob);
          const previousUrl=m.url;
          window.setTimeout(()=>URL.revokeObjectURL(previousUrl),10000);
        }
      }
      // A separately encoded video is editable; burned-in camera pixels are not.
      if(m.kind==='video'&&(!m.isStamped||!!m.stampedBlob)){
        const changed=(['createdAt','location','coordinates','customNote','photoCode'] as const)
          .some(key=>patch[key]!==undefined&&patch[key]!==m[key]);
        if(changed){
          const stampMetadata={
            ...(patch.createdAt?{dateTimeIso:patch.createdAt,autoTime:false}:{}),
            ...(patch.location!==undefined?{locationText:patch.location}:{}),
            ...(patch.coordinates!==undefined?{coordinates:patch.coordinates}:{}),
            ...(patch.customNote!==undefined?{customNote:patch.customNote}:{})};
          next.timemarkCode=mediaTimemarkCode(m);
          next.watermarkOverride={...m.watermarkOverride,...stampMetadata};
          next.isStamped=false;
          next.stampedBlob=undefined;
          next.stampedConfig=undefined;
          next.stampedCode=undefined;
          if(m.rawBlob&&m.stampedBlob){
            next.url=URL.createObjectURL(m.rawBlob);
            const previousUrl=m.url;
            window.setTimeout(()=>URL.revokeObjectURL(previousUrl),10000);
          }
        }
      }
      return next;
    });
  };

  const handleDeleteItems = async(ids:string[])=>{
    const unique=[...new Set(ids)].filter(id=>!deletingMediaIdsRef.current.has(id));
    if(!unique.length)return;
    // Take the lock synchronously, before any await. UI edit callbacks cannot
    // enqueue a stale revision after the pending-write snapshot is taken.
    unique.forEach(id=>deletingMediaIdsRef.current.add(id));
    try{
      await Promise.all(unique.map(id=>mediaWriteQueueRef.current.get(id)).filter((p):p is Promise<void>=>!!p));
      await removeMedia(unique); // atomic active→trash transaction
      unique.forEach(id=>{pendingMediaRef.current.delete(id);mediaWriteQueueRef.current.delete(id);});
      mediaSnapshotRef.current=mediaSnapshotRef.current.filter(item=>!unique.includes(item.id));
      setMediaItems(prev=>prev.filter(item=>!unique.includes(item.id)));
      if(unique.includes(activeMediaId))setActiveMediaId(mediaSnapshotRef.current[0]?.id||'');
      // A failed trash counter refresh cannot undo a successful IDB move.
      try{setTrashItems(await listTrashedMedia());}
      catch(error){console.warn('Đã chuyển ảnh vào thùng rác nhưng không tải được số lượng:',error);}
    }catch(e){alert('Không thể chuyển vào thùng rác. Ảnh/video vẫn giữ nguyên: '+String(e));}
    finally{unique.forEach(id=>deletingMediaIdsRef.current.delete(id));}
  };
  const handleRestoreTrash=async(ids:string[])=>{
    const restored=await restoreTrashedMedia(ids);
    if(!restored.length)throw Error('Không tìm thấy tệp cần khôi phục.');
    setMediaItems(prev=>[...restored,...prev].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
    setActiveMediaId(restored[0].id);
    setTrashItems(await listTrashedMedia());
  };

  const handlePurgeExpiredTrash=async()=>{
    const count=await purgeExpiredTrash();
    setTrashItems(await listTrashedMedia());
    return count;
  };

  const openExportSheet = (targets: MediaItem[]) => {
    if(!targets.length){alert('Chưa chọn ảnh/video để xuất.');return;}
    setExportTargetItems(targets);
    setExportSheetOpen(true);
  };

  const isFramedQaMode = activePreset.id !== 'fluid';

  const appShellContent = (
    <div data-hnl-app-shell="true" className="relative w-full h-full bg-[#060B14] text-[#F8FAFC] flex flex-col overflow-hidden">
      {/* Global web fallback picker: Android native picker is invoked from Library. */}
      <input id="hnl-studio-picker" type="file" accept="image/*,video/*" multiple hidden
        onChange={e=>{handlePickLocalMedia(e.currentTarget.files);e.currentTarget.value='';}} />
      {/* Main Content Area */}
      {route === 'camera' ? (
        <div className="flex-1 min-h-0 w-full h-full">
          <CameraApkScreen
            watermarkConfig={watermarkConfig}
            onChangeWatermarkConfig={updateWatermarkConfig}
            recentMedia={mediaItems}
            isLandscapeViewport={isLandscapeViewport}
            onCloseCamera={() => setRoute('home')}
            onOpenLibrary={() => {setReviewMediaId(mediaItems[0]?.id||'');setRoute('review');}}
            captureBlocked={!!recoveryItem}
            onCapturePhoto={handleCapturePhoto}
            onSaveVideo={handleSaveVideo}
            onShareMedia={(item) => openExportSheet([item])}
          />
        </div>
      ) : route === 'review' ? (
        <CameraRollScreen
          items={mediaItems}
          initialId={reviewMediaId}
          onBackToCamera={()=>setRoute('camera')}
          onOpenFullLibrary={()=>setRoute('library')}
          onEditMedia={item=>{setActiveMediaId(item.id);setStampsSubTab('editor');setRoute('stamps');}}
          onShareMedia={item=>openExportSheet([item])}
        />
      ) : (
        <>
          {/* Compact Android App Top Bar (Non-sticky to preserve mobile scroll height budget) */}
          <header
            className="shrink-0 px-4 py-2.5 bg-[#09111E] border-b border-white/[0.08] flex items-center justify-between gap-3"
            style={{ paddingTop: 'max(10px, var(--hnl-safe-top))' }}
          >
            <button
              type="button"
              onClick={() => setRoute('home')}
              aria-label="Trang chính HNL Mark"
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <HnlLogoPlaceholder size="sm" variant="navy-gold" />
              <span className="text-base font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap truncate">
                HNL Mark
              </span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {!isAndroidApk() && <button
                type="button"
                onClick={() => setQaModalOpen(true)}
                className="min-h-[38px] px-2.5 rounded-xl bg-[#111C30] hover:bg-[#17253D] border border-white/[0.08] text-[12px] font-medium text-[#94A3B8] hover:text-[#E2B74B] flex items-center gap-1.5 whitespace-nowrap"
                title="Kiểm thử 8 kích thước màn hình & bàn phím Android"
              >
                <MonitorSmartphone className="w-4 h-4 text-[#E2B74B]" />
                <span className="hidden sm:inline">
                  {isFramedQaMode ? activePreset.id : 'Viewport QA'}
                </span>
              </button>}
            </div>
          </header>

          {/* Scrollable Workspace */}
          {route==='library' && <div className="px-4 py-2 flex flex-wrap gap-2 items-center bg-[#0B1424] border-b border-white/10">
            <button type="button" onClick={()=>pickDeviceGallery()}
              className="min-h-9 px-3 rounded-xl bg-[#E2B74B] text-[#06101E] text-xs font-semibold">Chọn ảnh / video từ máy</button>
            <button type="button" onClick={()=>setRoute('scanner')}
              className="min-h-9 px-3 rounded-xl bg-[#17253D] text-[#E2B74B] text-xs font-semibold border border-[#E2B74B]/30">Quét tài liệu / CCCD</button>
            <input ref={restoreInput} type="file" accept=".zip,application/zip" hidden
              onChange={e=>{const file=e.target.files?.[0];if(file)void restoreLibraryZip(file).then(()=>alert('Đã khôi phục ZIP vào thư viện; dữ liệu cũ được giữ nguyên.'))
                .catch(err=>alert('Lỗi khôi phục ZIP: '+String(err)));e.currentTarget.value='';}}/>
            <button type="button" onClick={()=>restoreInput.current?.click()}
              className="min-h-9 px-3 rounded-xl bg-[#17253D] text-[#E2B74B] text-xs font-semibold">Khôi phục ZIP chứa ảnh gốc</button>
            <span className="text-[11px] text-[#94A3B8]">Khôi phục không ghi đè ảnh/video đã lưu.</span>
          </div>}
          <main className="flex-1 min-h-0 overflow-y-auto hnl-scroll pb-4">
            {route === 'scanner' && <DocumentScannerScreen onBack={()=>setRoute('library')} />}
            {route === 'home' && (
              <HomeScreen
                activeMedia={activeMedia ?? emptyPreview}
                watermarkConfig={selectedStampConfig}
                cameraConfig={watermarkConfig}
                mediaCount={mediaItems.length}
                onOpenCamera={() => setRoute('camera')}
                onOpenLibrary={() => setRoute('library')}
                onOpenEditor={() => {
                  setStampsSubTab('editor');
                  setRoute('stamps');
                }}
                onOpenStamps={() => {
                  setStampsSubTab('templates');
                  setRoute('stamps');
                }}
                onPickLocalMedia={handlePickLocalMedia}
                onSelectTemplate={(templateId) => {
                  const template=WATERMARK_TEMPLATES.find(t=>t.id===templateId);
                  if(!template)return;
                  // Quick selection is for the next capture, never the last saved media.
                  updateWatermarkConfig(quickTemplateSelectionPatch(template));
                }}
              />
            )}

            {route === 'library' && !libraryReady && <div className="p-5 text-[#94A3B8] text-sm">Đang mở thư viện an toàn…</div>}
            {route === 'library' && libraryReady && (
              <LibraryScreen
                items={mediaItems}
                activeMediaId={activeMedia?.id||''}
                watermarkConfig={watermarkConfig}
                onSelectActiveMedia={(item) => setActiveMediaId(item.id)}
                onEditMediaInEditor={(item) => {
                  setActiveMediaId(item.id);
                  setStampsSubTab('editor');
                  setRoute('stamps');
                }}
                onUpdateMediaMetadata={handleUpdateMediaMetadata}
                onDeleteItems={handleDeleteItems}
                trashItems={trashItems}
                onRestoreTrash={handleRestoreTrash}
                onPurgeExpiredTrash={handlePurgeExpiredTrash}
                onRestoreBackupFile={restoreLibraryZip}
                libraryLoadError={libraryLoadError}
                onRetryLoad={retryLibraryLoad}
                onTriggerExportSheet={openExportSheet}
                onOpenCamera={() => setRoute('camera')}
              />
            )}

            {route === 'stamps' && (
              <StampsAndSettingsScreen
                key={stampsSubTab}
                activeMedia={activeMedia ?? emptyPreview}
                config={selectedStampConfig}
                cameraConfig={watermarkConfig}
                cameraPreview={emptyPreview}
                initialSubTab={stampsSubTab}
                onChangeConfig={updateSelectedStampConfig}
                onChangeCameraConfig={updateWatermarkConfig}
                onUpdateEdits={handleUpdateEdits}
                onOpenLibrary={()=>setRoute('library')}
              />
            )}

            {route === 'export' && (
              <ExportScreen
                activeMedia={activeMedia}
                onOpenLibrary={()=>setRoute('library')}
                onOpenCamera={()=>setRoute('camera')}
                allMedia={mediaItems}
                watermarkConfig={watermarkConfig}
                onOpenActionSheet={openExportSheet}
              />
            )}
          </main>

          {/* Simulated Android Soft Keyboard Spacer (when enabled in QA) */}
          {simulateKeyboard && (
            <div className="shrink-0 h-[210px] bg-[#131924] border-t border-white/15 flex flex-col items-center justify-center px-4 text-center">
              <div className="text-xs font-medium text-[#94A3B8]">
                Bàn phím Android đang mở (Mô phỏng vùng chiếm 210px)
              </div>
              <button
                type="button"
                onClick={() => setSimulateKeyboard(false)}
                className="mt-2 px-3 py-1.5 rounded-lg bg-[#1E293B] text-xs text-[#E2B74B]"
              >
                Thu gọn bàn phím
              </button>
            </div>
          )}

          {/* Fixed 4-Tab Android Bottom Navigation */}
          <nav
            aria-label="Điều hướng chính"
            className="shrink-0 bg-[#09111E]/95 backdrop-blur-md border-t border-white/[0.08] grid grid-cols-4 items-center"
            style={{
              minHeight: '60px',
              paddingBottom: 'var(--hnl-safe-bottom)',
            }}
          >
            {[
              { id: 'camera' as const, label: 'Camera', icon: Camera },
              { id: 'library' as const, label: 'Thư viện', icon: FolderOpen },
              { id: 'stamps' as const, label: 'Cài dấu', icon: Stamp },
              { id: 'export' as const, label: 'Xuất', icon: Share2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive =
                route === tab.id || (route === 'editor' && tab.id === 'stamps') || (route === 'scanner' && tab.id === 'library');
              return (
                <button
                  key={tab.id}
                  aria-current={isActive?'page':undefined}
                  type="button"
                  onClick={() => {
                    if((window as any).__hnlStudioScanTask===true||(window as any).__hnlStudioExporting===true||(window as any).__hnlStudioRestoring===true)return;
                    if (tab.id === 'stamps') setStampsSubTab('templates');
                    setRoute(tab.id);
                  }}
                  className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    isActive ? 'text-[#E2B74B]' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Icon className="w-[20px] h-[20px]" />
                  <span className="text-[11px] font-medium whitespace-nowrap">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </>
      )}

      {/* Unified Export Action Sheet */}
      <ExportActionSheet
        onRestoreBackup={async(file)=>{const restored=await restoreProjectZip(file);if(restored.length){setMediaItems(old=>[...restored,...old]);setActiveMediaId(restored[0].id);}}}
        isOpen={exportSheetOpen}
        targetItems={exportTargetItems}
        watermarkConfig={watermarkConfig}
        onStampedMedia={persistStampedVideo}
        onValidateVideo={item=>{
          const current=pendingMediaRef.current.get(item.id)||mediaSnapshotRef.current.find(m=>m.id===item.id);
          if(deletingMediaIdsRef.current.has(item.id)||current!==item)
            throw Error('Video đã thay đổi hoặc chuyển vào thùng rác. Hãy mở lại Lưu & Chia sẻ.');
        }}
        onClose={() => setExportSheetOpen(false)}
      />

      {recoveryItem&&<div role="dialog" aria-modal="true" aria-label="Cứu tệp chưa lưu"
        className="absolute inset-0 z-[999] bg-black/85 flex items-center justify-center p-4">
        <div className="w-full max-w-sm max-h-full overflow-auto rounded-2xl border border-[#E2B74B]/50 bg-[#0D1729] p-4 space-y-3">
          <h2 className="text-base font-bold text-[#E2B74B]">Cứu {recoveryItem.kind==='video'?'video':'ảnh'} chưa lưu</h2>
          <p className="text-xs text-white break-words" role="alert">{recoveryMessage}</p>
          <p className="text-xs text-[#94A3B8]">{recoveryItem.sizeLabel}. Tệp chỉ đang giữ trong RAM. Không tắt, tải lại ứng dụng hoặc xóa dữ liệu khi chưa cứu tệp.</p>
          <button disabled={recoveryBusy} onClick={()=>void recoverCapture(true)} className="w-full min-h-11 rounded-xl bg-[#E2B74B] text-[#06101E] font-semibold text-sm disabled:opacity-40">Thử lưu lại thư viện</button>
          <button disabled={recoveryBusy} onClick={()=>void recoverCapture(false)} className="w-full min-h-11 rounded-xl bg-[#17253D] text-white text-sm disabled:opacity-40">Lưu tệp cứu hộ ra máy</button>
          {recoveryDownloaded&&<button disabled={recoveryBusy} onClick={()=>{if(window.confirm('Bạn đã mở và kiểm tra tệp tải xuống thành công?'))clearRecovery(recoveryItem,false);}} className="w-full min-h-11 rounded-xl border border-white/20 text-white text-sm disabled:opacity-40">Đã kiểm tra tệp tải xuống</button>}
          {recoveryBusy&&<p role="status" className="text-xs text-[#E2B74B]">Đang cứu tệp…</p>}
        </div>
      </div>}
      {/* Responsive & Soft Keyboard QA Modal */}
      <ViewportTesterModal
        isOpen={qaModalOpen}
        activePreset={activePreset}
        simulateKeyboard={simulateKeyboard}
        onSelectPreset={setActivePreset}
        onToggleKeyboard={() => setSimulateKeyboard((k) => !k)}
        onClose={() => setQaModalOpen(false)}
      />
    </div>
  );

  // If QA Viewport frame is active, wrap neatly inside exact pixel container
  if (isFramedQaMode) {
    return (
      <div className="min-h-screen w-full bg-[#030509] flex flex-col items-center justify-center p-4 gap-3 overflow-auto">
        <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
          <span className="font-mono-tabular text-[#E2B74B] font-semibold">
            {activePreset.label}
          </span>
          <button
            type="button"
            onClick={() => setQaModalOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-[#111C30] border border-white/10 text-white hover:border-[#E2B74B]"
          >
            Đổi kích thước
          </button>
          <button
            type="button"
            onClick={() => {
              setActivePreset(VIEWPORT_PRESETS[0]);
              setSimulateKeyboard(false);
            }}
            className="px-2.5 py-1 rounded-lg bg-white/10 text-white hover:bg-white/20"
          >
            Thoát khung QA
          </button>
        </div>

        <div
          style={{
            width: `${activePreset.width}px`,
            height: `${activePreset.height}px`,
          }}
          className="rounded-[24px] overflow-hidden border border-white/20 shadow-2xl shrink-0"
        >
          {appShellContent}
        </div>
      </div>
    );
  }

  return <div className="w-screen h-[100dvh] overflow-hidden">{appShellContent}</div>;
}

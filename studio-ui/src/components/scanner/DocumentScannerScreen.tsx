import {isScanPrintMode,type ScanPrintMode,readPrintProfile,type ScanPrintProfile} from '../../services/scannerEdits';
import {AccordionSection} from '../common/AccordionSection';
import {DisclosureSummary} from '../common/DisclosureHeader';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import JSZip from 'jszip';
import {inspectHnlZip,readCheckedZipEntry,HNL_MANIFEST_LIMIT} from '../../services/zipSafety';
import {ArrowDown,ArrowLeft,ArrowUp,Camera,Download,FileImage,FileText,Folder,FolderPlus,ImagePlus,Loader2,Move,RotateCcw,RotateCw,FlipHorizontal,FlipVertical,Save,ScanLine,Trash2,Upload,X} from 'lucide-react';
import {saveToDevice} from '../../services/deviceBridge';
import {IdCardPrintSettings} from './IdCardPrintSettings';
import {ScanPrintControls} from './ScanPrintControls';
import {processScanBatchPage,scanBatchTargets,type ScanBatchScope} from '../../services/scannerBatchEdits';
import {detectScannerTextOrientation,textRotationOps} from '../../services/scannerTextOrientation';
import {DEFAULT_ID_CARD_LAYOUT,planIdCardPages,type IdCardLayoutOptions,type IdCardPagePlan} from '../../services/scannerPrintLayout';
import {scannerTapOnVideo} from '../../services/scannerFocusGeometry';
import {advanceScannerAuto,freshScannerAutoState,markScannerAutoCaptured,measureScannerAutoFrame,pauseScannerAuto,scannerAutoFinalFrameMatches,
 type ScannerAutoRequest,type ScannerAutoStatus,type ScannerAutoEvidence} from '../../services/scannerAutoCapture';
import {scannerLiveContainRect,scannerLiveSourceCrop,scannerLiveQuadsAgree,scannerLiveStabilizeQuad,waitForScannerFrame,type LiveFrameRect} from '../../services/scannerLiveEdges';
import {SCANNER_LOUPE_IMAGE_SIZE,scannerPointAtPointer,scannerCornerWithOffset,scannerLoupeImageRect,scannerLoupeViewportPosition} from '../../services/scannerMagnifier';
import {
 DEFAULT_CORNERS,SCAN_DETECTOR_REVISION,needsScanDetectorUpgrade,queueFailedScanDetectorUpgrade,createScannerPdf,paperSize,flattenDocument,renderScanPrintCopy,listScanFolders,listScans,getScan,newScanId,putScan,putScanFolder,saveAutomaticScanIfUnedited,saveProcessedScanIfCurrent,unchangedScanProcessingInputs,scanSharpnessPercent,safeScanQuality,
 initScanWarpGrid,scanWarpOuterCorners,validScanWarp,transformScanWarpGrid,suggestScanWarpDraft,
 addApprovedScanRegions,addScanRegionManually,suggestMultipleDocumentEdges,suggestDocumentEdgesWithinRegion,
 removeScan,restoreScanBatch,updateScanBatch,estimateScanCornersIfUnedited,suggestDocumentEdges,reconcileSavedScanCorners,detectDocumentEdges,validCorners,scannerOrientedPreview,
 type ScanCorners,type ScanFilter,type ScanSharpness,type ScanQuality,type ScanWarpGrid,type ScanFolder,type ScanPage,type ScanPaper,type PdfExportOptions,type ScanDocumentType,type ScanPoint
} from '../../services/documentScanner';
import {scanQuadAfterOp,normalizeScanOps,safeScanOps,safeScanColor,DEFAULT_SCAN_COLOR,type ScanImageOp,type ScanColorAdjust} from '../../services/scannerEdits';

type Props={onBack:()=>void};
const AUTO_SCAN_LABELS:Record<ScannerAutoStatus,string>={
 searching:'Tự chụp · đưa đủ bốn góc vào khung',moving:'Tự chụp · giữ yên camera',
 light:'Tự chụp · điều chỉnh ánh sáng',blur:'Tự chụp · cần nét hơn',
 holding:'Tự chụp · đang kiểm tra độ ổn định',ready:'Tự chụp · đang xác nhận khung',
 next:'Đã chụp · đưa tài liệu ra khỏi khung để đổi trang',
 paused:'Tự chụp · tạm chờ',
};
const FILTERS:{id:ScanFilter;name:string}[]=[
 {id:'color',name:'Màu gốc'}, {id:'enhance',name:'Làm rõ'}, {id:'gray',name:'Thang xám'},
 {id:'bw',name:'Đen trắng'}, {id:'paper',name:'Giấy trắng'},
 {id:'shadow',name:'Khử bóng'}, {id:'clean-paper',name:'Nền sáng giữ màu'}, {id:'detail',name:'Nét chữ giữ màu'},
 {id:'print-color',name:'In rõ – màu'}, {id:'print-gray',name:'In rõ – đen trắng'},
];
const tidy=(v:string)=>v.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,70)||'Tai_lieu';
const fileStem=(v:string)=>tidy(v.replace(/\.[^.]+$/,''));
const clamp=(n:number)=>Math.max(.001,Math.min(.999,n));
const emptyCorners=()=>DEFAULT_CORNERS.map(p=>({...p})) as ScanCorners;

export const DocumentScannerScreen:React.FC<Props>=({onBack})=>{
 const [folders,setFolders]=useState<ScanFolder[]>([]),[pages,setPages]=useState<ScanPage[]>([]);
 const [currentFolder,setCurrentFolder]=useState('*');
 const [selection,setSelection]=useState<string[]>([]);
 const [folderName,setFolderName]=useState('');
 const [editingId,setEditingId]=useState<string|null>(null),[showResult,setShowResult]=useState(false);
 const [scanCompactPreview,setScanCompactPreview]=useState(false);
 const [cornerDraft,setCornerDraft]=useState<ScanCorners>(emptyCorners());
 const [scanWarpDraft,setScanWarpDraft]=useState<ScanWarpGrid|null>(null);
 const [filterDraft,setFilterDraft]=useState<ScanFilter>('enhance');
 const [scanSharpnessDraft,setScanSharpnessDraft]=useState<ScanSharpness>('auto');
 const [scanSharpnessLevelDraft,setScanSharpnessLevelDraft]=useState(45);
 const [scanQualityDraft,setScanQualityDraft]=useState<ScanQuality>('high');
 const [scanOpsDraft,setScanOpsDraft]=useState<ScanImageOp[]>([]);
 const [scanColorDraft,setScanColorDraft]=useState<ScanColorAdjust>({...DEFAULT_SCAN_COLOR});
 const [scanDocumentType,setScanDocumentType]=useState<ScanDocumentType>('auto');
 const [scanTextAuto,setScanTextAuto]=useState(()=>{try{return localStorage.getItem('hnlmark.scan.auto-text-orientation')!=='off'}catch{return true}});
 const scanTextAutoRef=useRef(scanTextAuto);scanTextAutoRef.current=scanTextAuto;
 const scanOrientationAbort=useRef<AbortController|null>(null);
 const scanMounted=useRef(true);
 const scanOrientationDraftRef=useRef({corners:cornerDraft,ops:scanOpsDraft,warp:scanWarpDraft});
 scanOrientationDraftRef.current={corners:cornerDraft,ops:scanOpsDraft,warp:scanWarpDraft};
 const setTextAuto=(value:boolean)=>{scanTextAutoRef.current=value;setScanTextAuto(value);if(!value)scanOrientationAbort.current?.abort();try{localStorage.setItem('hnlmark.scan.auto-text-orientation',value?'on':'off')}catch{/* session preference remains */}};
 const [dragFocus,setDragFocus]=useState<ScanPoint|null>(null);
 const [lensViewport,setLensViewport]=useState<{left:number;top:number}|null>(null);
 const [working,setWorking]=useState(false),[notice,setNotice]=useState(''),[problem,setProblem]=useState('');
 const workingRef=useRef(false);
 useEffect(()=>()=>{(window as any).__hnlStudioScanTask=false;},[]);
 const [batchScope,setBatchScope]=useState<ScanBatchScope>('selected');
 const [batchFilter,setBatchFilter]=useState<ScanFilter>('enhance');
 const [batchSharpness,setBatchSharpness]=useState(45);
 const [batchQuality,setBatchQuality]=useState<ScanQuality>('high');
 const [batchApplyColor,setBatchApplyColor]=useState(false);
 const [batchColor,setBatchColor]=useState<ScanColorAdjust>({...DEFAULT_SCAN_COLOR});
 const [batchRunning,setBatchRunning]=useState(false),[batchStatus,setBatchStatus]=useState('');
 const batchPanelRef=useRef<HTMLDivElement>(null);
 const [batchOpen,setBatchOpen]=useState(false);
 const [batchProgress,setBatchProgress]=useState<{done:number;total:number}|null>(null);
 const [paper,setPaper]=useState<ScanPaper>('A4'),[landscape,setLandscape]=useState(false);
 const [pdfPrintMode,setPdfPrintMode]=useState<'saved'|ScanPrintMode>('saved');
 const [printProfile,setPrintProfile]=useState<ScanPrintProfile>(()=>readPrintProfile());
 const [printPreviewPageId,setPrintPreviewPageId]=useState('');
 const [printCompare,setPrintCompare]=useState<'saved'|'print'>('print');
 const [printPreview,setPrintPreview]=useState<{url:string;error:string;key:string}>({url:'',error:'',key:''});
 const [twoPerPage,setTwoPerPage]=useState(false),[idCardPrintSize,setIdCardPrintSize]=useState(false),[margin,setMargin]=useState(10);
 const [customW,setCustomW]=useState(210),[customH,setCustomH]=useState(297);
 const [idCardLayout,setIdCardLayout]=useState<IdCardLayoutOptions>({...DEFAULT_ID_CARD_LAYOUT});
 const [draggingId,setDraggingId]=useState<string|null>(null);
 // The file input's capture=environment is only a picker hint on Android WebView.
 // Use an actual in-app MediaStream, kept open across continuous page captures.
 const [scanCameraOpen,setScanCameraOpen]=useState(false);
 const [scanMode,setScanMode]=useState<'single'|'continuous'>('continuous');
 const [scanAutoEnabled,setScanAutoEnabled]=useState(false);
 const [scanAutoStatus,setScanAutoStatus]=useState<ScannerAutoStatus>('searching');
 const scanAutoEnabledRef=useRef(false),scanAutoStateRef=useRef(freshScannerAutoState());
 const scanAutoHoldUntil=useRef(0),scanCameraAdjustments=useRef(0);
 const scanAutoCaptureNow=useRef<(request:ScannerAutoRequest)=>void>(()=>{});
 const [scanSplitMode,setScanSplitMode]=useState<'one'|'multiple'>('one');
 const scanSplitModeRef=useRef(scanSplitMode);scanSplitModeRef.current=scanSplitMode;
 // Proposed regions are draft-only until the user reviews the SOURCE image.
 const [scanSplitPreview,setScanSplitPreview]=useState<{pageId:string;sourceCorners:ScanCorners;corners:ScanCorners[]}|null>(null);
 const [scanSplitSelected,setScanSplitSelected]=useState<number[]>([]);
 const [cameraFacing,setCameraFacing]=useState<'environment'|'user'>('environment');
 const [scanCameraReady,setScanCameraReady]=useState(false);
 const [scanCameraError,setScanCameraError]=useState('');
 const [scanCameraBusy,setScanCameraBusy]=useState(false);
 const [scanPendingCount,setScanPendingCount]=useState(0);
 const [scanQueueError,setScanQueueError]=useState('');
 const [scanCameraNotice,setScanCameraNotice]=useState('');
 const [scanZoom,setScanZoom]=useState(1),[scanZoomMax,setScanZoomMax]=useState(4),[scanNativeZoom,setScanNativeZoom]=useState(false);
 const [scanExposure,setScanExposure]=useState(0),[scanNativeExposure,setScanNativeExposure]=useState(false);
 const [scanFocusPoint,setScanFocusPoint]=useState<{x:number;y:number}|null>(null);
 const scanZoomRef=useRef(1),scanExposureRef=useRef(0),scanZoomNativeRef=useRef(false),scanExposureNativeRef=useRef(false);
 const scanPinchRef=useRef<{distance:number;zoom:number}|null>(null),scanDidPinchRef=useRef(false);
 const scanLastPinchRef=useRef(0);
 const scanCameraCapabilities=useRef<{exposure?:{min:number;max:number;step?:number}}|null>(null);
 const [scanSessionIds,setScanSessionIds]=useState<string[]>([]);
 const scanSessionIdsRef=useRef<string[]>([]);
 const scanVideoRef=useRef<HTMLVideoElement>(null),scanStreamRef=useRef<MediaStream|null>(null);
 const scanCaptureLock=useRef(false);
 const scanCaptureCounter=useRef(0),scanCaptureSessionSerial=useRef(0);
 // Queue at most three raw camera snapshots; JPEG encoding / IDB writing can
 // happen after shutter release without keeping the user's button blocked.
 type ScanPendingFrame={canvas:HTMLCanvasElement;id:string;time:number;folder:string;
  kind:ScanDocumentType;live:ScanCorners|null;mode:'single'|'continuous';split:'one'|'multiple';name:string;sessionSerial:number};
 const scanPendingFrames=useRef<ScanPendingFrame[]>([]),scanSavingRef=useRef(false);
 const scanFinishRequestedRef=useRef(false),scanSessionSavedPages=useRef<ScanPage[]>([]);
 const scanAutoDetectQueue=useRef<Promise<void>>(Promise.resolve());
 const scanCameraOpenRef=useRef(false);scanCameraOpenRef.current=scanCameraOpen;
 const scanDirtyDrafts=useRef<Set<string>>(new Set());
 const scanLiveSnapshotRef=useRef<{corners:ScanCorners;at:number;width:number;height:number;zoom:number;facing:string;geometry:string}|null>(null);
 const scannerEditingIdRef=useRef<string|null>(null);
 scannerEditingIdRef.current=editingId;
 const scanPreviewViewportRef=useRef<HTMLDivElement>(null);
 const scanMainPreviewRef=useRef<HTMLDivElement>(null),scanEditorRegionRef=useRef<HTMLDivElement>(null);
 const [scanLiveCorners,setScanLiveCorners]=useState<ScanCorners|null>(null);
 const [scanLiveFrameRect,setScanLiveFrameRect]=useState<LiveFrameRect|null>(null);
 const [scanLiveStatus,setScanLiveStatus]=useState<'searching'|'tracking'|'unavailable'>('searching');
 const toggleScannerAuto=(enabled:boolean)=>{
  scanAutoEnabledRef.current=enabled;setScanAutoEnabled(enabled);
  scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
  setScanAutoStatus(scanAutoStateRef.current.latched?'next':'searching');
  scanAutoHoldUntil.current=performance.now()+350;
 };
 const pauseScannerAutoForAdjustment=()=>{
  scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
  scanAutoHoldUntil.current=performance.now()+900;
  if(scanAutoEnabledRef.current)setScanAutoStatus('paused');
 };
 const scannerZoomTo=async(value:number)=>{
  const zoom=Math.max(1,Math.min(scanZoomMax,Math.round(value*10)/10));
  pauseScannerAutoForAdjustment();
  scanZoomRef.current=zoom;setScanZoom(zoom);
  scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');
  if(!scanZoomNativeRef.current)return;
  const track=scanStreamRef.current?.getVideoTracks()[0];
  if(!track)return;
  scanCameraAdjustments.current++;
  try{await track.applyConstraints({advanced:[{zoom} as MediaTrackConstraintSet]});}
  catch{scanZoomNativeRef.current=false;setScanNativeZoom(false);setScanCameraNotice('Zoom phần cứng không khả dụng, đã chuyển sang phóng to ảnh quét.');}
  finally{scanCameraAdjustments.current--;pauseScannerAutoForAdjustment();}
 };
 const scannerExposureTo=async(value:number)=>{
  const ev=Math.max(-2,Math.min(2,Math.round(value*2)/2));
  pauseScannerAutoForAdjustment();
  scanExposureRef.current=ev;setScanExposure(ev);
  scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');
  if(!scanExposureNativeRef.current)return;
  const track=scanStreamRef.current?.getVideoTracks()[0];
  const caps=scanCameraCapabilities.current?.exposure;
  if(!track||!caps)return;
  const nativeValue=Math.max(caps.min,Math.min(caps.max,ev));
  scanCameraAdjustments.current++;
  try{await track.applyConstraints({advanced:[{exposureCompensation:nativeValue} as MediaTrackConstraintSet]});}
  catch{scanExposureNativeRef.current=false;setScanNativeExposure(false);setScanCameraNotice('Bù sáng cảm biến không hỗ trợ; dùng bù sáng khi xuất JPEG.');}
  finally{scanCameraAdjustments.current--;pauseScannerAutoForAdjustment();}
 };
 const scannerFocusAt=async(event:React.MouseEvent<HTMLVideoElement>)=>{
  if(scanDidPinchRef.current||!scanCameraReady)return;
  const video=event.currentTarget;
  const sensorPoint=scannerTapOnVideo(event,video.getBoundingClientRect(),video.videoWidth,video.videoHeight);
  if(!sensorPoint)return; // Don't focus on black letterboxes.
  pauseScannerAutoForAdjustment();
  const {x,y}=sensorPoint;
  // The ring belongs to the whole clipped viewport, not the smaller raw
  // object-contain rectangle. This also works with CSS digital zoom.
  const parentRect=video.parentElement?.getBoundingClientRect();
  if(parentRect?.width&&parentRect.height){
   setScanFocusPoint({x:(event.clientX-parentRect.left)/parentRect.width,
     y:(event.clientY-parentRect.top)/parentRect.height});
   window.setTimeout(()=>setScanFocusPoint(null),1100);
  }
  const track=scanStreamRef.current?.getVideoTracks()[0];
  if(!track){return;}
  const caps=track.getCapabilities?.() as MediaTrackCapabilities&{pointsOfInterest?:unknown;focusMode?:string[]} | undefined;
  if(!caps||!caps.pointsOfInterest){
   setScanCameraNotice('Camera đang dùng lấy nét tự động; WebView không hỗ trợ chọn điểm AF.');return;
  }
  scanCameraAdjustments.current++;
  try{
   const constraint={pointsOfInterest:[{x,y}],...(caps.focusMode?.includes('single-shot')?{focusMode:'single-shot'}:{})} as unknown as MediaTrackConstraintSet;
   await track.applyConstraints({advanced:[constraint]});setScanCameraNotice('Đã yêu cầu lấy nét tại điểm chạm; camera chưa xác nhận kết quả AF.');
  }catch{setScanCameraNotice('Máy không hỗ trợ lấy nét theo điểm; vẫn dùng AF tự động.');}
  finally{scanCameraAdjustments.current--;pauseScannerAutoForAdjustment();}
 };
 const scannerPinchStart=(event:React.TouchEvent<HTMLDivElement>)=>{
  if(event.touches.length!==2)return;
  const [a,b]=[event.touches[0],event.touches[1]];
  scanPinchRef.current={distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),zoom:scanZoomRef.current};
  scanDidPinchRef.current=true;pauseScannerAutoForAdjustment();
 };
 const scannerPinchMove=(event:React.TouchEvent<HTMLDivElement>)=>{
  if(event.touches.length!==2||!scanPinchRef.current)return;
  event.preventDefault();
  const now=Date.now();if(now-scanLastPinchRef.current<55)return;
  scanLastPinchRef.current=now;
  const [a,b]=[event.touches[0],event.touches[1]];
  const distance=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  void scannerZoomTo(scanPinchRef.current.zoom*distance/Math.max(1,scanPinchRef.current.distance));
 };
 const scannerPinchEnd=(event:React.TouchEvent<HTMLDivElement>)=>{
  if(event.touches.length<2){scanPinchRef.current=null;pauseScannerAutoForAdjustment();
   window.setTimeout(()=>{scanDidPinchRef.current=false;},250);}
 };

 const importInput=useRef<HTMLInputElement>(null),cameraInput=useRef<HTMLInputElement>(null),restoreInput=useRef<HTMLInputElement>(null);
 const abortProcessing=useRef<AbortController|null>(null),dragPoint=useRef<number|null>(null),dragPointerId=useRef<number|null>(null);
 const dragOffset=useRef<ScanPoint>({x:0,y:0}),stageRef=useRef<HTMLDivElement>(null),sourceImageRef=useRef<HTMLImageElement>(null),lensCanvasRef=useRef<HTMLCanvasElement>(null);
 // Stop tracks on camera close, navigation, facing-mode switch or unmount.
 useEffect(()=>{
  if(!scanCameraOpen)return;
  let canceled=false;
  setScanCameraReady(false);setScanCameraError('');
  const open=async()=>{
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Thiết bị / WebView chưa hỗ trợ camera trực tiếp');
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
     facingMode:{ideal:cameraFacing},width:{ideal:3200},height:{ideal:2400},frameRate:{ideal:30}
    }});
    if(canceled){stream.getTracks().forEach(track=>track.stop());return;}
    scanStreamRef.current=stream;
    const video=scanVideoRef.current;
    if(!video){stream.getTracks().forEach(track=>track.stop());return;}
    video.srcObject=stream;
    // Some Android WebViews do not auto-start a dynamically mounted <video>.
    await video.play();
    if(!canceled){
     const track=stream.getVideoTracks()[0];
     const caps=track?.getCapabilities?.() as MediaTrackCapabilities&{zoom?:{min:number;max:number;step?:number};exposureCompensation?:{min:number;max:number;step?:number}} | undefined;
     const nativeZoom=!!caps?.zoom&&caps.zoom.max>1;
     scanZoomNativeRef.current=nativeZoom;setScanNativeZoom(nativeZoom);
     setScanZoomMax(nativeZoom?Math.min(8,caps!.zoom!.max):4);
     scanZoomRef.current=1;setScanZoom(1);
     const nativeEv=!!caps?.exposureCompensation;
     scanExposureNativeRef.current=nativeEv;setScanNativeExposure(nativeEv);
     scanCameraCapabilities.current={exposure:caps?.exposureCompensation};
     scanExposureRef.current=0;setScanExposure(0);
     setScanCameraReady(true);
    }
   }catch(error){if(!canceled)setScanCameraError('Không mở được camera: '+String(error));}
  };
  void open();
  return ()=>{
   canceled=true;
   scanStreamRef.current?.getTracks().forEach(track=>track.stop());scanStreamRef.current=null;
   if(scanVideoRef.current)scanVideoRef.current.srcObject=null;
  };
 },[scanCameraOpen,cameraFacing]);

 const scanFrameGeometry=(video:HTMLVideoElement)=>[
  video.videoWidth,video.videoHeight,scanZoomRef.current,scanZoomNativeRef.current,
  scanExposureRef.current,scanExposureNativeRef.current,cameraFacing,scanDocumentType
 ].join('|');
 // Analyze a small downsampled live frame about once per second. Both detector
 // passes work entirely offline. No edge is shown as "found" until two nearby
 // estimates agree. Stop on screen close / camera swap / camera not ready.
 useEffect(()=>{
  scanLiveSnapshotRef.current=null;
  setScanLiveCorners(null);setScanLiveFrameRect(null);setScanLiveStatus('searching');
  if(!scanCameraOpen||!scanCameraReady)return;
  let disposed=false,timeout=0,previous:ScanCorners|null=null,tracked:ScanCorners|null=null,streak=0,misses=0,geometry='',lastVideoTime=-1,lastAnalyzedAt=0,lastPresentedFrames=-1;
  let lastSource:HTMLVideoElement['srcObject']|undefined,frameAbort=new AbortController();
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx){setScanLiveStatus('unavailable');return;}
  const check=async()=>{
   if(disposed)return;
   const video=scanVideoRef.current,viewport=scanPreviewViewportRef.current;
   let nextDelay=800;
   if(video&&viewport&&document.visibilityState==='visible'&&!video.paused&&!video.ended&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
    const display=scannerLiveContainRect(viewport.clientWidth,viewport.clientHeight,video.videoWidth,video.videoHeight);
    if(display)setScanLiveFrameRect(old=>old&&Math.abs(old.left-display.left)<.5&&Math.abs(old.top-display.top)<.5&&Math.abs(old.width-display.width)<.5&&Math.abs(old.height-display.height)<.5?old:display);
    try{
     const currentGeometry=scanFrameGeometry(video);
     if(currentGeometry!==geometry||video.srcObject!==lastSource){
      lastSource=video.srcObject;geometry=currentGeometry;previous=null;tracked=null;streak=0;misses=0;lastVideoTime=-1;lastPresentedFrames=-1;
      scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
      scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');
     }
     // Never scan the same frame twice or spend detector time on a paused/hidden stream.
     // A duplicate does not count towards the two-frame edge stability or auto shutter dwell.
     const sourceAtRequest=video.srcObject,requestAbort=frameAbort;
     const stamp=await waitForScannerFrame(video,lastVideoTime,lastPresentedFrames,requestAbort.signal);
     if(disposed)return;
     const freshVideo=stamp!==null&&!requestAbort.signal.aborted&&scanVideoRef.current===video&&video.srcObject===sourceAtRequest&&
      !video.paused&&!video.ended&&document.visibilityState==='visible'&&currentGeometry===scanFrameGeometry(video);
     if(!freshVideo){
      const rewind=Number.isFinite(video.currentTime)&&video.currentTime<lastVideoTime;
      if(rewind||!Number.isFinite(video.currentTime)||performance.now()-lastAnalyzedAt>=1600){
       previous=null;tracked=null;streak=0;misses=0;scanLiveSnapshotRef.current=null;
       setScanLiveCorners(null);setScanLiveStatus('searching');
       if(rewind)lastVideoTime=-1;
       lastPresentedFrames=-1;
      }
      scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
      if(scanAutoEnabledRef.current)setScanAutoStatus('paused');
      if(!disposed)timeout=window.setTimeout(check,400);
      return;
     }
     lastVideoTime=stamp!.mediaTime;if(stamp!.presentedFrames!==null)lastPresentedFrames=stamp!.presentedFrames;
     lastAnalyzedAt=performance.now();
     const factor=Math.min(1,320/Math.max(video.videoWidth,video.videoHeight));
     const width=Math.max(80,Math.round(video.videoWidth*factor)),height=Math.max(80,Math.round(video.videoHeight*factor));
     if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
     const crop=scannerLiveSourceCrop(video.videoWidth,video.videoHeight,scanZoomNativeRef.current?1:scanZoomRef.current);
     ctx.filter=scanExposureNativeRef.current?'none':`brightness(${Math.max(.35,1+scanExposureRef.current*.2)})`;
     ctx.drawImage(video,crop.left,crop.top,crop.width,crop.height,0,0,width,height);
     ctx.filter='none';
     const sampledAt=performance.now();
     const frame=ctx.getImageData(0,0,width,height);
     const start=performance.now();
     const found=detectDocumentEdges(frame,scanDocumentType);
     const analysisMs=performance.now()-start;
     if(analysisMs>400)nextDelay=1900;
     else if(analysisMs>170)nextDelay=1150;
     else if(scanAutoEnabledRef.current&&analysisMs<=130)nextDelay=500;
     if(found.confidence==='estimated'&&validCorners(found.corners)){
      misses=0;
      if(previous&&scannerLiveQuadsAgree(previous,found.corners)){
       streak++;
       if(streak>=2){
        tracked=tracked?scannerLiveStabilizeQuad(tracked,found.corners):found.corners;
        scanLiveSnapshotRef.current={corners:found.corners,at:performance.now(),width:video.videoWidth,
         height:video.videoHeight,zoom:scanZoomRef.current,facing:cameraFacing,geometry};
        setScanLiveCorners(tracked);setScanLiveStatus('tracking');
       }
      }else{
       streak=1;tracked=null;scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');
      }
      previous=found.corners;
     }else{
      previous=null;streak=0;misses++;scanLiveSnapshotRef.current=null;
      if(misses>=2){tracked=null;scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');}
     }
     if(scanAutoEnabledRef.current){
      const available=freshVideo&&!video.paused&&document.visibilityState==='visible'&&
       scanSplitModeRef.current==='one'&&!scanPinchRef.current&&scanCameraAdjustments.current===0&&
       performance.now()>=scanAutoHoldUntil.current&&!scanCaptureLock.current&&!scanSavingRef.current&&
       !scanPendingFrames.current.length&&!scanFinishRequestedRef.current&&scanCameraOpenRef.current;
      // Detector confidence is used for the removal latch; only a confirmed
      // current snapshot can authorize a shutter. A blurred/absent frame resets dwell.
      const evidence=measureScannerAutoFrame(frame,found.confidence==='estimated'&&validCorners(found.corners)?found.corners:null);
      const step=advanceScannerAuto(scanAutoStateRef.current,evidence,sampledAt,available);
      scanAutoStateRef.current=step.state;setScanAutoStatus(step.status);
      if(step.capture&&scanLiveSnapshotRef.current?.geometry===geometry&&performance.now()-sampledAt<1000)
       scanAutoCaptureNow.current({evidence,geometry,sampledAt});
     }
    }catch(error){
     previous=null;streak=0;misses++;scanLiveSnapshotRef.current=null;
     if(misses>=2){tracked=null;scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('unavailable');}
     scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
     if(scanAutoEnabledRef.current)setScanAutoStatus('paused');
     console.warn('Scanner live edges unavailable; manual capture remains available:',error);
     nextDelay=2100;
    }
   }else{previous=null;tracked=null;streak=0;misses=0;geometry='';lastVideoTime=-1;lastPresentedFrames=-1;lastSource=undefined;
    scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
    if(scanAutoEnabledRef.current)setScanAutoStatus('paused');
    scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');}
   if(!disposed)timeout=window.setTimeout(check,nextDelay);
  };
  const onVisibility=()=>{if(document.visibilityState!=='visible'){
   toggleScannerAuto(false);scanLiveSnapshotRef.current=null;
   frameAbort.abort();frameAbort=new AbortController();
   previous=null;tracked=null;streak=0;misses=0;lastVideoTime=-1;lastAnalyzedAt=0;lastPresentedFrames=-1;lastSource=undefined;
   setScanLiveCorners(null);setScanLiveStatus('searching');
  }};
  document.addEventListener('visibilitychange',onVisibility);
  timeout=window.setTimeout(check,500);
  return()=>{disposed=true;frameAbort.abort();scanLiveSnapshotRef.current=null;scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);
   document.removeEventListener('visibilitychange',onVisibility);window.clearTimeout(timeout);};
 },[scanCameraOpen,scanCameraReady,cameraFacing,scanDocumentType]);

 useEffect(()=>{let alive=true;scanMounted.current=true;Promise.all([listScans(),listScanFolders()]).then(([p,f])=>{if(alive){setPages(p);setFolders(f);p.filter(page=>page.autoProcessPending&&!page.processed).forEach(page=>queueScanEdgeEstimate(page,'one',-1));}}).catch(e=>{if(alive)setProblem('Không mở được thư viện quét: '+String(e));});return()=>{alive=false;scanMounted.current=false;scanOrientationAbort.current?.abort();abortProcessing.current?.abort();};},[]);
 const displayUrls=useMemo(()=>Object.fromEntries(pages.map(p=>[p.id,URL.createObjectURL(p.processed||p.original)])),[pages]);
 useEffect(()=>()=>Object.values(displayUrls).forEach(url=>URL.revokeObjectURL(url)),[displayUrls]);
 const editing=pages.find(p=>p.id===editingId);
 // The workspace scrolls inside <main>, below the app header. Pin only a
 // compact duplicate while the large draggable preview is off screen. Never
 // create a second processing pass or obstruct the four-corner canvas.
 useEffect(()=>{
  if(!editingId){setScanCompactPreview(false);return;}
  const preview=scanMainPreviewRef.current,region=scanEditorRegionRef.current;
  const scroller=preview?.closest('main');
  if(!preview||!region||!scroller)return;
  let frame=0;
  const check=()=>{
   const top=scroller.getBoundingClientRect().top;
   const previewBottom=preview.getBoundingClientRect().bottom;
   const editorBottom=region.getBoundingClientRect().bottom;
   const show=window.innerWidth<768&&previewBottom<top-4&&editorBottom>top+210;
   setScanCompactPreview(current=>current===show?current:show);
  };
  const onScroll=()=>{if(frame)window.cancelAnimationFrame(frame);frame=window.requestAnimationFrame(check);};
  scroller.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',onScroll);
  check();
  return()=>{scroller.removeEventListener('scroll',onScroll);window.removeEventListener('resize',onScroll);
   if(frame)window.cancelAnimationFrame(frame);};
 },[editingId]);
 const originalUrl=useMemo(()=>editing?URL.createObjectURL(editing.original):'',[editing?.id,editing?.original]);
 useEffect(()=>()=>{if(originalUrl)URL.revokeObjectURL(originalUrl);},[originalUrl]);
 const [previewScan,setPreviewScan]=useState<{key:string;url:string}|null>(null);
 const [scanLiveResultUrl,setScanLiveResultUrl]=useState('');
 const scanViewKey=`${editing?.id||''}:${scanOpsDraft.join(',')}`;
 useEffect(()=>{
  if(!editing||!scanOpsDraft.length){setPreviewScan(null);return;}
  let canceled=false,uri='';
  setPreviewScan(null);
  void scannerOrientedPreview(editing.original,scanOpsDraft).then(blob=>{
   if(canceled)return;
   uri=URL.createObjectURL(blob);setPreviewScan({key:scanViewKey,url:uri});
  }).catch(error=>{if(!canceled)setProblem('Không thể xoay/lật ảnh xem trước: '+String(error));});
  return()=>{canceled=true;if(uri)URL.revokeObjectURL(uri);};
 },[editing?.id,editing?.original,scanViewKey]);
 const orientedSourceUrl=scanOpsDraft.length?(previewScan?.key===scanViewKey?previewScan.url:''):originalUrl;
 const processedUrl=editing?displayUrls[editing.id]:undefined;
 // Debounced 760px true-render preview: same perspective, filter and sharpening
 // math as the exported JPEG; abort stale drags to prevent memory spikes.
 useEffect(()=>{
  if(!editing||!showResult){setScanLiveResultUrl('');return;}
  const unchanged=!!editing.processed&&
   cornerDraft.every((p,i)=>Math.hypot(p.x-editing.corners[i].x,p.y-editing.corners[i].y)<1e-6)&&
   filterDraft===editing.filter&&scanSharpnessLevelDraft===scanSharpnessPercent(editing)&&scanQualityDraft===safeScanQuality(editing.renderQuality)&&
   JSON.stringify(scanOpsDraft)===JSON.stringify(safeScanOps(editing.transformOps))&&
   JSON.stringify(scanColorDraft)===JSON.stringify(safeScanColor(editing.colorAdjust))&&
   JSON.stringify(scanWarpDraft)===JSON.stringify(editing.warpGrid||null);
  if(unchanged){setScanLiveResultUrl('');return;}
  let canceled=false,url='';const controller=new AbortController();setScanLiveResultUrl('');
  const timer=window.setTimeout(()=>{
   void flattenDocument(editing.original,cornerDraft,filterDraft,controller.signal,
    {operations:scanOpsDraft,adjustments:scanColorDraft,sharpness:scanSharpnessDraft,
     sharpnessLevel:scanSharpnessLevelDraft,warpGrid:scanWarpDraft,previewMaxEdge:760,renderQuality:scanQualityDraft})
    .then(blob=>{if(canceled)return;url=URL.createObjectURL(blob);setScanLiveResultUrl(url);})
    .catch(e=>{if(!canceled&&e instanceof Error&&!e.message.includes('Đã hủy'))
      console.warn('Xem trước scan chưa sẵn sàng:',e);});
  },140);
  return()=>{canceled=true;controller.abort();window.clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
 },[editing?.id,editing?.original,editing?.processed,showResult,cornerDraft,scanWarpDraft,filterDraft,
   scanSharpnessDraft,scanSharpnessLevelDraft,scanQualityDraft,scanOpsDraft,scanColorDraft]);
 const visible=useMemo(()=>pages.filter(p=>currentFolder==='*'||p.folderId===currentFolder).sort((a,b)=>a.order-b.order||a.createdAt-b.createdAt),[pages,currentFolder]);
 const chosen=visible.filter(p=>selection.includes(p.id));
 const batchTargets=scanBatchTargets(visible,selection,editingId,batchScope);
 const firstPrintPage=chosen.find(p=>p.id===printPreviewPageId)||chosen[0];
 const printPreviewKey=firstPrintPage?JSON.stringify([firstPrintPage.id,pdfPrintMode,printProfile]):'';
 // Any selected page can be compared with the saved scan. Debounce sliders,
 // abort stale jobs, and use the very same immutable profile for PDF rendering.
 useEffect(()=>{
  setPrintPreview({url:'',error:'',key:''});
  if(working||!firstPrintPage||!isScanPrintMode(pdfPrintMode))return;
  let canceled=false,url='';const controller=new AbortController();
  const timer=window.setTimeout(()=>{
   void renderScanPrintCopy(firstPrintPage,pdfPrintMode,controller.signal,760,printProfile)
    .then(blob=>{if(canceled)return;url=URL.createObjectURL(blob);setPrintPreview({url,error:'',key:printPreviewKey});})
    .catch(e=>{if(!canceled)setPrintPreview({url:'',error:e instanceof Error?e.message:String(e),key:printPreviewKey});});
  },180);
  return()=>{canceled=true;controller.abort();window.clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
 },[firstPrintPage,pdfPrintMode,working,printProfile,printPreviewKey]);
 const pdfOptions:PdfExportOptions={paper,landscape,marginMm:margin,customWidthMm:customW,customHeightMm:customH,
  twoPerPage,idCardPrintSize,idCardLayout:idCardPrintSize?idCardLayout:undefined};
 const [printWidth,printHeight]=paperSize(pdfOptions);
 let idPrintPages:IdCardPagePlan[]=[],idPrintError='';
 if(idCardPrintSize&&chosen.length){try{
  idPrintPages=planIdCardPages(printWidth,printHeight,margin*72/25.4,chosen.length,idCardLayout);
 }catch(e){idPrintError=e instanceof Error?e.message:String(e);}}

 const scopeName=currentFolder==='*'?'Toàn bộ':currentFolder===''?'Chưa phân loại':folders.find(f=>f.id===currentFolder)?.name||'Thư mục';
 const task=async(label:string,run:()=>Promise<void>)=>{if(workingRef.current)return;workingRef.current=true;(window as any).__hnlStudioScanTask=true;setWorking(true);setProblem('');setNotice(label);try{await run();}catch(e){setProblem(e instanceof Error?e.message:String(e));setNotice('');}finally{workingRef.current=false;(window as any).__hnlStudioScanTask=false;setWorking(false);}};
 const importFiles=async(files:FileList|null)=>{if(!files?.length)return;const list=Array.from(files).slice(0,30);
  await task('Đang lưu ảnh gốc…',async()=>{
   const created:ScanPage[]=[];
   for(const file of list){if(!file.type.startsWith('image/'))continue;
    if(file.size>35*1024*1024)throw Error('Ảnh '+file.name+' vượt giới hạn 35 MB');
    const p:ScanPage={id:newScanId(),folderId:currentFolder==='*'?'':currentFolder,name:fileStem(file.name),original:file,
     corners:emptyCorners(),filter:'enhance',sharpness:'auto',sharpnessLevel:45,renderQuality:'high',
     autoProcessPending:true,autoTextRotate:scanTextAutoRef.current,documentType:scanDocumentType,detectionConfidence:'manual',
     createdAt:Date.now(),order:Date.now()+created.length};
    // Every unmodified source is committed before any lossy processing.
    await putScan(p);created.push(p);
   }
   if(!created.length)throw Error('Không có ảnh JPEG/PNG/WebP hợp lệ để quét');
   setPages(prev=>[...prev,...created]);setSelection(created.map(p=>p.id));setEditingId(created[0].id);
   setCornerDraft(created[0].corners.map(p=>({...p})) as ScanCorners);
   setScanWarpDraft(null);setFilterDraft(created[0].filter);setScanSharpnessDraft('auto');setScanSharpnessLevelDraft(45);setScanQualityDraft('high');
   setScanOpsDraft([]);setScanColorDraft({...DEFAULT_SCAN_COLOR});setShowResult(false);
   setNotice(`Đã an toàn lưu ${created.length} ảnh gốc. Đang tự nhận diện, làm phẳng và tăng nét…`);
   // Auto-detect separate pages too; never block the source import / UI.
   created.forEach(p=>queueScanEdgeEstimate(p,'one',-1));
  });
 };
 /** The shutter is released after committing the original, not after expensive
  * JPEG decoding and edge detection. Queue fallback analysis separately so
  * continuous scanning remains responsive and page edits are never replaced. */
 const queueScanEdgeEstimate=(page:ScanPage,splitMode:'one'|'multiple'='one',sessionSerial=scanCaptureSessionSerial.current)=>{
  scanAutoDetectQueue.current=scanAutoDetectQueue.current.catch(()=>{}).then(async()=>{
   await new Promise<void>(resolve=>window.setTimeout(resolve,120));
   // Heavy 2MP perspective / sharpening must never interfere with continuous shutter.
   const allowHeavy=async()=>{
    while(scanMounted.current&&scanCameraOpenRef.current){await new Promise<void>(resolve=>window.setTimeout(resolve,300));}
   };
   const complete=async(candidate:ScanPage)=>{
    if(!scanMounted.current||scanDirtyDrafts.current.has(candidate.id)||!candidate.autoProcessPending)return;
    await allowHeavy();
    if(!scanMounted.current||scanDirtyDrafts.current.has(candidate.id))return;
    // Saved JPEG is authoritative even when a live camera quadrilateral looked
    // confident. Never auto-crop from stale video geometry or a weak detector.
    const detection=await suggestDocumentEdges(candidate.original,candidate.documentType);
    const finalCorners=detection.corners,confidence=detection.confidence;
    if(confidence!=='estimated'){
     const safe=await saveAutomaticScanIfUnedited(candidate.id,candidate.corners,null,candidate.corners,
      ()=>scanMounted.current&&!scanDirtyDrafts.current.has(candidate.id));
     if(safe){setPages(prev=>prev.map(p=>p.id===safe.id?safe:p));
      setNotice('Một số ảnh chưa nhận diện đủ mép. Ảnh gốc đã giữ nguyên, hãy chỉnh góc khi cần.');}
     return;
    }
    let uprightCorners=finalCorners,rotations:ScanImageOp[]=[];
    if(candidate.autoTextRotate===true&&scanTextAutoRef.current&&splitMode==='one'&&!scanDirtyDrafts.current.has(candidate.id)){
     const controller=new AbortController();scanOrientationAbort.current=controller;
     try{
      const preview=await flattenDocument(candidate.original,finalCorners,'color',controller.signal,
       {sharpness:'off',previewMaxEdge:1100});
      if(scanMounted.current&&!scanDirtyDrafts.current.has(candidate.id)){
       setNotice('Đang nhận diện chiều chữ trên tài liệu…');
       const direction=await detectScannerTextOrientation(preview,controller.signal);
       if(direction.reliable){rotations=textRotationOps(direction.turn);uprightCorners=rotations.reduce((q,op)=>scanQuadAfterOp(q,op),finalCorners);}
      }
     }catch{/* OCR failure never prevents the existing scan pipeline. */}
     finally{if(scanOrientationAbort.current===controller)scanOrientationAbort.current=null;}
    }
    await allowHeavy();
    if(!scanMounted.current||scanDirtyDrafts.current.has(candidate.id))return;
    const output=await flattenDocument(candidate.original,uprightCorners,candidate.filter,undefined,
     {operations:rotations,sharpness:candidate.sharpness||'auto',sharpnessLevel:scanSharpnessPercent(candidate),renderQuality:candidate.renderQuality});
    const safe=await saveAutomaticScanIfUnedited(candidate.id,candidate.corners,output,uprightCorners,
     ()=>scanMounted.current&&!scanDirtyDrafts.current.has(candidate.id),rotations);
    if(!safe)return;
    setPages(prev=>prev.map(p=>p.id===safe.id&&!p.processed&&
     p.corners.every((c,i)=>Math.hypot(c.x-candidate.corners[i].x,c.y-candidate.corners[i].y)<1e-6)?safe:p));
    if(scannerEditingIdRef.current===safe.id&&!scanDirtyDrafts.current.has(safe.id)){
     setCornerDraft(old=>old.every((c,i)=>Math.hypot(c.x-candidate.corners[i].x,c.y-candidate.corners[i].y)<1e-6)
      ?safe.corners.map(c=>({...c})) as ScanCorners:old);
     setScanOpsDraft(safeScanOps(safe.transformOps));
     setShowResult(true);
    }
    setNotice(rotations.length?'Đã tự xoay theo chữ, làm phẳng và tăng nét. Ảnh gốc vẫn giữ nguyên.':
     'Đã tự làm phẳng và tăng nét bản scan. Ảnh gốc vẫn giữ nguyên; có thể chỉnh lại khi cần.');
   };
   // MULTIPLE is an explicit REQUEST TO REVIEW, never permission to create
   // persistent child scans from uncertain segmentation in the background.
   // Original JPEG is still detected and safely processed as one page.
   if(splitMode==='multiple'&&!scanDirtyDrafts.current.has(page.id))
    setScanCameraNotice('Ảnh gốc đã lưu. Mở trang và duyệt vùng đề xuất tại “Tách nhiều giấy tờ”.');
   const detected=await reconcileSavedScanCorners(page.original,
    page.detectionConfidence==='estimated'?page.corners:null,page.documentType);
   if(detected&&!scanDirtyDrafts.current.has(page.id)){
    const applied=await estimateScanCornersIfUnedited(page.id,page.corners,detected.corners,
     ()=>!scanDirtyDrafts.current.has(page.id));
    if(applied){
     const updated={...page,corners:detected.corners,detectionConfidence:'estimated' as const};
     setPages(prev=>prev.map(p=>p.id===page.id&&!p.processed?p.corners.every((c,i)=>
      Math.hypot(c.x-page.corners[i].x,c.y-page.corners[i].y)<1e-6)?updated:p:p));
     if(scannerEditingIdRef.current===page.id&&!scanDirtyDrafts.current.has(page.id))
      setCornerDraft(old=>old.every((c,i)=>Math.hypot(c.x-page.corners[i].x,c.y-page.corners[i].y)<1e-6)
       ?detected.corners.map(c=>({...c})) as ScanCorners:old);
     await complete(updated);return;
    }
   }
   await complete(page);
  }).catch(async error=>{
   console.warn('Tự scan không thành công; ảnh gốc vẫn lưu:',error);
   // A failed decode or exhausted memory must not leave this page marked
   // 'pending' forever. Clear only the original, still-unmodified record.
   try{
    const safe=await saveAutomaticScanIfUnedited(page.id,page.corners,null,page.corners,
     ()=>!scanDirtyDrafts.current.has(page.id));
    if(safe)setPages(prev=>prev.map(p=>p.id===safe.id?safe:p));
   }catch(recoveryError){console.warn('Không thể kết thúc lượt scan thất bại:',recoveryError);}
   setNotice('Không thể tự nhận diện: ảnh gốc vẫn an toàn. Có thể thử lại hoặc chỉnh góc bằng tay.');
  });
 };
 /** Capture one immutable source JPEG, persist it, and only then detect edges.
  * A failed edge detector must never lose the newly photographed page. */
 /** Save queued camera snapshots in order. A frame remains in memory on
  * storage failure so the user can retry; never display "saved" prematurely. */
 const flushCapturedScanQueue=async()=>{
  if(scanSavingRef.current)return;
  scanSavingRef.current=true;
  setScanQueueError('');
  try{
   while(scanPendingFrames.current.length){
    const frame=scanPendingFrames.current[0];
    try{
     const blob=await new Promise<Blob>((resolve,reject)=>frame.canvas.toBlob(
      b=>b&&b.size?resolve(b):reject(Error('Không thể tạo JPEG từ camera')),'image/jpeg',.97));
     const page:ScanPage={id:frame.id,folderId:frame.folder,name:frame.name,
      original:blob,corners:frame.live||emptyCorners(),filter:'enhance',sharpness:'auto',sharpnessLevel:45,renderQuality:'high',autoProcessPending:true,autoTextRotate:scanTextAutoRef.current&&frame.split==='one',
      documentType:frame.kind,detectionConfidence:frame.live?'estimated':'manual',
      createdAt:frame.time,order:frame.time};
     await putScan(page);
     scanPendingFrames.current.shift();
     setScanPendingCount(scanPendingFrames.current.length);
     scanSessionSavedPages.current.push(page);
     scanSessionIdsRef.current.push(page.id);
     setScanSessionIds([...scanSessionIdsRef.current]);
     setPages(prev=>[...prev,page]);
     setScanCameraNotice(`Đã lưu ${scanSessionIdsRef.current.length} trang gốc · ${scanPendingFrames.current.length} đang lưu`);
     queueScanEdgeEstimate(page,frame.split,frame.sessionSerial); // Never wait for detection in shutter.
     if(frame.mode==='single'){
      toggleScannerAuto(false);scanCameraOpenRef.current=false;setScanCameraOpen(false);setSelection([page.id]);setEditingId(page.id);
      scannerEditingIdRef.current=page.id;
      setCornerDraft(page.corners.map(p=>({...p})) as ScanCorners);setScanWarpDraft(null);
      setFilterDraft(page.filter);setScanSharpnessDraft(page.sharpness||'off');setScanSharpnessLevelDraft(scanSharpnessPercent(page));setScanQualityDraft(safeScanQuality(page.renderQuality));
      setScanOpsDraft([]);setScanColorDraft({...DEFAULT_SCAN_COLOR});setShowResult(false);
      setNotice('Ảnh gốc đã lưu. Kiểm tra bốn góc rồi làm phẳng khi cần.');
     }
    }catch(error){
     const message='Chưa lưu được ảnh đang chờ. Ảnh vẫn giữ trong hàng đợi; bấm Thử lưu lại: '+String(error);
     toggleScannerAuto(false);setScanQueueError(message);setScanCameraError(message);
     break; // Retain the original uncompressed canvas for a retry.
    }
   }
  }finally{
   scanSavingRef.current=false;
   if(!scanPendingFrames.current.length&&scanFinishRequestedRef.current){
    scanFinishRequestedRef.current=false;
    finishScanCamera();
   }
  }
 };
 const captureScanFrame=async(request?:ScannerAutoRequest)=>{
  if(scanCaptureLock.current||!scanCameraReady||scanQueueError||!scanCameraOpenRef.current||scanFinishRequestedRef.current)return;
  if(request&&(!scanAutoEnabledRef.current||scanSplitMode!=='one'||scanPinchRef.current||scanCameraAdjustments.current>0||
   performance.now()<scanAutoHoldUntil.current||performance.now()-request.sampledAt>=1000||
   document.visibilityState!=='visible'||scanSavingRef.current||scanPendingFrames.current.length||scanAutoStateRef.current.latched))return;
  if(scanPendingFrames.current.length>=3){setScanCameraNotice('Bộ nhớ chụp đang đầy (3 ảnh); chờ lưu xong để chụp tiếp.');return;}
  if(scanCaptureCounter.current>=30){if(request)toggleScannerAuto(false);setScanCameraError('Tối đa 30 lượt chụp. Bấm Xong để xử lý, rồi quét tiếp.');return;}
  if(scanMode==='single'&&scanPendingFrames.current.length)return;
  const video=scanVideoRef.current;
  if(!video||video.readyState<2||!video.videoWidth||!video.videoHeight){
   setScanCameraError('Khung camera chưa có hình. Hãy thử chụp lại.');return;
  }
  if(request&&(video.paused||request.geometry!==scanFrameGeometry(video)))return;
  scanCaptureLock.current=true;setScanCameraBusy(true);setScanCameraError('');
  try{
   const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không thể lấy khung ảnh camera');
   const zoom=scanZoomNativeRef.current?1:scanZoomRef.current;
   const srcW=video.videoWidth/zoom,srcH=video.videoHeight/zoom;
   if(!scanExposureNativeRef.current)ctx.filter=`brightness(${Math.max(.35,1+scanExposureRef.current*.2)})`;
   ctx.drawImage(video,(video.videoWidth-srcW)/2,(video.videoHeight-srcH)/2,srcW,srcH,0,0,canvas.width,canvas.height);
   ctx.filter='none';
   const snapshot=scanLiveSnapshotRef.current;
   const live=snapshot&&performance.now()-snapshot.at<1600&&
    snapshot.width===video.videoWidth&&snapshot.height===video.videoHeight&&
    Math.abs(snapshot.zoom-scanZoomRef.current)<.01&&snapshot.facing===cameraFacing&&snapshot.geometry===scanFrameGeometry(video)&&validCorners(snapshot.corners)
    ?snapshot.corners.map(p=>({...p})) as ScanCorners:null;
   let actualAutoEvidence:ScannerAutoEvidence|null=null;
   if(request||scanAutoEnabledRef.current){
    // Verify the precise frozen shutter pixels with the same sampling scale as
    // the live analysis, before the original enters the persist-first queue.
    try{
     const small=document.createElement('canvas'),factor=Math.min(1,320/Math.max(canvas.width,canvas.height));
     small.width=Math.max(80,Math.round(canvas.width*factor));small.height=Math.max(80,Math.round(canvas.height*factor));
     const qc=small.getContext('2d',{willReadFrequently:true});if(!qc)throw Error('Không kiểm tra được ảnh chụp');
     qc.drawImage(canvas,0,0,small.width,small.height);
     actualAutoEvidence=measureScannerAutoFrame(qc.getImageData(0,0,small.width,small.height),live);
    }catch{actualAutoEvidence=null;}
    if(request&&(!live||!actualAutoEvidence||!scannerAutoFinalFrameMatches(request.evidence,actualAutoEvidence))){
     scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current);setScanAutoStatus('moving');return;
    }
   }
   const date=Date.now(),sequence=++scanCaptureCounter.current;
   scanPendingFrames.current.push({canvas,id:newScanId(),time:date,
    name:`Scan_${new Date(date).toISOString().replace(/[:.]/g,'-')}_${sequence}`,
    folder:currentFolder==='*'?'':currentFolder,kind:scanDocumentType,
    live,mode:scanMode,split:scanSplitMode,sessionSerial:scanCaptureSessionSerial.current});
   scanAutoStateRef.current=markScannerAutoCaptured(scanAutoStateRef.current,actualAutoEvidence);
   if(scanAutoEnabledRef.current)setScanAutoStatus('next');
   setScanPendingCount(scanPendingFrames.current.length);
   setScanCameraNotice(`${scanPendingFrames.current.length} ảnh đang lưu · vẫn có thể chụp tiếp`);
  }catch(error){if(request)toggleScannerAuto(false);setScanCameraError('Không tạo được ảnh quét; chưa thay đổi thư viện: '+String(error));}
  finally{scanCaptureLock.current=false;setScanCameraBusy(false);}
  if(scanPendingFrames.current.length&&!scanSavingRef.current)void flushCapturedScanQueue();
 };
 scanAutoCaptureNow.current=request=>{void captureScanFrame(request);};
 const startScanCamera=()=>{
  if(working||scanPendingFrames.current.length)return;
  scanOrientationAbort.current?.abort();
  scanAutoStateRef.current=freshScannerAutoState();toggleScannerAuto(false);
  scanCaptureSessionSerial.current++;scanCaptureCounter.current=0;scanSessionSavedPages.current=[];scanFinishRequestedRef.current=false;
  scanSessionIdsRef.current=[];setScanSessionIds([]);setScanPendingCount(0);setScanQueueError('');
  scanLiveSnapshotRef.current=null;setScanLiveCorners(null);setScanLiveStatus('searching');
  setScanCameraNotice('');setScanCameraError('');setScanCameraReady(false);
  setScanMode('continuous');setCameraFacing('environment');setScanCameraOpen(true);
 };
 const finishScanCamera=()=>{
  toggleScannerAuto(false);scanFinishRequestedRef.current=true;
  if(scanCaptureLock.current||scanPendingFrames.current.length||scanSavingRef.current){
   setScanCameraNotice(`Đang hoàn tất lưu ${scanPendingFrames.current.length} ảnh trước khi đóng…`);
   return;
  }
  const ids=[...scanSessionIdsRef.current];
  scanCameraOpenRef.current=false;setScanCameraOpen(false);
  if(ids.length){
   setSelection(ids);
   const first=scanSessionSavedPages.current.find(p=>p.id===ids[0])||pages.find(p=>p.id===ids[0]);
   if(first){setEditingId(first.id);setCornerDraft(first.corners.map(p=>({...p})) as ScanCorners);setScanWarpDraft(null);
    setFilterDraft(first.filter);setScanSharpnessDraft(first.sharpness||'off');setScanSharpnessLevelDraft(scanSharpnessPercent(first));setScanQualityDraft(safeScanQuality(first.renderQuality));
    setScanOpsDraft(safeScanOps(first.transformOps));setScanColorDraft(safeScanColor(first.colorAdjust));setShowResult(false);}
   setNotice(`Đã lưu ${ids.length} trang gốc. Kiểm tra bốn góc và xuất PDF khi cần.`);
  }
 };
 // After a capture session, show the chosen page rather than leaving the user
 // at the long folder/list section above the editable four-corner preview.
 useEffect(()=>{
  if(scanCameraOpen||!editingId||!scanSessionIds.length)return;
  const id=window.requestAnimationFrame(()=>document.querySelector('[data-hnl-scan-corners]')?.scrollIntoView({behavior:'smooth',block:'start'}));
  return()=>window.cancelAnimationFrame(id);
 },[scanCameraOpen,editingId,scanSessionIds.length]);
 const addFolder=async()=>{const name=folderName.trim();if(!name)return;await task('Đang tạo thư mục…',async()=>{
   if(folders.some(f=>f.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Tên thư mục đã tồn tại');
   const folder:ScanFolder={id:newScanId(),name:name.slice(0,70),createdAt:Date.now()};await putScanFolder(folder);
   setFolders(prev=>[...prev,folder]);setCurrentFolder(folder.id);setFolderName('');setNotice('Đã tạo thư mục '+folder.name);
 });};
 const renameFolder=async()=>{const f=folders.find(f=>f.id===currentFolder);if(!f)return;const name=window.prompt('Tên thư mục mới',f.name)?.trim();if(!name||name===f.name)return;
  await task('Đang đổi tên thư mục…',async()=>{const next={...f,name:name.slice(0,70)};await putScanFolder(next);setFolders(prev=>prev.map(p=>p.id===f.id?next:p));setNotice('Đã đổi tên thư mục');});
 };
 const deleteFolder=async()=>{const f=folders.find(f=>f.id===currentFolder);if(!f)return;if(!window.confirm(`Xóa thư mục “${f.name}”? Ảnh quét sẽ chuyển về Chưa phân loại, không bị xóa.`))return;
  await task('Đang chuyển tài liệu về Chưa phân loại…',async()=>{
   const affected=pages.filter(p=>p.folderId===f.id),modified=affected.map(p=>({...p,folderId:''}));
   await updateScanBatch(modified,f.id);
   setPages(prev=>prev.map(p=>p.folderId===f.id?{...p,folderId:''}:p));
   setFolders(prev=>prev.filter(p=>p.id!==f.id));setCurrentFolder('');setNotice('Đã xóa thư mục, giữ nguyên tất cả ảnh');
  });
 };
 const editPage=(page:ScanPage)=>{if(working)return;
  // Older, uncertain pages must not remain permanently stuck at the default
  // full-image rectangle after the offline detector has been improved.
  if(needsScanDetectorUpgrade(page)&&!scanDirtyDrafts.current.has(page.id)){
   void queueFailedScanDetectorUpgrade(page.id).then(queued=>{
    if(!queued||scanDirtyDrafts.current.has(page.id))return;
    setPages(old=>old.map(p=>p.id===queued.id?queued:p));
    queueScanEdgeEstimate(queued,'one',-1);
    setNotice('Đang tự nhận diện lại mép giấy bằng thuật toán mới…');
   }).catch(error=>console.warn('Giữ ảnh gốc khi nhận diện lại thất bại:',error));
  }
  setScanDocumentType(page.documentType||'auto');setEditingId(page.id);setCornerDraft(page.corners.map(p=>({...p})) as ScanCorners);setScanWarpDraft(page.warpGrid&&validScanWarp(page.corners,page.warpGrid)?{axis:page.warpGrid.axis,points:page.warpGrid.points.map(p=>({...p}))}:null);setFilterDraft(page.filter);setScanSharpnessDraft(page.sharpness||'off');setScanSharpnessLevelDraft(scanSharpnessPercent(page));setScanQualityDraft(safeScanQuality(page.renderQuality));setScanOpsDraft(safeScanOps(page.transformOps));setScanColorDraft(safeScanColor(page.colorAdjust));setShowResult(false);setProblem('');};
 const transformScan=(op:ScanImageOp)=>{
  if(working||dragPointerId.current!==null)return;
  if(editingId)scanDirtyDrafts.current.add(editingId);
  if(scanWarpDraft){
   const next=transformScanWarpGrid(scanWarpDraft,op);
   setScanWarpDraft(next);setCornerDraft(scanWarpOuterCorners(next));
  }else setCornerDraft(old=>scanQuadAfterOp(old,op));
  setScanOpsDraft(old=>normalizeScanOps([...old,op]));setShowResult(false);
 };
 const autoRotateTextDraft=async()=>{
  if(!editing||working||dragPointerId.current!==null||!validCorners(cornerDraft)||scanWarpDraft&&!validScanWarp(cornerDraft,scanWarpDraft))return;
  const id=editing.id,snapshot=scanOrientationDraftRef.current;
  await task('Đang nhận diện chiều chữ…',async()=>{
   const controller=new AbortController();abortProcessing.current=controller;
   try{
    const cropped=await flattenDocument(editing.original,snapshot.corners,'color',controller.signal,
     {operations:snapshot.ops,warpGrid:snapshot.warp,sharpness:'off',previewMaxEdge:1100});
    const result=await detectScannerTextOrientation(cropped,controller.signal);
    const latest=scanOrientationDraftRef.current;
    if(controller.signal.aborted||scannerEditingIdRef.current!==id||latest.corners!==snapshot.corners||latest.ops!==snapshot.ops||latest.warp!==snapshot.warp)return;
    if(!result.reliable){setNotice(result.reason==='busy'?'Đang nhận diện trang khác, hãy thử lại.':
     'Chưa xác định chắc chiều chữ. Giữ nguyên ảnh; có thể xoay thủ công.');return;}
    if(result.turn===0){setNotice('Chiều chữ đã đúng.');return;}
    const ops=textRotationOps(result.turn);
    scanDirtyDrafts.current.add(id);
    if(snapshot.warp){
     const next=ops.reduce((grid,op)=>transformScanWarpGrid(grid,op),snapshot.warp);
     setScanWarpDraft(next);setCornerDraft(scanWarpOuterCorners(next));
    }else setCornerDraft(ops.reduce((quad,op)=>scanQuadAfterOp(quad,op),snapshot.corners));
    setScanOpsDraft(normalizeScanOps([...snapshot.ops,...ops]));setShowResult(false);
    setNotice('Đã xoay theo chữ '+result.turn+'°. Bấm “Làm phẳng & lưu bản scan” để lưu bản chỉnh.');
   }finally{if(abortProcessing.current===controller)abortProcessing.current=null;}
  });
 };
 const autoWarpDraft=async()=>{
  if(!editing||working||dragPointerId.current!==null||!validCorners(cornerDraft))return;
  const id=editing.id,snapshot=scanOrientationDraftRef.current;
  await task('Đang dò độ cong dòng chữ…',async()=>{
   const controller=new AbortController();abortProcessing.current=controller;
   try{
    const next=await suggestScanWarpDraft(editing.original,snapshot.corners,snapshot.ops,controller.signal);
    const latest=scanOrientationDraftRef.current;
    if(controller.signal.aborted||scannerEditingIdRef.current!==id||latest.corners!==snapshot.corners||latest.ops!==snapshot.ops||latest.warp!==snapshot.warp)return;
    if(!next){setNotice('Chưa đủ đường chữ hoặc đường kẻ để tự nắn; giữ nguyên và chỉnh điểm bằng tay.');return;}
    scanDirtyDrafts.current.add(id);setScanWarpDraft(next);setShowResult(true);
    setNotice('Đã đề xuất nắn đường cong. Kiểm tra bản xem trước trước khi lưu.');
   }finally{if(abortProcessing.current===controller)abortProcessing.current=null;}
  });
 };
 const updateScanColor=(key:keyof ScanColorAdjust,value:number)=>{
  if(editingId)scanDirtyDrafts.current.add(editingId);
  setScanColorDraft(prev=>({...prev,[key]:value}));setShowResult(true);
 };
 const endCornerDrag=(pointerId:number)=>{
  if(dragPointerId.current!==pointerId)return;
  dragPoint.current=null;dragPointerId.current=null;setDragFocus(null);setLensViewport(null);
 };
 const handleDragCorner=(e:React.PointerEvent<SVGCircleElement>,i:number)=>{
  if(dragPointerId.current!==null)return;
  if(editingId)scanDirtyDrafts.current.add(editingId); // A second finger must not move another corner.
  if(!stageRef.current)return;
  e.preventDefault();e.stopPropagation();
  const picked=scannerPointAtPointer(e,stageRef.current.getBoundingClientRect());
  const vertex=scanWarpDraft?.points[i]||cornerDraft[i];
  dragOffset.current={x:vertex.x-picked.x,y:vertex.y-picked.y};
  dragPoint.current=i;dragPointerId.current=e.pointerId;
  setDragFocus(vertex);
  setLensViewport(scannerLoupeViewportPosition(e,window.innerWidth,window.innerHeight));
  e.currentTarget.setPointerCapture(e.pointerId);
 };
 const handlePointerMove=(e:React.PointerEvent<SVGSVGElement>)=>{
  if(dragPoint.current===null||dragPointerId.current!==e.pointerId||!stageRef.current)return;
  e.preventDefault();
  const point=scannerCornerWithOffset(e,stageRef.current.getBoundingClientRect(),dragOffset.current);
  const idx=dragPoint.current;
  if(scanWarpDraft){const next={...scanWarpDraft,points:scanWarpDraft.points.map((p,i)=>i===idx?point:p)};
   setScanWarpDraft(next);setCornerDraft(scanWarpOuterCorners(next));}
  else setCornerDraft(old=>old.map((p,i)=>i===idx?point:p) as ScanCorners);
  setDragFocus(point);
  setLensViewport(scannerLoupeViewportPosition(e,window.innerWidth,window.innerHeight));
  setShowResult(false);
 };
 // Draw the same <img> users are tracing; this preserves browser EXIF rotation,
 // aspect ratio and 4.5x optical zoom. The crosshair is exactly at the corner.
 useEffect(()=>{
  const canvas=lensCanvasRef.current,img=sourceImageRef.current;
  if(!dragFocus||!canvas||!img||!img.complete||!img.naturalWidth)return;
  const preview=img.getBoundingClientRect();
  if(!preview.width||!preview.height)return;
  const dpr=Math.min(3,Math.max(1,window.devicePixelRatio||1));
  const size=SCANNER_LOUPE_IMAGE_SIZE,px=Math.round(size*dpr);
  if(canvas.width!==px||canvas.height!==px){canvas.width=px;canvas.height=px;}
  const context=canvas.getContext('2d');if(!context)return;
  context.setTransform(dpr,0,0,dpr,0,0);
  context.fillStyle='#071121';context.fillRect(0,0,size,size);
  context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';
  context.filter=`brightness(${scanColorDraft.brightness}%) contrast(${scanColorDraft.contrast}%) saturate(${scanColorDraft.saturation}%)`;
  const at=scannerLoupeImageRect(dragFocus,preview.width,preview.height);
  context.drawImage(img,at.left,at.top,at.width,at.height);
 },[dragFocus,orientedSourceUrl,editingId,scanColorDraft]);
 useEffect(()=>{dragPoint.current=null;dragPointerId.current=null;setDragFocus(null);setLensViewport(null);},[editingId,showResult]);
 const applyEdit=async()=>{if(!editing)return;if(!validCorners(cornerDraft)||(scanWarpDraft&&!validScanWarp(cornerDraft,scanWarpDraft))){setProblem('Các điểm giấy đang giao nhau hoặc quá sát nhau. Hãy kéo lại.');return;}
  await task('Đang làm phẳng và lọc ảnh…',async()=>{const controller=new AbortController();abortProcessing.current=controller;
   try{const blob=await flattenDocument(editing.original,cornerDraft,filterDraft,controller.signal,{operations:scanOpsDraft,adjustments:scanColorDraft,sharpness:scanSharpnessDraft,sharpnessLevel:scanSharpnessLevelDraft,warpGrid:scanWarpDraft,renderQuality:scanQualityDraft});
    if(controller.signal.aborted)throw Error('Đã hủy xử lý ảnh');
    const next:ScanPage={...editing,processed:blob,corners:cornerDraft,filter:filterDraft,sharpness:scanSharpnessDraft,sharpnessLevel:scanSharpnessLevelDraft,renderQuality:scanQualityDraft,autoProcessPending:false,warpGrid:scanWarpDraft||undefined,transformOps:[...scanOpsDraft],colorAdjust:{...scanColorDraft},detectionConfidence:'estimated'};await putScan(next);
    setPages(prev=>prev.map(p=>p.id===next.id?next:p));setShowResult(true);setNotice('Đã làm phẳng ảnh và lưu bản scan; ảnh gốc giữ nguyên.');
   }finally{abortProcessing.current=null;}
  });
 };
 const getProcessed=async(p:ScanPage):Promise<Blob>=>{
  if(p.autoProcessPending){
   // Never export a stale pre-detection full-frame crop or overwrite the
   // asynchronous result. Wait for the camera/import processing queue.
   await scanAutoDetectQueue.current.catch(()=>{});
  }
  const latest=await getScan(p.id);
  if(!latest)throw Error('Trang tài liệu đã bị xóa trước khi xuất');
  if(latest.processed)return latest.processed;
  if(latest.detectionConfidence!=='estimated')
   throw Error('Tài liệu chưa nhận diện đủ mép. Hãy chỉnh lại bốn góc và lưu bản scan trước khi xuất.');
  const processed=await flattenDocument(latest.original,latest.corners,latest.filter,abortProcessing.current?.signal,
   {operations:latest.transformOps,adjustments:latest.colorAdjust,sharpness:latest.sharpness||'off',
    sharpnessLevel:scanSharpnessPercent(latest),warpGrid:latest.warpGrid,renderQuality:latest.renderQuality});
  // Atomic compare-and-save: filter, sharpening, color, operations, warp and
  // source identity are checked alongside corners before persisting JPEG bytes.
  const next=await saveProcessedScanIfCurrent(p.id,latest,processed);
  if(!next){
   const current=await getScan(p.id);
   if(current?.processed)return current.processed;
   throw Error('Trang scan đã thay đổi trong khi xuất. Hãy thử lại để tránh ghi đè dữ liệu.');
  }
  setPages(old=>old.map(item=>item.id===p.id&&!item.processed&&
   unchangedScanProcessingInputs(item,latest)?next:item));
  return next.processed!;
 };
 const editingHasUnsavedCorners=!!editing&&(cornerDraft.some((p,i)=>Math.abs(p.x-editing.corners[i].x)>1e-6||Math.abs(p.y-editing.corners[i].y)>1e-6)||filterDraft!==editing.filter||scanSharpnessDraft!==(editing.sharpness||'off')||scanSharpnessLevelDraft!==scanSharpnessPercent(editing)||scanQualityDraft!==safeScanQuality(editing.renderQuality)||JSON.stringify(scanOpsDraft)!==JSON.stringify(safeScanOps(editing.transformOps))||JSON.stringify(scanColorDraft)!==JSON.stringify(safeScanColor(editing.colorAdjust))||JSON.stringify(scanWarpDraft)!==JSON.stringify(editing.warpGrid||null));
 const applyScanBatch=async(kind:'rotate'|'quality')=>{
  if(working||!batchTargets.length)return;
  if(editingHasUnsavedCorners&&batchTargets.some(p=>p.id===editingId)){
   setBatchStatus('Có ảnh đang chỉnh chưa lưu. Hãy lưu trước khi xử lý hàng loạt.');return;
  }
  if(dragPointerId.current!==null)return;
  const targets=[...batchTargets];
  if(batchScope==='all'&&!window.confirm('Áp dụng cho '+targets.length+' ảnh trong '+scopeName+'? Ảnh gốc được giữ nguyên.'))return;
  const quality={filter:batchFilter,sharpnessLevel:batchSharpness,quality:batchQuality,color:batchApplyColor?batchColor:undefined};
  const controller=new AbortController();abortProcessing.current=controller;
  setBatchRunning(true);setBatchProgress({done:0,total:targets.length});
  await task(kind==='rotate'?'Đang tự xoay ảnh theo chữ…':'Đang chỉnh chất lượng ảnh…',async()=>{
   const counts={saved:0,upright:0,uncertain:0,'not-ready':0,stale:0,error:0};
   let completed=0;
   try{
    for(const target of targets){
     if(controller.signal.aborted||!scanMounted.current)break;
     setBatchStatus('Đang xử lý '+(completed+1)+'/'+targets.length+' · '+target.name);
     try{
      const latest=await getScan(target.id);
      if(!latest||latest.folderId!==target.folderId){counts.stale++;completed++;setBatchProgress({done:completed,total:targets.length});continue;}
      const result=await processScanBatchPage(latest,kind,quality,controller.signal,()=>scanMounted.current);
      if(result.status==='canceled')break;
      counts[result.status]++;
      if(result.status==='saved'){
       const next=result.page;
       scanDirtyDrafts.current.add(next.id);
       if(scanMounted.current){
        setPages(prev=>prev.map(p=>p.id===next.id?next:p));
        if(scannerEditingIdRef.current===next.id){
         setCornerDraft(next.corners);setScanWarpDraft(next.warpGrid||null);
         setFilterDraft(next.filter);setScanSharpnessDraft(next.sharpness||'off');
         setScanSharpnessLevelDraft(scanSharpnessPercent(next));setScanQualityDraft(safeScanQuality(next.renderQuality));
         setScanOpsDraft(safeScanOps(next.transformOps));setScanColorDraft(safeScanColor(next.colorAdjust));setShowResult(true);
        }
       }
      }
      completed++;setBatchProgress({done:completed,total:targets.length});
     }catch(error){
      if(controller.signal.aborted||!scanMounted.current)break;
      counts.error++;completed++;setBatchProgress({done:completed,total:targets.length});console.warn('Giữ nguyên trang scan khi xử lý thất bại:',target.id,error);
     }
    }
    const summary=(controller.signal.aborted?'Đã hủy · ':'Hoàn tất · ')+counts.saved+'/'+targets.length+' ảnh đã lưu'+
     (counts.upright?' · '+counts.upright+' đúng chiều':'')+
     (counts.uncertain?' · '+counts.uncertain+' chưa rõ chiều chữ':'')+
     (counts['not-ready']?' · '+counts['not-ready']+' chưa sẵn sàng':'')+
     (counts.stale?' · '+counts.stale+' đã thay đổi':'')+
     (counts.error?' · '+counts.error+' lỗi':'')+
     (completed<targets.length?' · '+(targets.length-completed)+' chưa thực hiện':'')+'. Ảnh gốc giữ nguyên.';
    if(scanMounted.current){setBatchStatus(summary);setNotice(summary);}
   }finally{
    if(abortProcessing.current===controller)abortProcessing.current=null;
    if(scanMounted.current){setBatchRunning(false);setBatchProgress(null);}
   }
  });
 };
 const splitCurrentPage=async()=>{
  if(!editing)return;
  if(editingHasUnsavedCorners||safeScanOps(editing.transformOps).length||editing.warpGrid){
   setProblem('Hãy dùng ảnh gốc chưa làm phẳng/xoay và lưu hoặc hoàn tác góc đang chỉnh trước khi đề xuất tách vùng.');return;
  }
  await task('Đang tìm các vùng để duyệt…',async()=>{
   const candidates=await suggestMultipleDocumentEdges(editing.original,scanDocumentType);
   if(candidates.length<2){
    setScanSplitPreview(null);
    setNotice('Chưa tìm chắc chắn từ 2 vùng; ảnh gốc được giữ. Dùng “Thêm vùng bằng tay”.');return;
   }
   setScanSplitPreview({pageId:editing.id,sourceCorners:editing.corners.map(p=>({...p})) as ScanCorners,
    corners:candidates.map(c=>c.corners.map(p=>({...p})) as ScanCorners)});
   setScanSplitSelected(candidates.map((_,i)=>i));
   setShowResult(false);
   setNotice('Đây chỉ là vùng đề xuất. Kiểm tra chữ/QR sát mép, chọn ít nhất 2 vùng rồi bấm xác nhận.');
  });
 };
 const confirmSplitCurrentPage=async()=>{
  const draft=scanSplitPreview;
  if(!editing||!draft||draft.pageId!==editing.id||editingHasUnsavedCorners||
    safeScanOps(editing.transformOps).length||scanDirtyDrafts.current.has(editing.id)){
   setProblem('Ảnh hoặc bốn góc đã thay đổi. Hãy nhận diện lại vùng trước khi tách.');return;
  }
  const approved=draft.corners.filter((_,i)=>scanSplitSelected.includes(i));
  if(approved.length<2){setProblem('Hãy chọn ít nhất 2 vùng đã kiểm tra để tách.');return;}
  await task('Đang lưu các vùng đã xác nhận…',async()=>{
   const saved=await addApprovedScanRegions(editing.id,draft.sourceCorners,approved,
    ()=>!scanDirtyDrafts.current.has(editing.id));
   if(saved.length<2){setScanSplitPreview(null);setNotice('Nguồn đã thay đổi hoặc đã tách; không ghi đè. Hãy kiểm tra lại.');return;}
   setPages(prev=>[...prev,...saved]);
   setSelection(prev=>[...new Set([...prev,...saved.map(p=>p.id)])]);
   setEditingId(saved[0].id);
   setCornerDraft(saved[0].corners.map(p=>({...p})) as ScanCorners);setScanWarpDraft(null);
   setFilterDraft(saved[0].filter);setScanSharpnessDraft(saved[0].sharpness||'off');
   setScanSharpnessLevelDraft(scanSharpnessPercent(saved[0]));setScanQualityDraft(safeScanQuality(saved[0].renderQuality));setScanOpsDraft([]);
   setScanColorDraft(safeScanColor(saved[0].colorAdjust));setShowResult(false);
   setScanSplitPreview(null);setScanSplitSelected([]);
   setNotice(`Đã tạo ${saved.length} vùng được duyệt, giữ nguyên cả trang nguồn và JPEG gốc. Kiểm tra góc trước khi xuất.`);
  });
 };
 const addManualScanRegion=async()=>{
  if(!editing)return;
  await task('Đang thêm vùng quét thủ công…',async()=>{
   const added=await addScanRegionManually(editing,pages.map(p=>p.name));
   setPages(prev=>[...prev,added]);setSelection(prev=>[...new Set([...prev,added.id])]);
   setEditingId(added.id);setCornerDraft(added.corners.map(p=>({...p})) as ScanCorners);setScanWarpDraft(null);
   setFilterDraft(added.filter);setScanSharpnessDraft(added.sharpness||'off');setScanSharpnessLevelDraft(scanSharpnessPercent(added));setScanQualityDraft(safeScanQuality(added.renderQuality));
   setScanOpsDraft(safeScanOps(added.transformOps));setScanColorDraft(safeScanColor(added.colorAdjust));
   setShowResult(false);setNotice('Đã thêm một vùng từ ảnh gốc. Kéo bốn góc để chọn tài liệu tiếp theo.');
  });
 };
 const getPrintCopy=async(p:ScanPage,mode:ScanPrintMode,signal:AbortSignal,profile:ScanPrintProfile)=>{
  if(p.autoProcessPending)await scanAutoDetectQueue.current.catch(()=>{});
  const latest=await getScan(p.id);
  if(!latest)throw Error('Trang tài liệu đã bị xóa trước khi xuất');
  const result=await renderScanPrintCopy(latest,mode,signal,undefined,profile);
  const current=await getScan(p.id);
  if(!current||!unchangedScanProcessingInputs(current,latest))
   throw Error('Trang scan đã thay đổi trong khi tạo bản in. Hãy thử lại.');
  return result; // no putScan or cached JPEG write
 };
 const exportSelected=async(kind:'pdf'|'images')=>{if(!chosen.length)return;
  if(kind==='pdf'&&idPrintError){setProblem(idPrintError);return;}
  if(editingHasUnsavedCorners&&chosen.some(p=>p.id===editingId)){
   setProblem('Bốn góc hoặc bộ lọc của ảnh đang chỉnh chưa được lưu. Hãy bấm “Làm phẳng & lưu bản scan” trước khi xuất.');
   return;
  }
  await task(kind==='pdf'?'Đang tạo PDF…':'Đang xuất ảnh…',async()=>{
   if(chosen.length>30)throw Error('Hãy chọn tối đa 30 ảnh mỗi lần xuất để tránh hết RAM trên điện thoại');
   const controller=new AbortController();abortProcessing.current=controller;
   try{const imgs:Blob[]=[];
    for(let i=0;i<chosen.length;i++){if(controller.signal.aborted)throw Error('Đã hủy xử lý ảnh');setNotice(`Đang chuẩn bị trang ${i+1}/${chosen.length}…`);imgs.push(kind==='pdf'&&isScanPrintMode(pdfPrintMode)?
      await getPrintCopy(chosen[i],pdfPrintMode,controller.signal,printProfile):await getProcessed(chosen[i]));}
    if(controller.signal.aborted)throw Error('Đã hủy xử lý ảnh');
    const commitOutput=async(result:Blob,name:string)=>{if(controller.signal.aborted)throw Error('Đã hủy xuất tệp; chưa lưu vào máy.');abortProcessing.current=null;setNotice('Đang lưu tệp vào máy…');await saveToDevice(result,name);};
    if(kind==='pdf'){
     const result=await createScannerPdf(imgs,pdfOptions);await commitOutput(result,`HNLMark_Scan_${Date.now()}.pdf`);
    }else if(imgs.length===1){await commitOutput(imgs[0],`HNLMark_Scan_${tidy(chosen[0].name)}.jpg`);}else{
     const zip=new JSZip();imgs.forEach((img,i)=>zip.file(`${String(i+1).padStart(2,'0')}_${tidy(chosen[i].name)}.jpg`,img));
     const result=await zip.generateAsync({type:'blob',compression:'STORE'},m=>setNotice('Đang tạo ZIP ảnh… '+Math.floor(m.percent)+'%'));await commitOutput(result,`HNLMark_Scan_${Date.now()}.zip`);
    }
    setNotice(kind==='pdf'?'Đã gửi PDF tới bộ nhớ máy.':'Đã lưu ảnh quét vào máy.');
   }finally{abortProcessing.current=null;}
  });
 };
 const movePage=async(id:string,delta:number)=>{const idx=visible.findIndex(p=>p.id===id),other=visible[idx+delta];if(idx<0||!other)return;
  const a=visible[idx],b=other;
  await task('Đang sắp xếp trang…',async()=>{await updateScanBatch([{...a,order:b.order},{...b,order:a.order}]);
   setPages(prev=>prev.map(p=>p.id===a.id?{...p,order:b.order}:p.id===b.id?{...p,order:a.order}:p));setNotice('Đã đổi thứ tự trang.');});
 };
 const dropPage=async(targetId:string)=>{if(!draggingId||targetId===draggingId)return;const all=[...visible];const from=all.findIndex(p=>p.id===draggingId),to=all.findIndex(p=>p.id===targetId);if(from<0||to<0)return;
  const [moved]=all.splice(from,1);all.splice(to,0,moved);
  await task('Đang sắp xếp trang…',async()=>{const now=Date.now();const changes=all.map((p,i)=>({...p,order:now+i}));await updateScanBatch(changes);
   const map=new Map(changes.map(p=>[p.id,p]));setPages(prev=>prev.map(p=>map.get(p.id)||p));});setDraggingId(null);
 };
 const updatePageFolder=async(id:string,folderId:string)=>{const page=pages.find(p=>p.id===id);if(!page)return;
  await task('Đang chuyển thư mục…',async()=>{const next={...page,folderId};await putScan(next);setPages(old=>old.map(p=>p.id===id?next:p));});
 };
 const deletePage=async(id:string)=>{if(!window.confirm('Xóa ảnh quét này khỏi thư viện scan? Không ảnh hưởng ảnh trong Thư viện HNL khác.'))return;
  await task('Đang xóa bản scan…',async()=>{await removeScan(id);setPages(prev=>prev.filter(p=>p.id!==id));setSelection(old=>old.filter(x=>x!==id));if(editingId===id)setEditingId(null);});
 };
 const MAX_SCAN_BACKUP_PAGES=80,MAX_SCAN_BACKUP_BYTES=250*1024*1024,MAX_SCAN_ORIGINAL_BYTES=35*1024*1024;
 const backupScans=async(selectedOnly=false)=>await task('Đang tạo ZIP sao lưu scan…',async()=>{
   const targets=selectedOnly?chosen:pages;
   if(!targets.length||targets.length>MAX_SCAN_BACKUP_PAGES)throw Error('Mỗi ZIP sao lưu cần từ 1 đến 80 trang. Hãy chọn từng nhóm trang rồi dùng Sao lưu trang chọn.');
   let total=0;
   for(const p of targets){
    if(!p.original.size||p.original.size>MAX_SCAN_ORIGINAL_BYTES||p.processed&&!p.processed.size)throw Error('Ảnh gốc rỗng hoặc vượt 35 MB: '+p.name+'. Hãy lưu riêng ảnh gốc trước khi tiếp tục.');
    total+=p.original.size+(p.processed?.size||0);
    if(total>MAX_SCAN_BACKUP_BYTES)throw Error('ZIP vượt 250 MB. Hãy chọn ít trang hơn.');
   }
   const zip=new JSZip(),data={format:'hnlmark-scan-backup-v1',folders,pages:targets.map(({original,processed,...rest})=>({...rest,originalPath:`original/${rest.id}.bin`,processedPath:processed?`processed/${rest.id}.jpg`:null,originalType:original.type}))};
   const metadata=JSON.stringify(data);if(new Blob([metadata]).size>HNL_MANIFEST_LIMIT||folders.length>1000)throw Error('Thông tin sao lưu quá lớn. Hãy giảm số thư mục/trang.');
   zip.file('manifest.json',metadata);for(const p of targets){zip.file(`original/${p.id}.bin`,p.original);if(p.processed)zip.file(`processed/${p.id}.jpg`,p.processed);}
   const archive=await zip.generateAsync({type:'blob',compression:'STORE'},m=>setNotice('Đang tạo ZIP sao lưu scan… '+Math.floor(m.percent)+'%'));
   if(archive.size>MAX_SCAN_BACKUP_BYTES)throw Error('ZIP vượt 250 MB sau đóng gói. Hãy chọn ít trang hơn.');
   await saveToDevice(archive,`HNLMark_Scan_Backup_${Date.now()}.zip`);setNotice(`Đã lưu ZIP sao lưu ${targets.length}/${pages.length} trang, gồm ảnh gốc và bản scan.`);
 });
 const restoreScans=async(file:File)=>await task('Đang kiểm tra bản sao lưu…',async()=>{
  if(file.size>MAX_SCAN_BACKUP_BYTES)throw Error('ZIP vượt giới hạn khôi phục 250 MB');
  const dir=await inspectHnlZip(file,{maxBytes:MAX_SCAN_BACKUP_BYTES,maxEntries:MAX_SCAN_BACKUP_PAGES*2+3,entryLimit:name=>name==='manifest.json'?HNL_MANIFEST_LIMIT:name==='original/'||name==='processed/'?0:/^original\/[\w-]+\.bin$/.test(name)?MAX_SCAN_ORIGINAL_BYTES:/^processed\/[\w-]+\.jpg$/.test(name)?MAX_SCAN_BACKUP_BYTES:-1});
  const zip=await JSZip.loadAsync(file);
  const parsed=JSON.parse(await (await readCheckedZipEntry(zip,dir,'manifest.json','application/json',HNL_MANIFEST_LIMIT)).text()) as {
    format:string;folders:ScanFolder[];pages:Array<Omit<ScanPage,'original'|'processed'>&{originalPath:string;processedPath:string|null;originalType:string}>;
  };
  if(parsed.format!=='hnlmark-scan-backup-v1'||!Array.isArray(parsed.pages)||!Array.isArray(parsed.folders)||parsed.pages.length>MAX_SCAN_BACKUP_PAGES||parsed.folders.length>1000)throw Error('Bản sao lưu scan không hợp lệ');
  const folderMap=new Map<string,string>(),newFolders:ScanFolder[]=[];
  for(const folder of parsed.folders){if(!folder||typeof folder.id!=='string'||folderMap.has(folder.id))throw Error('ID thư mục trong ZIP thiếu hoặc trùng');const id=newScanId();folderMap.set(folder.id,id);newFolders.push({id,name:String(folder.name).slice(0,70),createdAt:Date.now()});}
  const restoredPageIds=new Map<string,string>();
  for(const page of parsed.pages){
   if(!page||typeof page.id!=='string'||restoredPageIds.has(page.id))throw Error('ID trang scan trong ZIP thiếu hoặc trùng lặp');
   restoredPageIds.set(page.id,newScanId());
  }
  const newPages:ScanPage[]=[];let restoredBytes=0;const usedPaths=new Set<string>();
  for(const page of parsed.pages){
   if(!/^original\/[\w-]+\.bin$/.test(page.originalPath)||page.processedPath&&!/^processed\/[\w-]+\.jpg$/.test(page.processedPath))throw Error('Đường dẫn ZIP không hợp lệ');
   if(usedPaths.has(page.originalPath))throw Error('Ảnh gốc trùng đường dẫn trong ZIP');usedPaths.add(page.originalPath);
   const raw=await readCheckedZipEntry(zip,dir,page.originalPath,'application/octet-stream',MAX_SCAN_ORIGINAL_BYTES);if(raw.size>MAX_SCAN_ORIGINAL_BYTES)throw Error('Một ảnh vượt giới hạn 35 MB');
   restoredBytes+=raw.size;if(restoredBytes>MAX_SCAN_BACKUP_BYTES)throw Error('Tổng dung lượng giải nén vượt giới hạn 250 MB');
   const original=new Blob([raw],{type:page.originalType?.startsWith('image/')?page.originalType:'image/jpeg'});
   let processed:Blob|undefined;
   if(page.processedPath){
    if(usedPaths.has(page.processedPath))throw Error('Bản scan trùng đường dẫn trong ZIP');usedPaths.add(page.processedPath);
    // JSZip blobs do not preserve a JPEG MIME type. Keep the exact compressed
    // bytes and tag them so PDF export can embed without a second JPEG encode.
    processed=await readCheckedZipEntry(zip,dir,page.processedPath,'image/jpeg',MAX_SCAN_BACKUP_BYTES-restoredBytes);
    restoredBytes+=processed.size;
   }
   if(restoredBytes>MAX_SCAN_BACKUP_BYTES)throw Error('Tổng dung lượng giải nén vượt giới hạn 250 MB');
   const corners=(page.corners&&Array.isArray(page.corners)&&page.corners.length===4&&validCorners(page.corners)?page.corners:emptyCorners());
   const newPage:ScanPage={id:restoredPageIds.get(page.id)!,folderId:folderMap.get(page.folderId)||'',name:tidy(page.name),original,processed,
    filter:FILTERS.some(x=>x.id===page.filter)?page.filter:'color',corners,
    warpGrid:page.warpGrid&&validScanWarp(corners,page.warpGrid)?page.warpGrid:undefined,
    sharpness:page.sharpness==='text'||page.sharpness==='auto'?page.sharpness:'off',
    renderQuality:safeScanQuality(page.renderQuality),
    sharpnessLevel:typeof page.sharpnessLevel==='number'?Math.max(0,Math.min(100,page.sharpnessLevel)):undefined,
    autoProcessPending:false,
    documentType:page.documentType==='id-card'||page.documentType==='paper'?page.documentType:'auto',
    detectionConfidence:page.detectionConfidence==='estimated'?'estimated':'manual',
    splitParentId:typeof page.splitParentId==='string'?restoredPageIds.get(page.splitParentId):undefined,
    splitRegionCount:typeof page.splitRegionCount==='number'&&Number.isInteger(page.splitRegionCount)&&page.splitRegionCount>=2&&page.splitRegionCount<=4?page.splitRegionCount:undefined,
    transformOps:safeScanOps(page.transformOps),colorAdjust:safeScanColor(page.colorAdjust),
    order:Number(page.order)||Date.now(),createdAt:Date.now()};
   newPages.push(newPage);
  }
  // A single readwrite transaction ensures all-or-nothing restoration and no overwrite.
  await restoreScanBatch(newFolders,newPages);
  setFolders(old=>[...old,...newFolders]);setPages(old=>[...old,...newPages]);setNotice(`Đã khôi phục ${newPages.length} ảnh quét; giữ nguyên dữ liệu trước đó.`);
 });
 return <section className="mx-auto max-w-6xl px-3 sm:px-5 py-4 pb-8 space-y-4" data-hnl-document-scanner="true">
   <header className="flex items-center gap-2 justify-between">
     <div className="flex items-center gap-2 min-w-0"><button disabled={working} onClick={()=>{if(!workingRef.current)onBack();}} className="min-w-10 min-h-10 rounded-lg bg-[#17253D] grid place-items-center disabled:opacity-40" aria-label="Quay lại Thư viện"><ArrowLeft size={19}/></button>
       <div className="min-w-0"><h1 className="font-bold text-base leading-6 flex items-center gap-2"><ScanLine size={20} className="text-[#E2B74B]"/>Quét tài liệu</h1><p className="text-xs text-[#94A3B8]">Offline · Giữ ảnh gốc</p></div></div>
     <span className="shrink-0 text-xs text-[#E2B74B]">{pages.length} trang</span>
   </header>
   {scanCameraOpen&&createPortal(
    <div data-hnl-scan-camera="true" role="dialog" aria-modal="true" aria-label="Camera quét tài liệu"
      className="hnl-scan-camera fixed inset-0 z-[100] flex flex-col bg-[#030812] text-white" style={{paddingTop:'max(10px,env(safe-area-inset-top))',paddingBottom:'max(12px,env(safe-area-inset-bottom))'}}>
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 pb-2">
        <button disabled={scanCameraBusy} type="button" aria-label="Đóng camera quét" onClick={finishScanCamera}
          className="min-w-10 min-h-10 grid place-items-center rounded-xl bg-[#17253D] disabled:opacity-50"><X size={19}/></button>
        <span className="font-semibold text-sm truncate">Quét tài liệu · {scanSessionIds.length} đã lưu{scanPendingCount?` · ${scanPendingCount} đang lưu`:""}</span>
        <button type="button" disabled={scanCameraBusy} aria-label="Đổi camera trước sau" onClick={()=>{toggleScannerAuto(false);setCameraFacing(f=>f==='environment'?'user':'environment');}}
          className="min-w-10 min-h-10 grid place-items-center rounded-xl bg-[#17253D] disabled:opacity-50"><RotateCcw size={19}/></button>
      </div>
      <div className="hnl-scan-cam-type shrink-0 px-3 pb-2 flex justify-center items-center gap-2">
        <label className="text-[12px] text-[#AFC0D6] flex items-center gap-2">Nhận diện
         <select aria-label="Loại tài liệu nhận diện" value={scanDocumentType} onChange={e=>setScanDocumentType(e.target.value as ScanDocumentType)}
          className="min-h-9 bg-[#14243B] border border-white/15 px-2 rounded-lg text-xs text-white">
          <option value="auto">Tự động</option><option value="id-card">CCCD / thẻ</option><option value="paper">Giấy A4 / tài liệu</option>
         </select>
        </label>
      </div>
      <div className="hnl-scan-cam-split shrink-0 px-3 pb-2 flex items-center justify-center gap-2 flex-wrap">
        <span className="text-[11px] text-[#AFC0D6]">Trong một ảnh:</span>
        <button type="button" disabled={scanCaptureLock.current||scanPendingCount>0} onClick={()=>setScanSplitMode('one')}
         aria-pressed={scanSplitMode==='one'} className={`min-h-9 px-3 rounded-lg text-xs ${scanSplitMode==='one'?'bg-[#E2B74B] text-[#06101E]':'bg-[#14243B]'}`}>1 tài liệu</button>
        <button type="button" disabled={scanCaptureLock.current||scanPendingCount>0} onClick={()=>{toggleScannerAuto(false);setScanSplitMode('multiple');}}
         aria-pressed={scanSplitMode==='multiple'} className={`min-h-9 px-3 rounded-lg text-xs ${scanSplitMode==='multiple'?'bg-[#E2B74B] text-[#06101E]':'bg-[#14243B]'}`}>Nhiều tài liệu · duyệt sau</button>
      </div>
      <div className="hnl-scan-cam-mode shrink-0 px-3 pb-3 grid grid-cols-3 gap-2">
        <button type="button" disabled={scanCameraBusy||scanPendingCount>0} onClick={()=>{pauseScannerAutoForAdjustment();setScanMode('single');}} aria-pressed={scanMode==='single'}
          className={`min-h-10 rounded-lg px-1 text-xs font-semibold border disabled:opacity-50 ${scanMode==='single'?'bg-[#E2B74B] text-[#06101E] border-[#E2B74B]':'bg-[#14243B] text-white border-white/15'}`}>Một trang</button>
        <button type="button" disabled={scanCameraBusy||scanPendingCount>0} onClick={()=>{pauseScannerAutoForAdjustment();setScanMode('continuous');}} aria-pressed={scanMode==='continuous'}
          className={`min-h-10 rounded-lg px-1 text-xs font-semibold border disabled:opacity-50 ${scanMode==='continuous'?'bg-[#E2B74B] text-[#06101E] border-[#E2B74B]':'bg-[#14243B] text-white border-white/15'}`}>Liên tục</button>
        <button type="button" data-hnl-scan-auto-shutter="true" aria-label="Tự động chụp tài liệu" aria-pressed={scanAutoEnabled}
          disabled={!scanAutoEnabled&&(scanSplitMode==='multiple'||!!scanQueueError||!scanCameraReady||scanPendingCount>0)}
          title={scanSplitMode==='multiple'?'Tự chụp chỉ dùng khi quét một tài liệu trong mỗi ảnh':'Tự chụp khi đủ góc, ổn định và đủ nét'}
          onClick={()=>toggleScannerAuto(!scanAutoEnabledRef.current)}
          className={`min-h-10 rounded-lg px-1 text-xs font-semibold border disabled:opacity-40 ${scanAutoEnabled?'bg-[#E2B74B] text-[#06101E] border-[#E2B74B]':'bg-[#14243B] text-white border-white/15'}`}>Tự chụp: {scanAutoEnabled?'Bật':'Tắt'}</button>
      </div>
      <div className="hnl-scan-cam-adjust shrink-0 px-3 pb-2 grid grid-cols-2 gap-3 text-[11px] text-[#CBD5E1]">
        <label className="flex flex-col gap-1"><span>Zoom {scanZoom.toFixed(1)}× {scanNativeZoom?'· camera':'· số'}</span>
         <input type="range" aria-label="Zoom camera scan" min="1" max={scanZoomMax} step="0.1" value={scanZoom}
          onChange={e=>void scannerZoomTo(Number(e.target.value))} className="w-full accent-[#E2B74B]"/></label>
        <label className="flex flex-col gap-1"><span>Độ sáng {scanExposure>0?'+':''}{scanExposure.toFixed(1)} {scanNativeExposure?'EV':'mức'}</span>
         <input type="range" aria-label="Bù sáng camera scan" min="-2" max="2" step="0.5" value={scanExposure}
          onChange={e=>void scannerExposureTo(Number(e.target.value))} className="w-full accent-[#E2B74B]"/></label>
      </div>
      <div ref={scanPreviewViewportRef} className="hnl-scan-cam-preview relative flex-1 min-h-0 mx-3 rounded-2xl border border-white/15 bg-black overflow-hidden flex items-center justify-center touch-none"
        onTouchStart={scannerPinchStart} onTouchMove={scannerPinchMove} onTouchEnd={scannerPinchEnd} onTouchCancel={scannerPinchEnd}>
        <video ref={scanVideoRef} autoPlay muted playsInline aria-label="Khung camera quét trực tiếp"
          onClick={e=>void scannerFocusAt(e)} className="w-full h-full object-contain"
          style={{transform:!scanNativeZoom?`scale(${scanZoom})`:undefined,filter:!scanNativeExposure?`brightness(${Math.max(.35,1+scanExposure*.2)})`:undefined,transformOrigin:'center center'}}/>
        {scanFocusPoint&&<span aria-hidden="true" className="absolute rounded-full border-2 border-[#E2B74B] size-11 pointer-events-none"
          style={{left:`${scanFocusPoint.x*100}%`,top:`${scanFocusPoint.y*100}%`,transform:'translate(-50%,-50%)'}}/>}
        {!scanLiveCorners&&<div aria-hidden="true" data-hnl-scan-guide="true" className={`pointer-events-none absolute border border-dashed border-[#E2B74B]/65 ${scanDocumentType==='id-card'?'w-[86%] max-h-[80%] aspect-[1.585] rounded-2xl':scanDocumentType==='paper'?'h-[80%] max-w-[80%] aspect-[0.707] rounded-lg':'inset-[8%] rounded-xl'}`}/>}
        {scanLiveCorners&&scanLiveFrameRect&&<svg data-hnl-scan-live-edges="true" aria-label="Đã nhận diện bốn mép tài liệu trên camera" viewBox="0 0 1000 1000" preserveAspectRatio="none"
          className="absolute pointer-events-none z-[3] overflow-visible"
          style={{left:scanLiveFrameRect.left,top:scanLiveFrameRect.top,width:scanLiveFrameRect.width,height:scanLiveFrameRect.height}}>
          <polygon points={scanLiveCorners.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')}
            fill="rgba(52,211,153,.10)" stroke="#34D399" strokeWidth="7" vectorEffect="non-scaling-stroke"/>
          {scanLiveCorners.map((p,i)=><circle key={i} cx={p.x*1000} cy={p.y*1000} r="17" fill="#34D399" stroke="#071121" strokeWidth="5" vectorEffect="non-scaling-stroke"/>)}
        </svg>}
        <span aria-live="off" className={`absolute z-[4] left-3 bottom-3 max-w-[calc(100%-24px)] rounded-lg px-2 py-1 text-xs pointer-events-none ${(scanAutoEnabled?(scanAutoStatus==='ready'||scanAutoStatus==='next'):scanLiveStatus==='tracking')?'bg-emerald-900/85 text-emerald-100':'bg-black/65 text-amber-100'}`}>
          {scanAutoEnabled?AUTO_SCAN_LABELS[scanAutoStatus]:scanLiveStatus==='tracking'?'Đã phát hiện 4 góc · kiểm tra mép trước khi chụp':scanLiveStatus==='unavailable'?'Chưa quét mép trực tiếp được · vẫn chụp thủ công':'Đưa đủ bốn cạnh giấy vào khung để nhận diện'}
        </span>
        {!scanCameraReady&&!scanCameraError&&<span className="absolute text-xs text-white bg-black/70 rounded-lg px-3 py-2">Đang mở camera…</span>}
        {scanCameraError&&<div role="alert" className="absolute inset-x-3 bottom-3 rounded-xl bg-[#531A21]/95 p-3 text-xs">
          <p>{scanCameraError}</p>
          <button type="button" className="mt-2 min-h-9 rounded-lg bg-white/15 px-3" disabled={scanPendingCount>0} onClick={()=>{if(scanPendingFrames.current.length||scanSavingRef.current)return;toggleScannerAuto(false);scanCameraOpenRef.current=false;setScanCameraOpen(false);cameraInput.current?.click();}}>Dùng camera hệ thống (dự phòng)</button>
        </div>}
      </div>
      <div className="hnl-scan-cam-footer shrink-0 px-4 pt-3 space-y-2">
        {scanQueueError&&<button type="button" onClick={()=>{setScanQueueError('');setScanCameraError('');void flushCapturedScanQueue();}}
         className="min-h-10 w-full rounded-lg bg-[#E2B74B] text-[#071121] font-semibold text-xs px-3">Thử lưu lại ảnh đang chờ (không xóa ảnh)</button>}
        <p role="status" className="text-xs text-center text-[#AFC0D6] min-h-5">{scanCameraNotice||(scanMode==='continuous'?'Chụp liên tiếp, mỗi trang được lưu ngay.':'Chụp một trang rồi chỉnh mép giấy.')}</p>
        <div className="flex items-center justify-between gap-4">
          <span className="min-w-[72px] text-xs text-[#E2B74B]">{scanSessionIds.length} trang</span>
          <button type="button" aria-label="Chụp trang tài liệu" onClick={()=>void captureScanFrame()}
            disabled={scanCameraBusy||!scanCameraReady||scanPendingCount>=3||!!scanQueueError} className="size-[70px] shrink-0 rounded-full border-4 border-white flex items-center justify-center disabled:opacity-40">
            <span className="size-12 rounded-full bg-[#E2B74B]"/>
          </button>
          <button type="button" disabled={scanCameraBusy} onClick={finishScanCamera}
            className="min-h-11 min-w-[78px] rounded-xl bg-[#17253D] px-3 text-xs font-semibold disabled:opacity-40">Xong</button>
        </div>
      </div>
    </div>,document.body)}
   {problem&&<div role="alert" className="rounded-xl bg-red-950/60 border border-red-700/50 text-red-200 p-3 text-xs">{problem}</div>}
   {notice&&<div role="status" className="rounded-xl bg-[#102D2A] border border-emerald-800/40 text-emerald-200 p-3 text-xs">{notice}</div>}
   <div className="grid grid-cols-2 gap-2">
     <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={e=>{void importFiles(e.target.files);e.currentTarget.value='';}} />
     <input ref={importInput} type="file" accept="image/*" multiple hidden onChange={e=>{void importFiles(e.target.files);e.currentTarget.value='';}} />
     <button disabled={working} onClick={startScanCamera} className="hnl-scan-action hnl-scan-primary rounded-xl disabled:opacity-50"><Camera size={18}/>Chụp quét</button>
     <button disabled={working} onClick={()=>importInput.current?.click()} className="hnl-scan-action hnl-scan-secondary rounded-xl disabled:opacity-50"><ImagePlus size={18}/>Chọn nhiều ảnh</button>
   </div>
   <label className="hnl-scan-toggle rounded-xl border border-white/10 bg-[#0D1729] px-3"><input type="checkbox" aria-label="Tự xoay theo chữ" checked={scanTextAuto}
    onChange={e=>setTextAuto(e.target.checked)} className="accent-[#E2B74B]"/>Tự xoay theo chữ khi quét</label>
   <div className="rounded-2xl border border-white/10 bg-[#0D1729] p-3 space-y-2">
     <div className="flex gap-2 items-center"><FolderPlus size={17} className="text-[#E2B74B]"/><h2 className="font-semibold text-sm">Thư mục</h2></div>
     <div className="flex gap-2 overflow-x-auto pb-1 hnl-scroll">
       {[{id:'*',name:'Tất cả'}, {id:'',name:'Chưa phân loại'}, ...folders].map(f=><button key={f.id||'root'} disabled={working} onClick={()=>{setCurrentFolder(f.id);setSelection([]);}} className={`min-h-9 whitespace-nowrap px-3 rounded-xl border text-xs ${currentFolder===f.id?'border-[#E2B74B] text-[#E2B74B] bg-[#E2B74B]/10':'border-white/10 bg-[#14223A] text-[#D2DAE6]'}`}>{f.name}</button>)}
     </div>
     <div className="flex items-center gap-2"><input value={folderName} onChange={e=>setFolderName(e.target.value)} maxLength={70} aria-label="Tên thư mục mới" placeholder="Tên thư mục mới" className="min-w-0 flex-1 h-10 bg-[#081323] border border-white/15 rounded-lg px-3 text-xs"/>
       <button disabled={working||!folderName.trim()} onClick={()=>void addFolder()} className="min-h-10 px-3 bg-[#E2B74B] text-[#071121] rounded-lg text-xs font-semibold disabled:opacity-50">Tạo</button></div>
     {folders.some(f=>f.id===currentFolder)&&<div className="flex items-center gap-2"><button disabled={working} onClick={()=>void renameFolder()} className="min-h-11 text-xs text-[#E2B74B] disabled:opacity-40">Đổi tên thư mục</button><button disabled={working} onClick={()=>void deleteFolder()} className="min-h-11 ml-auto text-xs text-red-300 disabled:opacity-40">Xóa thư mục (giữ ảnh)</button></div>}
   </div>
   {visible.length>0&&<div ref={batchPanelRef} data-hnl-scan-batch="true" className="rounded-2xl border border-white/10 bg-[#0D1729] px-3 hnl-scan-batch">
    <AccordionSection title="Xử lý ảnh hàng loạt" icon={<ScanLine size={17} className="text-[#E2B74B]"/>} trailing={batchTargets.length+' ảnh'} borderless isOpen={batchOpen} onToggle={()=>setBatchOpen(v=>!v)}>
    <fieldset disabled={working} className="min-w-0 space-y-3 pt-2">
     <label className="flex flex-col gap-1 text-xs">Phạm vi xử lý
      <select aria-label="Phạm vi xử lý ảnh" value={batchScope} onChange={e=>{setBatchScope(e.target.value as ScanBatchScope);setBatchStatus('');}} className="hnl-scan-field w-full">
       <option value="current">Ảnh đang chỉnh ({visible.some(p=>p.id===editingId)?1:0})</option>
       <option value="selected">Ảnh đã chọn ({chosen.length})</option>
       <option value="all">{currentFolder==='*'?'Tất cả ảnh':'Tất cả trong thư mục'} ({visible.length})</option>
      </select>
     </label>
     <div className="hnl-scan-subcard space-y-2">
      <h3 className="text-xs font-semibold flex items-center gap-2"><RotateCw size={16} className="text-[#E2B74B]"/>Xoay ảnh</h3>
      <button type="button" disabled={working||!batchTargets.length} onClick={()=>void applyScanBatch('rotate')} className="hnl-scan-action hnl-scan-secondary w-full"><RotateCw size={16}/>Tự xoay {batchTargets.length} ảnh theo chữ</button>
     </div>
     <div className="hnl-scan-subcard space-y-3"><h3 className="text-xs font-semibold flex items-center gap-2"><ImagePlus size={16} className="text-[#E2B74B]"/>Chất lượng ảnh</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <label className="flex flex-col text-xs gap-1">Bộ lọc chất lượng
       <select aria-label="Bộ lọc chất lượng hàng loạt" value={batchFilter} onChange={e=>{const next=e.target.value as ScanFilter;setBatchFilter(next);if(next==='detail'||isScanPrintMode(next))setBatchSharpness(old=>Math.max(old,65));}} className="hnl-scan-field w-full">
        {FILTERS.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
       </select>
      </label>
      <label className="flex flex-col gap-1 text-xs">Độ phân giải
       <select aria-label="Chất lượng ảnh hàng loạt" value={batchQuality} onChange={e=>setBatchQuality(safeScanQuality(e.target.value))} className="hnl-scan-field w-full"><option value="standard">Tiêu chuẩn · 2200 px</option><option value="high">Nét cao · 3000 px</option></select>
      </label></div>
      <label className="hnl-scan-range"><span>Tăng độ nét</span><span aria-hidden="true" className="text-[#E2B74B] tabular-nums">{batchSharpness}%</span><input aria-label="Tăng độ nét hàng loạt" type="range" min="0" max="100" step="5" value={batchSharpness} onChange={e=>setBatchSharpness(Number(e.target.value))} /></label>
      <label className="hnl-scan-toggle"><input type="checkbox" checked={batchApplyColor} onChange={e=>setBatchApplyColor(e.target.checked)} className="accent-[#E2B74B]"/><span>Áp dụng cả chỉnh màu</span></label>
      {batchApplyColor&&([['brightness','Độ sáng'],['contrast','Tương phản'],['saturation','Độ bão hòa']] as const).map(([key,label])=><label key={key} className="hnl-scan-range"><span>{label}</span><span aria-hidden="true" className="text-[#E2B74B] tabular-nums">{batchColor[key]}%</span><input aria-label={label+' hàng loạt'} type="range" min="0" max="200" step="5" value={batchColor[key]} onChange={e=>setBatchColor(old=>safeScanColor({...old,[key]:Number(e.target.value)}))} /></label>)}
      {!batchApplyColor&&<p className="text-[11px] text-[#94A3B8]">Giữ màu đã chỉnh riêng từng ảnh.</p>}
      {isScanPrintMode(batchFilter)&&<p className="text-[11px] text-[#AEBBD0]">Kiểm tra chữ, mã QR và họa tiết bảo an sau khi áp dụng bộ lọc in rõ.</p>}
      <button type="button" disabled={working||!batchTargets.length} onClick={()=>void applyScanBatch('quality')} className="hnl-scan-action hnl-scan-primary w-full"><Save size={16}/>Áp dụng chất lượng {batchTargets.length} ảnh</button>
     </div>
    </fieldset>
    <p className="mt-2 text-[11px] text-[#94A3B8]">{batchTargets.length===0?'Chọn ảnh trong danh sách bên dưới hoặc đổi phạm vi.':'Giữ ảnh gốc, góc cắt và thư mục. Bỏ qua ảnh chưa rõ chiều chữ.'}</p>
    {batchProgress&&<progress aria-label="Tiến độ xử lý ảnh" className="hnl-scan-progress" value={batchProgress.done} max={batchProgress.total}/> }
    {batchStatus&&<p role="status" aria-live="polite" className="mt-2 rounded-lg border border-[#E2B74B]/25 bg-[#E2B74B]/5 p-2 text-xs text-[#E2B74B] break-words">{batchStatus}</p>}
    </AccordionSection>
   </div>}
   <div className="rounded-2xl border border-white/10 bg-[#0D1729] p-3 space-y-3">
     <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-sm"><span className="block">{scopeName} · {visible.length} trang</span><span className="text-xs font-normal text-[#94A3B8]">{chosen.length} đã chọn</span></h2>
       <div className="flex flex-wrap justify-end gap-1"><button type="button" disabled={working||!visible.length} onClick={()=>{if(batchPanelRef.current){setBatchOpen(true);batchPanelRef.current.scrollIntoView({block:'start',behavior:'smooth'});}}} className="min-h-11 px-2 rounded-lg bg-[#17253D] text-xs disabled:opacity-40" aria-label="Mở xử lý ảnh hàng loạt">Xử lý</button><button className="min-h-11 px-2 rounded-lg text-xs text-[#E2B74B]" disabled={working||!visible.length} onClick={()=>setSelection(chosen.length===visible.length?[]:visible.map(p=>p.id))}>{chosen.length===visible.length&&visible.length?'Bỏ chọn':'Chọn tất cả'}</button></div></div>
     {!visible.length&&<p className="text-xs text-[#94A3B8] py-6 text-center">Chưa có tài liệu. Chụp hoặc chọn ảnh từ máy để bắt đầu.</p>}
     <div className="grid grid-cols-1 min-[361px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
       {visible.map((page,i)=><div key={page.id} draggable={!working} onDragStart={()=>setDraggingId(page.id)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void dropPage(page.id);}} onDragEnd={()=>setDraggingId(null)}
         className={`rounded-xl overflow-hidden border bg-[#121F34] ${selection.includes(page.id)?'border-[#E2B74B] ring-1 ring-[#E2B74B]/35':'border-white/10'}`}>
         <button disabled={working} className="w-full relative bg-[#07101F] h-36 sm:h-40" onClick={()=>editPage(page)}><img src={displayUrls[page.id]} alt={page.name} className="w-full h-full object-contain"/><span className="absolute top-1 left-1 bg-black/70 rounded px-2 text-xs">{i+1}</span>
           {!page.processed&&<span className="absolute bottom-1 right-1 text-[10px] bg-amber-900/80 px-1.5 rounded">Chưa làm phẳng</span>}</button>
         <div className="p-2 min-w-0 space-y-1"><label className="hnl-scan-toggle min-w-0"><input type="checkbox" aria-label={`Chọn ${page.name}`} checked={selection.includes(page.id)} disabled={working} onChange={e=>setSelection(old=>e.target.checked?[...old,page.id]:old.filter(id=>id!==page.id))} className="accent-[#E2B74B]"/><span className="block min-w-0 truncate text-xs flex-1" title={page.name}>{page.name}</span></label>
           <div className="grid grid-cols-3 gap-1 items-center"><button disabled={working||i===0} onClick={()=>void movePage(page.id,-1)} aria-label="Lên một vị trí" title="Lên một vị trí" className="min-h-11 rounded-lg bg-[#17253D] grid place-items-center disabled:opacity-25"><ArrowUp size={15}/></button>
             <button disabled={working||i===visible.length-1} onClick={()=>void movePage(page.id,1)} aria-label="Xuống một vị trí" title="Xuống một vị trí" className="min-h-11 rounded-lg bg-[#17253D] grid place-items-center disabled:opacity-25"><ArrowDown size={15}/></button>
             <select disabled={working} aria-label="Chuyển ảnh sang thư mục" value={page.folderId} onChange={e=>void updatePageFolder(page.id,e.target.value)} className="hnl-scan-field col-span-3 row-start-2 w-full text-xs"><option value="">Chưa phân loại</option>{folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>
             <button disabled={working} aria-label="Xóa ảnh quét" title="Xóa ảnh quét" onClick={()=>void deletePage(page.id)} className="min-h-11 rounded-lg bg-[#17253D] grid place-items-center text-red-300 disabled:opacity-40"><Trash2 size={14}/></button>
           </div></div></div>)}
     </div>
     <details className="group/help text-[11px] text-[#94A3B8]"><DisclosureSummary title="Sắp xếp trang" /><p className="mt-1 flex items-center gap-1"><Move size={13}/>Kéo thả ảnh hoặc dùng mũi tên trên điện thoại.</p></details>
   </div>
   {editing&&!batchRunning&&<div className="rounded-2xl border border-[#E2B74B]/30 bg-[#0D1729] p-3 space-y-3" data-hnl-scan-corners="true" ref={scanEditorRegionRef}>
     <div className="flex items-center justify-between gap-2 min-w-0"><h2 className="min-w-0 flex-1 truncate font-semibold text-sm" title={editing.name}>Chỉnh ảnh · {editing.name}</h2><button disabled={working} onClick={()=>setEditingId(null)} className="min-w-9 min-h-9 grid place-items-center" aria-label="Đóng chỉnh góc"><X size={18}/></button></div>
     <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]" role="status" aria-live="polite">
      <span>{editing.autoProcessPending&&!scanDirtyDrafts.current.has(editing.id)?'Đang nhận diện từ ảnh gốc…':
       editing.detectionConfidence==='estimated'?'Đã nhận diện 4 góc · kiểm tra mép':'Chưa nhận diện chắc chắn · giữ toàn ảnh'}</span>
      <span className="shrink-0">Offline R{SCAN_DETECTOR_REVISION}</span>
     </div>
     <details className="group/help text-[11px] text-[#94A3B8]"><DisclosureSummary title="Mẹo chỉnh góc" /><p>Khi kéo sẽ có kính phóng đại 4,5×.</p></details>
     <label className="flex items-center gap-2 text-xs text-[#CBD5E1]">Loại tài liệu
      <select aria-label="Chọn loại tài liệu để nhận diện lại" value={scanDocumentType} onChange={e=>setScanDocumentType(e.target.value as ScanDocumentType)}
       className="min-h-9 flex-1 rounded-lg border border-white/15 bg-[#14243B] text-white px-2">
       <option value="auto">Tự động</option><option value="id-card">CCCD / thẻ</option><option value="paper">Giấy A4 / tài liệu</option>
      </select></label>
     <div className="grid grid-cols-2 gap-2"><button aria-pressed={!showResult} onClick={()=>setShowResult(false)} className={`px-3 min-h-9 rounded-lg text-xs ${!showResult?'bg-[#E2B74B] text-[#071121]':'bg-[#17253D]'}`}>Ảnh gốc & góc</button>
       <button aria-pressed={showResult} onClick={()=>setShowResult(true)} className={`px-3 min-h-9 rounded-lg text-xs disabled:opacity-40 ${showResult?'bg-[#E2B74B] text-[#071121]':'bg-[#17253D]'}`}>Bản xem trước</button></div>
     <div ref={scanMainPreviewRef} data-hnl-scan-main-preview="true" className="max-w-xl mx-auto rounded-xl overflow-hidden bg-black border border-white/15">
       {showResult?(scanLiveResultUrl||(!editingHasUnsavedCorners&&editing.processed)?<img src={scanLiveResultUrl||processedUrl} className="block w-full max-h-[55vh] object-contain" alt="Ảnh tài liệu đã làm phẳng"/>:<div className="min-h-64 flex items-center justify-center text-xs text-[#94A3B8]">Đang tạo ảnh xem trước…</div>):
       <div ref={stageRef} className="relative w-fit max-w-full mx-auto">
         <img ref={sourceImageRef} src={orientedSourceUrl} alt="Ảnh gốc cần chỉnh bốn góc" className="block max-w-full max-h-[52vh] w-auto h-auto" draggable={false}
           style={{filter:`brightness(${scanColorDraft.brightness}%) contrast(${scanColorDraft.contrast}%) saturate(${scanColorDraft.saturation}%)`}}/>
         <svg className="absolute inset-0 w-full h-full touch-none" viewBox="0 0 1000 1000" preserveAspectRatio="none" onPointerMove={handlePointerMove} onPointerUp={e=>endCornerDrag(e.pointerId)} onPointerCancel={e=>endCornerDrag(e.pointerId)}>
           <polygon points={cornerDraft.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')} fill="rgba(226,183,75,.12)" stroke="#E2B74B" strokeWidth="5" strokeDasharray="12 6"/>
           {scanWarpDraft&&Array.from({length:scanWarpDraft.points.length/2},(_,i)=>{
             const n=scanWarpDraft.points.length/2,a=scanWarpDraft.points[i],b=scanWarpDraft.points[n+i];
             return <line key={i} x1={a.x*1000} y1={a.y*1000} x2={b.x*1000} y2={b.y*1000} stroke="#38BDF8" strokeWidth="5" strokeDasharray="10 6"/>;
           })}
           {(scanWarpDraft?.points||cornerDraft).map((p,i)=><g key={i}>
             <circle cx={p.x*1000} cy={p.y*1000} r="65" fill="transparent" onPointerDown={e=>handleDragCorner(e,i)} onLostPointerCapture={e=>endCornerDrag(e.pointerId)} />
             <circle cx={p.x*1000} cy={p.y*1000} r="28" fill="#E2B74B" stroke="#071121" strokeWidth="7" pointerEvents="none"/>
           </g>)}
         </svg>
         {dragFocus&&lensViewport&&createPortal(
          <div data-hnl-scan-loupe="true" aria-hidden="true"
           className="fixed z-[200] pointer-events-none rounded-full p-[3px] bg-[#E2B74B] shadow-2xl"
           style={{left:lensViewport.left,top:lensViewport.top}}>
           <div className="relative w-[120px] h-[120px] rounded-full overflow-hidden bg-[#071121]">
            <canvas ref={lensCanvasRef} className="block w-[120px] h-[120px]"/>
            <span className="absolute inset-x-0 top-1/2 h-px bg-[#E2B74B]/90"/>
            <span className="absolute inset-y-0 left-1/2 w-px bg-[#E2B74B]/90"/>
            <span className="absolute size-2 rounded-full border border-[#E2B74B] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"/>
           </div>
          </div>,document.body)}
       </div>}
     </div>
     {scanCompactPreview&&<div data-hnl-scan-compact-preview="true" className="md:hidden sticky top-0 z-30 rounded-xl border border-[#E2B74B]/50 bg-[#0B1729] p-2 shadow-2xl space-y-1">
      <div className="flex justify-between items-center text-[11px] gap-2"><span className="font-semibold text-[#E2B74B]">Xem trước · {showResult?'Bản scan':'Ảnh gốc'}</span>
       <button type="button" className="text-[#E2B74B] min-h-7 px-2 rounded-lg bg-[#17253D]" onClick={()=>scanMainPreviewRef.current?.scrollIntoView({behavior:'smooth',block:'start'})}>Xem lớn</button></div>
      {showResult?(scanLiveResultUrl||(!editingHasUnsavedCorners&&editing.processed)?
       <img src={scanLiveResultUrl||processedUrl} alt="Ảnh scan cập nhật khi chỉnh" className="h-[136px] w-full object-contain"/>:
       <div className="h-[100px] flex items-center justify-center text-[11px] text-[#94A3B8]" role="status">Đang cập nhật ảnh…</div>):
       <img src={orientedSourceUrl} alt="Ảnh gốc thu nhỏ khi chỉnh" className="h-[136px] w-full object-contain"
        style={{filter:`brightness(${scanColorDraft.brightness}%) contrast(${scanColorDraft.contrast}%) saturate(${scanColorDraft.saturation}%)`}}/>}
     </div>}
     <div className="flex flex-wrap gap-2 items-center justify-between"><button disabled={working} onClick={()=>void task('Đang nhận diện mép giấy…',async()=>{
       if(!editing)return;
       const found=await suggestDocumentEdges(editing.original,scanDocumentType);
       if(!validCorners(found.corners))throw Error('Không thể dựng tứ giác hợp lệ từ ảnh');
       scanDirtyDrafts.current.add(editing.id);
       setCornerDraft(found.corners);setScanWarpDraft(scanWarpDraft?initScanWarpGrid(found.corners,scanWarpDraft.points.length as 6|8|10|12,scanWarpDraft.axis):null);setShowResult(false);
       setNotice(found.confidence==='estimated'?'Đã nhận diện tứ giác; hãy xem kỹ từng góc rồi lưu.':'Độ tin cậy thấp; đã giữ khung gần toàn ảnh để tránh cắt mất góc.');
      })} className="text-xs px-3 min-h-9 rounded-lg bg-[#17253D] flex gap-1 items-center disabled:opacity-50"><ScanLine size={15}/>Nhận diện mép</button>
       <button type="button" disabled={working} onClick={()=>void task('Đang dò mép trong vùng đã chọn…',async()=>{
        if(!editing)return;
        const found=await suggestDocumentEdgesWithinRegion(editing.original,cornerDraft,scanDocumentType);
        if(!found){setNotice('Chưa đủ mép trong vùng này. Kéo bốn góc rộng thêm quanh giấy hoặc giữ ảnh gốc; không tự cắt.');return;}
        scanDirtyDrafts.current.add(editing.id);setCornerDraft(found.corners);
        setScanWarpDraft(null);setShowResult(false);
        setNotice('Đã đề xuất bốn góc trong vùng bạn chọn. Kiểm tra chữ/QR trước khi lưu.');
       })} className="text-xs px-3 min-h-9 rounded-lg bg-[#17253D] flex gap-1 items-center disabled:opacity-50"><ScanLine size={15}/>Dò trong vùng chọn</button>
       <button onClick={()=>{if(editingId)scanDirtyDrafts.current.add(editingId);setCornerDraft(emptyCorners());setScanWarpDraft(scanWarpDraft?initScanWarpGrid(emptyCorners(),scanWarpDraft.points.length as 6|8|10|12,scanWarpDraft.axis):null);setShowResult(false);}} className="text-xs px-3 min-h-9 rounded-lg bg-[#17253D] flex items-center gap-1"><RotateCcw size={15}/>Đặt lại góc</button></div>
     <details data-hnl-scan-fold-section="true" key={`fold-${editing.id}`} className="group rounded-xl border border-white/10 bg-[#101E32] p-2">
      <DisclosureSummary title="Nắn giấy bị gấp" />
      <div className="space-y-2 mt-1">
      <button type="button" disabled={working||!validCorners(cornerDraft)} onClick={()=>void autoWarpDraft()} className="min-h-10 w-full bg-[#17253D] rounded-lg px-2 text-xs disabled:opacity-40">Tự nắn chữ & đường kẻ</button>
      <div className="grid grid-cols-2 gap-2">
       <label className="text-xs">Số điểm nắn
        <select aria-label="Số điểm chỉnh nếp gấp" value={scanWarpDraft?.points.length||4}
         onChange={e=>{const count=Number(e.target.value) as 4|6|8|10|12;
          if(editingId)scanDirtyDrafts.current.add(editingId);
          setScanWarpDraft(count===4?null:initScanWarpGrid(cornerDraft,count,scanWarpDraft?.axis||'vertical'));setShowResult(false);}}
         className="mt-1 w-full min-h-10 px-2 rounded-lg bg-[#17253D] text-white">
         <option value={4}>4 điểm · giấy phẳng</option><option value={6}>6 điểm · một nếp</option>
         <option value={8}>8 điểm · hai nếp</option><option value={10}>10 điểm · ba nếp</option>
         <option value={12}>12 điểm · bốn nếp</option>
        </select>
       </label>
       <label className="text-xs">Hướng nếp gấp
        <select aria-label="Hướng nếp gấp" disabled={!scanWarpDraft} value={scanWarpDraft?.axis||'vertical'}
         onChange={e=>{if(!scanWarpDraft)return;
          if(editingId)scanDirtyDrafts.current.add(editingId);
          setScanWarpDraft(initScanWarpGrid(cornerDraft,scanWarpDraft.points.length as 6|8|10|12,e.target.value as 'vertical'|'horizontal'));setShowResult(false);}}
         className="mt-1 w-full min-h-10 px-2 rounded-lg bg-[#17253D] text-white disabled:opacity-40">
         <option value="vertical">Nếp dọc</option><option value="horizontal">Nếp ngang</option>
        </select>
       </label>
      </div>
      <details className="group/help text-[11px] text-[#94A3B8]"><DisclosureSummary title="Hướng dẫn" /><p className="mt-1">Đặt điểm xanh lên nếp gấp ở hai cạnh đối diện. Giấy gập che chữ không thể khôi phục hoàn toàn.</p></details>
      </div>
     </details>
     <details data-hnl-scan-multi-section="true" className="group rounded-xl border border-white/10 bg-[#101E32] p-2">
      <DisclosureSummary title="Tách nhiều giấy tờ" />
      <div className="space-y-2 mt-1">
      <div className="grid grid-cols-2 gap-2">
       <button type="button" disabled={working} onClick={()=>void splitCurrentPage()} className="min-h-10 bg-[#17253D] rounded-lg px-2 text-xs">Đề xuất vùng để duyệt</button>
       <button type="button" disabled={working} onClick={()=>void addManualScanRegion()} className="min-h-10 bg-[#17253D] rounded-lg px-2 text-xs">Thêm vùng bằng tay</button>
      </div>
      {scanSplitPreview?.pageId===editing.id&&<div data-hnl-scan-split-review="true" className="rounded-xl border border-[#E2B74B]/40 bg-[#0B1729] p-2 space-y-2">
       <p className="text-xs font-semibold text-[#E2B74B]">Duyệt các vùng trên ảnh gốc · chưa tách</p>
       <p className="text-[11px] text-[#CBD5E1]">Kiểm tra tất cả chữ, dấu và mã QR sát mép. Bỏ chọn vùng nhận diện nhầm; ảnh gốc không thay đổi.</p>
       <div className="relative w-fit max-w-full mx-auto bg-black rounded-lg overflow-hidden">
        <img src={orientedSourceUrl} alt="Ảnh gốc có các vùng đề xuất để xác nhận" className="block w-auto max-w-full max-h-[44vh] h-auto" draggable={false}/>
        <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1000 1000" preserveAspectRatio="none">
         {scanSplitPreview.corners.map((quad,i)=><polygon key={i} points={quad.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')}
          fill={scanSplitSelected.includes(i)?'rgba(226,183,75,.13)':'rgba(100,116,139,.12)'}
          stroke={scanSplitSelected.includes(i)?'#E2B74B':'#94A3B8'} strokeWidth="5"/>)}
        </svg>
       </div>
       <div className="grid grid-cols-2 gap-2">
        {scanSplitPreview.corners.map((_,i)=><label key={i} className="flex items-center gap-2 min-h-9 rounded-lg bg-[#17253D] px-2 text-xs">
         <input type="checkbox" aria-label={`Chọn vùng đề xuất ${i+1}`} checked={scanSplitSelected.includes(i)}
          onChange={e=>setScanSplitSelected(prev=>e.target.checked?[...prev,i]:prev.filter(x=>x!==i))}
          className="accent-[#E2B74B]"/>Vùng {i+1}
        </label>)}
       </div>
       <div className="flex gap-2">
        <button type="button" disabled={working||scanSplitSelected.length<2} onClick={()=>void confirmSplitCurrentPage()}
         className="min-h-10 flex-1 rounded-lg bg-[#E2B74B] text-[#06101E] text-xs font-semibold disabled:opacity-40">Xác nhận tách {scanSplitSelected.length} vùng</button>
        <button type="button" onClick={()=>{setScanSplitPreview(null);setScanSplitSelected([]);}}
         className="min-h-10 px-3 rounded-lg bg-[#17253D] text-xs">Hủy</button>
       </div>
      </div>}
      <p className="text-[11px] text-[#94A3B8]">Thiếu vùng? Chọn “Thêm vùng bằng tay”.</p>
      </div>
     </details>
     <details data-hnl-scan-rotate-section="true" className="group rounded-xl border border-white/10 bg-[#101E32] p-2">
       <DisclosureSummary title="Xoay / lật ảnh" />
       <div className="space-y-2 mt-1">
       <button type="button" disabled={working||!!(editing.autoProcessPending&&!scanDirtyDrafts.current.has(editing.id))}
        onClick={()=>void autoRotateTextDraft()} className="min-h-11 w-full rounded-lg bg-[#E2B74B] text-[#071121] font-semibold text-xs flex gap-2 items-center justify-center disabled:opacity-40"><RotateCw size={16}/>Tự xoay theo chữ</button>
       <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button type="button" disabled={working} onClick={()=>transformScan('ccw')} className="hnl-scan-action hnl-scan-secondary"><RotateCcw size={15}/>Trái 90°</button>
        <button type="button" disabled={working} onClick={()=>transformScan('cw')} className="hnl-scan-action hnl-scan-secondary"><RotateCw size={15}/>Phải 90°</button>
        <button type="button" disabled={working} onClick={()=>transformScan('flip-h')} className="hnl-scan-action hnl-scan-secondary"><FlipHorizontal size={15}/>Lật ngang</button>
        <button type="button" disabled={working} onClick={()=>transformScan('flip-v')} className="hnl-scan-action hnl-scan-secondary"><FlipVertical size={15}/>Lật dọc</button>
       </div>
       <p className="text-[11px] text-[#94A3B8]">Bản gốc được giữ nguyên.</p>
       </div>
     </details>
     <div className="hnl-scan-subcard space-y-2">
       <div className="flex justify-between items-center"><p className="text-xs font-semibold">Chỉnh màu ảnh scan</p><button disabled={working} onClick={()=>{if(editingId)scanDirtyDrafts.current.add(editingId);setScanColorDraft({...DEFAULT_SCAN_COLOR});setShowResult(true);}} className="text-[11px] text-[#E2B74B]">Đặt lại màu</button></div>
       {([['brightness','Độ sáng'],['contrast','Tương phản'],['saturation','Độ bão hòa']] as const).map(([key,label])=><label key={key} className="hnl-scan-range">
        <span>{label}</span><output>{scanColorDraft[key]}%</output>
        <input aria-label={label+' ảnh scan'} type="range" min="0" max="200" step="5" value={scanColorDraft[key]}
          onChange={e=>updateScanColor(key,Number(e.target.value))} className="flex-1 accent-[#E2B74B] min-w-0"/>
       </label>)}
       <label className="hnl-scan-range"><span>Tăng độ nét</span><output>{scanSharpnessLevelDraft}%</output>
        <input aria-label="Tăng độ nét ảnh scan" type="range" min="0" max="100" step="5"
         value={scanSharpnessLevelDraft} onChange={e=>{const level=Number(e.target.value);
          if(editingId)scanDirtyDrafts.current.add(editingId);
          setScanSharpnessLevelDraft(level);setScanSharpnessDraft(level===0?'off':'auto');setShowResult(true);}}
         className="min-w-0 flex-1 accent-[#E2B74B]"/></label>
       <div className="flex justify-between text-[10px] text-[#94A3B8]"><span>0 · Nét gốc</span><span>45 · Tự động</span><span>100 · Rõ chữ</span></div>
       <details className="group/help text-[11px] text-[#94A3B8]"><DisclosureSummary title="Hướng dẫn chỉnh màu" /><p className="mt-1">Ảnh xem trước dùng cùng thiết lập với bản xuất. JPEG gốc không đổi; chữ đã mất nét không thể khôi phục hoàn toàn.</p></details>
     </div>
     <label className="flex flex-col gap-1 text-xs">Độ phân giải
       <select aria-label="Chất lượng ảnh scan" value={scanQualityDraft} disabled={working}
         onChange={e=>{if(editingId)scanDirtyDrafts.current.add(editingId);setScanQualityDraft(safeScanQuality(e.target.value));setShowResult(true);}}
         className="hnl-scan-field w-full">
         <option value="standard">Tiêu chuẩn · 2200 px</option><option value="high">Nét cao · 3000 px</option>
       </select></label>
     <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2" aria-label="Bộ lọc ảnh scan">{FILTERS.map(f=><button key={f.id} disabled={working} aria-pressed={filterDraft===f.id} onClick={()=>{if(editingId)scanDirtyDrafts.current.add(editingId);setFilterDraft(f.id);if(f.id==='detail'||isScanPrintMode(f.id)){setScanSharpnessDraft('auto');setScanSharpnessLevelDraft(Math.max(65,scanSharpnessLevelDraft));}setShowResult(true);}} className={`px-2 min-h-11 rounded-lg text-xs border disabled:opacity-40 ${filterDraft===f.id?'border-[#E2B74B] text-[#E2B74B] bg-[#E2B74B]/10':'border-white/10 bg-[#14223A]'}`}>{f.name}</button>)}</div>
     {isScanPrintMode(filterDraft)&&<p className="text-[11px] text-[#AEBBD0]">Bản in có thể giảm họa tiết nhạt. Với giấy tờ bảo an, ưu tiên Màu gốc hoặc Nét chữ giữ màu; kiểm tra chữ và QR trước khi lưu.</p>}
     <button disabled={working||!validCorners(cornerDraft)||!!(scanWarpDraft&&!validScanWarp(cornerDraft,scanWarpDraft))} onClick={()=>void applyEdit()} className="hnl-scan-action hnl-scan-primary w-full rounded-xl disabled:opacity-40"><Save size={18}/>Làm phẳng & lưu bản scan</button>
   </div>}
   <div className="rounded-2xl bg-[#0D1729] border border-white/10 p-3 space-y-3">
     <h2 className="text-sm font-semibold flex items-center gap-2"><FileText size={18} className="text-[#E2B74B]"/>Xuất PDF / ảnh · {chosen.length} trang chọn</h2>
     <div className="grid grid-cols-2 gap-2"><label className="text-xs text-[#AEBBD0]">Khổ giấy
       <select value={paper} onChange={e=>setPaper(e.target.value as ScanPaper)} className="block w-full mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2"><option value="A4">A4</option><option value="A5">A5</option><option value="Letter">US Letter</option><option value="custom">Tùy chỉnh (mm)</option></select></label>
       <label className="text-xs text-[#AEBBD0]">Lề giấy (mm)
         <input type="number" min={0} max={30} value={margin} onChange={e=>setMargin(Math.min(30,Math.max(0,Number(e.target.value)||0)))} className="block w-full mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2"/></label></div>
     {paper==='custom'&&<div className="grid grid-cols-2 gap-2"><label className="text-xs">Rộng (mm)<input type="number" min={60} max={420} value={customW} onChange={e=>setCustomW(Number(e.target.value))} className="block w-full mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2"/></label>
       <label className="text-xs">Cao (mm)<input type="number" min={60} max={594} value={customH} onChange={e=>setCustomH(Number(e.target.value))} className="block w-full mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2"/></label></div>}
     <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={landscape} onChange={e=>setLandscape(e.target.checked)} className="accent-[#E2B74B]"/>Khổ giấy ngang</label>
     <label className="flex gap-2 items-start text-xs rounded-lg border border-[#E2B74B]/30 p-2 bg-[#E2B74B]/5"><input type="checkbox" checked={idCardPrintSize} onChange={e=>setIdCardPrintSize(e.target.checked)} className="accent-[#E2B74B] mt-0.5"/><span><strong>In CCCD đúng kích thước (một hoặc nhiều người)</strong></span></label>
     {!idCardPrintSize&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={twoPerPage} onChange={e=>setTwoPerPage(e.target.checked)} className="accent-[#E2B74B]"/>Hai ảnh cạnh nhau trên một trang</label>}
     {idCardPrintSize&&<IdCardPrintSettings options={idCardLayout} onChange={setIdCardLayout} width={printWidth} height={printHeight}
       marginMm={margin} pages={idPrintPages} error={idPrintError}
       images={chosen.map(p=>({name:p.name,url:p.processed?displayUrls[p.id]:undefined}))}/>}
     <label className="block text-xs text-[#AEBBD0]">Chất lượng bản in PDF
       <select aria-label="Chất lượng bản in PDF" disabled={working} value={pdfPrintMode}
         onChange={e=>setPdfPrintMode(isScanPrintMode(e.target.value)?e.target.value:'saved')}
         className="block w-full mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2">
         <option value="saved">Theo bản scan đã lưu</option><option value="print-color">In rõ – màu</option><option value="print-gray">In rõ – đen trắng</option>
       </select></label>
     {isScanPrintMode(pdfPrintMode)&&<div className="rounded-lg border border-white/10 p-2 space-y-2 text-xs">
       <p className="text-[#AEBBD0]">Chỉ áp dụng khi xuất PDF; không đổi bản scan đã lưu. Có thể giảm họa tiết nhạt.</p>
       {firstPrintPage&&!working&&<div className="space-y-2">
         <label className="block text-xs text-[#AEBBD0]">Trang xem thử
           <select aria-label="Trang xem thử" value={firstPrintPage.id} onChange={e=>{setPrintPreviewPageId(e.target.value);setPrintCompare('print');}}
            className="block w-full min-w-0 mt-1 bg-[#101E32] border border-white/15 rounded-lg h-9 px-2">
             {chosen.map((p,i)=><option key={p.id} value={p.id}>{i+1}. {p.name}</option>)}
           </select>
         </label>
         <div className="grid grid-cols-2 rounded-lg overflow-hidden border border-white/10">
           <button type="button" aria-pressed={printCompare==='saved'&&!!firstPrintPage.processed} disabled={!firstPrintPage.processed}
             onClick={()=>setPrintCompare('saved')} className={`min-h-10 text-xs disabled:opacity-40 ${printCompare==='saved'&&firstPrintPage.processed?'bg-[#E2B74B] text-[#071121] font-semibold':'bg-[#101E32]'}`}>Bản đã lưu</button>
           <button type="button" aria-pressed={printCompare==='print'||!firstPrintPage.processed} onClick={()=>setPrintCompare('print')}
             className={`min-h-10 text-xs ${printCompare==='print'||!firstPrintPage.processed?'bg-[#E2B74B] text-[#071121] font-semibold':'bg-[#101E32]'}`}>Bản in</button>
         </div>
         {printCompare==='saved'&&firstPrintPage.processed?<img src={displayUrls[firstPrintPage.id]} alt="Xem thử bản scan đã lưu" className="max-h-52 w-full mx-auto object-contain rounded bg-white"/>:
           printPreview.key===printPreviewKey&&printPreview.url?<img src={printPreview.url} alt="Xem thử bản in trang chọn" className="max-h-52 w-full mx-auto object-contain rounded bg-white"/>:
           <p role="status" className="text-[11px] text-[#AEBBD0] min-h-8">{printPreview.key===printPreviewKey&&printPreview.error||'Đang tạo bản xem trước…'}</p>}
       </div>}
       <ScanPrintControls profile={printProfile} onChange={setPrintProfile} disabled={working}/>
     </div>}
     <div className="grid grid-cols-2 gap-2"><button disabled={working||!chosen.length||!!idPrintError} onClick={()=>void exportSelected('pdf')} className="hnl-scan-action hnl-scan-primary rounded-xl disabled:opacity-40"><FileText size={18}/>Xuất PDF</button>
       <button disabled={working||!chosen.length} onClick={()=>void exportSelected('images')} className="hnl-scan-action hnl-scan-secondary rounded-xl disabled:opacity-40"><FileImage size={18}/>Lưu ảnh / ZIP</button></div>
   </div>
   <div className="rounded-2xl bg-[#0D1729] border border-white/10 p-3 space-y-3">
     <h2 className="text-sm font-semibold flex gap-2 items-center"><Folder size={18} className="text-[#E2B74B]"/>An toàn và sao lưu</h2>
     <details className="group/help text-[11px] text-[#94A3B8]"><DisclosureSummary title="Lưu ý an toàn dữ liệu" /><p className="mt-1">Dữ liệu scan lưu trong máy; hãy sao lưu ZIP trước khi xóa dữ liệu hoặc gỡ APK. Không tự gửi tài liệu lên đám mây.</p></details>
     <div className="grid grid-cols-2 gap-2"><button disabled={working||!pages.length} onClick={()=>void backupScans()} className="min-h-10 rounded-lg bg-[#17253D] flex items-center justify-center gap-2 text-xs disabled:opacity-40"><Download size={16}/>Sao lưu ZIP</button>
     <button disabled={working||!chosen.length} onClick={()=>void backupScans(true)} className="min-h-10 rounded-lg bg-[#17253D] flex items-center justify-center gap-2 text-xs disabled:opacity-40"><Download size={16}/>Sao lưu trang chọn ({chosen.length})</button>
       <button disabled={working} onClick={()=>restoreInput.current?.click()} className="min-h-10 rounded-lg bg-[#17253D] flex items-center justify-center gap-2 text-xs"><Upload size={16}/>Khôi phục ZIP</button></div>
     <input ref={restoreInput} hidden type="file" accept=".zip,application/zip" onChange={e=>{const f=e.target.files?.[0];if(f)void restoreScans(f);e.currentTarget.value='';}}/>
   </div>
   {working&&<div className="sticky bottom-2 bg-[#12253B] border border-[#E2B74B]/40 rounded-xl p-3 flex gap-2 items-center justify-between z-40"><span className="text-xs text-[#E2B74B] flex items-center gap-2"><Loader2 size={16} className="animate-spin"/>{batchProgress?'Đang xử lý '+batchProgress.done+'/'+batchProgress.total+' ảnh':'Đang xử lý…'}</span>
     {abortProcessing.current&&<button onClick={()=>abortProcessing.current?.abort()} className="text-xs text-red-300 min-h-9 px-3 rounded-lg bg-red-900/30">Hủy xử lý</button>}</div>}
 </section>;
};

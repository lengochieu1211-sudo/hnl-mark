import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  Grid3X3,
  Images,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  Share2,
  SlidersHorizontal,
  Palette,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import {
  AspectRatioMode,
  CameraLens,
  CameraMode,
  MediaItem,
  OrientationDeg,
  VideoFps,
  VideoQualityLevel,
  VideoResolution,
  VideoSettings,
  WatermarkConfig,
} from '../../types/hnl';
import { DEMO_IMAGES, DEFAULT_IMAGE_EDITS } from '../../data/mockMedia';
import { WatermarkOverlay } from '../watermark/WatermarkOverlay';
import {PhotoPreview} from '../watermark/PhotoPreview';
import { setAndroidCameraActive,readRearCameraInfo } from '../../services/deviceBridge';
import {normalRearLens,nativeWideLens,nativeWideMinimum,parseNativeRearLensInfo,rearLensOptions,photoDeviceId,confirmedPhotoDevice,applyVerifiedNativeWide,pinchLensIntent,webPhotoDimensions,requestContinuousFocus,type RearLensOption} from '../../services/cameraLenses';
import {androidWideLens,nativeWideAvailable,nativeWideDiagnostic,openNativeWide,type NativeWideSession} from '../../services/nativeWideCamera';
import { createStampedVideoCapture } from '../../services/stampedVideoCapture';
import {supportsCameraTorch,flashNeedsLight,sampleCameraLuma,setCameraTorch,type CameraFlashMode} from '../../services/cameraFlash';
import {recordingOutputEstimate} from '../../services/videoRenderDiagnostics';
import {PHOTO_FILTERS,photoFilterCss,HD_CONTROLS,resolvePhotoEnhance} from '../../services/smartErase';
import {startLivePhotoEnhance,type LiveHDSettings} from '../../services/livePhotoEnhance';
import {createTimemarkCode} from '../../services/timemarkRenderer';
import {captureStampCode} from '../../services/timemarkSerial';
import {isRenderableStamp} from '../../services/stampRenderer';
import {supportedVideoMime} from '../../services/videoFormat';
import {describeMicFailure} from '../../services/audioDiagnostics';
import {openCameraWithMicrophone,reopenVideoWithMicrophone,isLiveMicrophone} from '../../services/cameraMicCapture';
import {readDeviceGps,mediaWatermarkConfig,nearbyGpsAddress} from '../../services/watermarkLocation';
import {normalizeStampAngle,resolveStampOrientation} from '../../services/stampOrientation';
import {capturedPhotoTurn,orientCapturedCanvas} from '../../services/capturedPhotoOrientation';
import {cropCapturedCanvas,cropWebCapturedCanvas} from '../../services/cameraFrameGeometry';
import {videoCanvasFilter} from '../../services/videoFramePacer';
import {waitForWebPreviewFrame} from '../../services/webCameraResume';
import {defaultWebPreviewMode,startCompatiblePreview,type WebPreviewMode} from '../../services/webCompatiblePreview';
import {isAndroidApk} from '../../services/deviceBridge';

interface CameraApkScreenProps {
  watermarkConfig: WatermarkConfig;
  onChangeWatermarkConfig?: (patch:Partial<WatermarkConfig>)=>void;
  recentMedia: MediaItem[];
  onCloseCamera: () => void;
  onOpenLibrary: () => void;
  captureBlocked?: boolean;
  onCapturePhoto: (item: MediaItem) => Promise<void>;
  onSaveVideo: (item: MediaItem) => Promise<void>;
  onShareMedia: (item: MediaItem) => void;
  isLandscapeViewport?: boolean;
}

const ORIENTATION_CYCLE: OrientationDeg[] = [0, 90, -90, 180];
const ASPECT_CYCLE: AspectRatioMode[] = ['4:3', '16:9', '1:1', 'full'];
const cameraVideoConstraints=(lens:CameraLens,settings:VideoSettings):MediaTrackConstraints=>({
 facingMode:{ideal:lens==='rear'?'environment':'user'},
 width:{ideal:settings.resolution==='4K'?3840:settings.resolution==='1080p'?1920:1280},
 height:{ideal:settings.resolution==='4K'?2160:settings.resolution==='1080p'?1080:720},
 frameRate:{ideal:settings.fps},
});

export const CameraApkScreen: React.FC<CameraApkScreenProps> = ({
  watermarkConfig,
  onChangeWatermarkConfig,
  recentMedia,
  onCloseCamera,
  onOpenLibrary,
  captureBlocked = false,
  onCapturePhoto,
  onSaveVideo,
  onShareMedia,
  isLandscapeViewport = false,
}) => {
  const [mode, setMode] = useState<CameraMode>('photo');
  const [lens, setLens] = useState<CameraLens>('rear');
  const [rearPhotoLens,setRearPhotoLens]=useState(normalRearLens);
  const [rearLensChoices,setRearLensChoices]=useState<RearLensOption[]>([]);
  const [rearNativeMin,setRearNativeMin]=useState<number|null>(null);
  const [rearLensNotice,setRearLensNotice]=useState('');
  const [rearLensActual,setRearLensActual]=useState('');
  const [androidWide,setAndroidWide]=useState(false);
  const [wideDiagnostic,setWideDiagnostic]=useState('');
  const [systemPhotoPending,setSystemPhotoPending]=useState(false);
  const systemPhotoInput=useRef<HTMLInputElement|null>(null);
  const systemPhotoLock=useRef(false);
  const nativeWideRef=useRef<NativeWideSession|null>(null);
  const pinchSwitchedRef=useRef(false);
  const lastPinchRef=useRef(0);
  const normalRearDeviceId=useRef('');
  const effectiveRearPhotoLens=mode==='photo'&&lens==='rear'?rearPhotoLens:normalRearLens;
  const [photoFlashMode,setPhotoFlashMode]=useState<CameraFlashMode>('off');
  const [videoFlashMode,setVideoFlashMode]=useState<CameraFlashMode>('off');
  const flashMode=mode==='photo'?photoFlashMode:videoFlashMode;
  const [torchSupported,setTorchSupported]=useState(false);
  const flashTrackRef=useRef<MediaStreamTrack|null>(null);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [burstMode, setBurstMode] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>(watermarkConfig.defaultAspectRatio || '4:3');
  const [orientationDeg, setOrientationDeg] = useState<OrientationDeg>(0);
  const stampOrientationRef=useRef<OrientationDeg>(0);
  // Never derive raster rotation from the manual "rotate stamp" button.
  const autoStampOrientationRef=useRef<OrientationDeg>(0);
  const physicalPhotoAngleRef=useRef<number>(0);
  const latestGpsRef=useRef<{coordinates:string;timestamp:number}|null>(null);
  const photoCaptureLock=useRef(false);
  const [isPhotoCapturing,setIsPhotoCapturing]=useState(false);
  const [previewCode,setPreviewCode]=useState(()=>createTimemarkCode());
  const capturePreviewCode=captureStampCode(
    watermarkConfig.templateId,watermarkConfig.showPhotoCode,
    watermarkConfig.photoCodePrefix,watermarkConfig.photoCodeSeq,previewCode);

  // Video state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isRecordingStarting, setIsRecordingStarting] = useState(false);
  const startPendingRef = useRef(false);
  const recordStartedAtRef = useRef(0);
  const pausedAtRef = useRef(0);
  const pausedTotalRef = useRef(0);
  const [isPaused,setIsPaused] = useState(false);
  const stampedCaptureRef = useRef<Awaited<ReturnType<typeof createStampedVideoCapture>>|null>(null);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [showVideoQualityPopup, setShowVideoQualityPopup] = useState<boolean>(false);
  const [showPhotoQualityPopup, setShowPhotoQualityPopup] = useState(false);
  const [showCameraFilters,setShowCameraFilters]=useState(false);
  const [filterThumbnail,setFilterThumbnail]=useState('');
  const cameraFilterId=watermarkConfig.cameraPhotoFilter||'original';
  const cameraFilterStrength=watermarkConfig.cameraFilterStrength??100;
  const cameraFilterEdits={photoFilter:cameraFilterId,filterStrength:cameraFilterStrength,enhance:watermarkConfig.cameraEnhance,enhanceVersion:2 as const};
  const cameraColorFilter=photoFilterCss({...DEFAULT_IMAGE_EDITS,...cameraFilterEdits});
  const cameraHDActive=Object.values(resolvePhotoEnhance(cameraFilterEdits)).some(v=>v>0);
  const cameraFilterActive=(cameraFilterId!=='original'&&cameraFilterStrength>0)||(mode==='photo'&&cameraHDActive);
  const photoResolution:VideoResolution=watermarkConfig.photoResolution==='4K'||watermarkConfig.photoResolution==='720p'?watermarkConfig.photoResolution:'1080p';
  const photoJpegQuality=Number.isFinite(watermarkConfig.jpegQuality)?Math.min(100,Math.max(70,watermarkConfig.jpegQuality)):95;
  const [videoSettings, setVideoSettings] = useState<VideoSettings>({
    resolution: '1080p',
    fps: 30,
    quality: 'Cao',
  });
  const [lastRecordedVideo, setLastRecordedVideo] = useState<MediaItem | null>(null);
  const [showVideoReview, setShowVideoReview] = useState<boolean>(false);
  const [isReviewPlaying, setIsReviewPlaying] = useState<boolean>(false);
  const [reviewProgressPct, setReviewProgressPct] = useState<number>(0);

  // Transient pinch zoom & tap-to-focus (never permanent clutter)
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [showZoomBadge, setShowZoomBadge] = useState<boolean>(false);
  const zoomHideTimerRef = useRef<number | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const [focusPoint, setFocusPoint] = useState<{ xPct: number; yPct: number; key: number } | null>(null);
  const [exposureFactor,setExposureFactor] = useState(1);
  const [focusFeedback,setFocusFeedback] = useState('');
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<HTMLVideoElement|null>(null);
  const liveHDRef=useRef<HTMLCanvasElement|null>(null);
  const compatiblePreviewRef=useRef<HTMLCanvasElement|null>(null);
  const [webPreviewMode,setWebPreviewMode]=useState<WebPreviewMode>(()=>{
    if(isAndroidApk())return 'direct';
    try{const saved=localStorage.getItem('hnlmark-web-preview-mode');if(saved==='direct'||saved==='compatible')return saved;}catch{}
    return defaultWebPreviewMode(navigator.userAgent,navigator.platform,navigator.maxTouchPoints);
  });
  const [compatiblePreviewFailed,setCompatiblePreviewFailed]=useState(false);
  const webPreviewSettings=useRef({zoom:zoomLevel,front:lens==='front'});
  webPreviewSettings.current={zoom:zoomLevel,front:lens==='front'};
  const chooseWebPreview=(mode:WebPreviewMode)=>{
    setWebPreviewMode(mode);setCompatiblePreviewFailed(false);
    try{localStorage.setItem('hnlmark-web-preview-mode',mode);}catch{}
  };
  const [liveHDUnavailable,setLiveHDUnavailable]=useState(false);
  const [cameraEffectTab,setCameraEffectTab]=useState<'color'|'beauty'|'hd'>('color');
  const streamRef = useRef<MediaStream|null>(null);
  const audioStreamRef = useRef<MediaStream|null>(null);
  const recorderRef = useRef<MediaRecorder|null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [cameraError,setCameraError] = useState<string>('');
  const [cameraReady,setCameraReady] = useState(false);
  const [continuousFocus,setContinuousFocus]=useState(false);
  const [webRecovering,setWebRecovering]=useState(false);
  const lastWebViewport=useRef(isLandscapeViewport);
  const pendingWebRotation=useRef(false);
  const captureBusy=isPhotoCapturing||systemPhotoPending||isRecordingStarting||isFinalizing;
  const cameraControlsLocked=captureBusy||isRecording;
  useEffect(()=>{stampedCaptureRef.current?.updateView(zoomLevel,exposureFactor);},[zoomLevel,exposureFactor]);
  const liveHDSettings=useRef<LiveHDSettings>({edits:resolvePhotoEnhance(cameraFilterEdits),exposure:exposureFactor,zoom:zoomLevel});
  liveHDSettings.current={edits:resolvePhotoEnhance(cameraFilterEdits),exposure:exposureFactor,zoom:zoomLevel};
  useEffect(()=>{
    setCompatiblePreviewFailed(false);
    const video=liveRef.current,canvas=compatiblePreviewRef.current,frame=previewRef.current;
    if(isAndroidApk()||mode!=='photo'||webPreviewMode!=='compatible'||!cameraReady||webRecovering||!video||!canvas||!frame)return;
    return startCompatiblePreview(video,canvas,frame,()=>webPreviewSettings.current,()=>setCompatiblePreviewFailed(true));
  },[mode,webPreviewMode,cameraReady,webRecovering,lens]);
  // Use the same six-control pixel algorithm as still export, at bounded preview resolution.
  // Do not touch the recording stream, raw capture, stamp, or device camera constraints.
  useEffect(()=>{
    setLiveHDUnavailable(false);
    const canvas=liveHDRef.current,live=liveRef.current;
    // WebKit's 720px software HD surface can be scaled over the full camera
    // and appear noisy/soft even when stored photos are sharp. Keep raw video
    // at its actual resolution on web, while preserving all saved HD edits.
    if(!isAndroidApk()||!canvas||!live||!cameraReady||mode!=='photo'||!cameraHDActive||isPhotoCapturing)return;
    return startLivePhotoEnhance(live,canvas,()=>liveHDSettings.current,()=>setLiveHDUnavailable(true));
  },[cameraReady,mode,cameraHDActive,lens,isPhotoCapturing]);
  // Capture one tiny, unfiltered camera frame for all filter swatches. No extra stream.
  useEffect(()=>{
    if(!showCameraFilters||!cameraReady||cameraControlsLocked){setFilterThumbnail('');return;}
    const refresh=()=>{
      const live=liveRef.current;if(!live||live.readyState<2||!live.videoWidth||!live.videoHeight)return;
      try{
        const canvas=document.createElement('canvas');canvas.width=120;canvas.height=90;
        const ctx=canvas.getContext('2d');if(!ctx)return;
        const scale=Math.min(live.videoWidth/120,live.videoHeight/90);
        const w=120*scale,h=90*scale;
        if(lens==='front'){ctx.translate(120,0);ctx.scale(-1,1);}
        ctx.filter=`brightness(${exposureFactor})`;
        ctx.drawImage(live,(live.videoWidth-w)/2,(live.videoHeight-h)/2,w,h,0,0,120,90);
        setFilterThumbnail(canvas.toDataURL('image/jpeg',.76));
      }catch{setFilterThumbnail('');}
    };
    refresh();const timer=window.setInterval(refresh,1200);
    return ()=>{window.clearInterval(timer);};
  },[showCameraFilters,cameraReady,lens,exposureFactor,cameraControlsLocked]);
  const [cameraRetryKey,setCameraRetryKey] = useState(0);
  const [audioUnavailable,setAudioUnavailable] = useState(false);
  const [allowSilentRecording,setAllowSilentRecording]=useState(false);
  const [audioIssue,setAudioIssue]=useState('');
  const [microphoneReady,setMicrophoneReady]=useState(false);
  useEffect(()=>{
    const apply=(data?:{angle?:number;displayAngle?:number})=>{
      const {angle,displayAngle}=data||{};
      if(typeof angle!=='number')return;
      physicalPhotoAngleRef.current=angle;
      // OEL physical angle is CLOCKWISE, Android display rotation is CCW.
      // Never use viewport aspect ratio as a proxy for rotation lock state.
      const screen=typeof displayAngle==='number'?displayAngle:
        (typeof window.screen.orientation?.angle==='number'?window.screen.orientation.angle:0);
      const target=resolveStampOrientation(angle,screen);
      autoStampOrientationRef.current=target;
      stampOrientationRef.current=target;setOrientationDeg(target);
    };
    const changed=(ev:Event)=>apply((ev as CustomEvent<{angle:number;displayAngle?:number}>).detail);
    window.addEventListener('hnl-studio:orientation',changed);
    // Native onPageFinished may fire before the React Camera screen mounts.
    apply((window as typeof window & {__hnlNativeOrientation?:{angle:number;displayAngle:number}}).__hnlNativeOrientation);
    return ()=>window.removeEventListener('hnl-studio:orientation',changed);
  },[]);
  useEffect(()=>{
    let closed=false;let startingStream:MediaStream|null=null;setCameraReady(false);setContinuousFocus(false);setCameraError('');setAudioUnavailable(false);setMicrophoneReady(false);setTorchSupported(false);setRearLensActual('');
    const start=async()=>{
      if(systemPhotoPending)return;
      try{
        if(effectiveRearPhotoLens===androidWideLens){
          // Previous WebView track is stopped by effect cleanup; release HAL ownership.
          await new Promise(resolve=>setTimeout(resolve,250));
          if(closed)return;
          const wide=await openNativeWide(photoResolution==='4K'?3840:photoResolution==='720p'?1280:1920,()=>closed,()=>{
            if(!closed){setRearLensNotice('Camera2 đã ngắt; trở về camera thường.');triggerTransientToast('Đã trở về camera thường.');setRearPhotoLens(normalRearLens);}
          });
          if(closed){wide.stop();return;}
          nativeWideRef.current=wide;startingStream=wide.stream;streamRef.current=wide.stream;
          if(liveRef.current){liveRef.current.srcObject=wide.stream;let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([liveRef.current.play(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Khung ngắm Camera2 quá thời gian')),6500);})]);}finally{if(timer!==undefined)clearTimeout(timer);}}
          if(closed){wide.stop();return;}
          setRearLensActual(wide.label);setTorchSupported(false);setCameraReady(true);setAndroidCameraActive(true);return;
        }
        if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera WebView không khả dụng trên thiết bị này.');
        const video=cameraVideoConstraints(lens,mode==='photo'?{...videoSettings,resolution:photoResolution,fps:30}:videoSettings);
        if(mode==='photo'&&!isAndroidApk()){
          const edge=photoResolution==='4K'?3840:photoResolution==='720p'?1280:1920;
          Object.assign(video,webPhotoDimensions(edge,!isLandscapeViewport));
        }
        const exactPhotoDevice=photoDeviceId(effectiveRearPhotoLens);
        if(exactPhotoDevice){delete video.facingMode;video.deviceId={exact:exactPhotoDevice};}
        // Open camera independently from the microphone. A failed Android audio source
        // must never take away the camera preview or make VIDEO mode a black screen.
        // VIDEO: ask Android for camera + microphone together, not two WebView
        // capture sessions competing for the same hardware during recording.
        // PHOTO stays camera-only. A mic failure falls back to video preview.
        const opened=mode==='video'
          ?await openCameraWithMicrophone(navigator.mediaDevices,video)
          :{stream:await navigator.mediaDevices.getUserMedia({video,audio:false}),hasLiveMicrophone:false,microphoneStream:undefined};
        const stream=opened.stream;startingStream=stream;
        if(closed){stream.getTracks().forEach(t=>t.stop());opened.microphoneStream?.getTracks().forEach(t=>t.stop());return;}
        const track=stream.getVideoTracks()[0];
        if(mode==='photo'&&lens==='rear'){
          try{
            if(exactPhotoDevice&&!confirmedPhotoDevice(track,exactPhotoDevice))throw Error('Không xác nhận được ống kính sau đã chọn.');
            if(effectiveRearPhotoLens===nativeWideLens){
              if(!track)throw Error('Không có camera.');
              const actual=await applyVerifiedNativeWide(track);
              if(!closed)setRearLensActual('Góc rộng '+Number(actual.toFixed(2))+'×');
            }else if(exactPhotoDevice&&!closed){
              setRearLensActual('Đã mở ống kính sau được chọn');
            }
            if(effectiveRearPhotoLens===normalRearLens&&track){
              normalRearDeviceId.current=track.getSettings().deviceId||'';
              setRearNativeMin(nativeWideMinimum(track));
              setAndroidWide(nativeWideAvailable());setWideDiagnostic(nativeWideDiagnostic());
            }
          }catch(error){stream.getTracks().forEach(t=>t.stop());throw error;}
        }
        if(closed){stream.getTracks().forEach(t=>t.stop());opened.microphoneStream?.getTracks().forEach(t=>t.stop());return;}
        streamRef.current=stream;
        audioStreamRef.current=opened.microphoneStream||null;
        if(mode==='video'){
          const track=(opened.microphoneStream||stream).getAudioTracks().find(t=>t.readyState==='live'&&t.enabled);
          const healthy=opened.hasLiveMicrophone&&!!track&&!track.muted;
          setMicrophoneReady(healthy);
          setAudioUnavailable(!healthy);
          setAudioIssue(track?.muted?'Micro đang bị Android tắt hoặc tạm ngắt nguồn âm thanh.':opened.microphoneError?describeMicFailure(opened.microphoneError):'');
        }else{setMicrophoneReady(false);setAudioIssue('');}
        if(liveRef.current){
          const preview=liveRef.current;preview.srcObject=stream;
          // Safari may resolve play before the first decoded frame. Do not accept
          // a zero-dimension or stalled frame as a successful camera session.
          await preview.play();
          const deadline=Date.now()+6500;
          while(!closed&&(preview.readyState<2||!preview.videoWidth||!preview.videoHeight)){
            if(Date.now()>deadline)throw Error('Camera chưa trả khung hình. Thử mở lại camera.');
            await new Promise(resolve=>setTimeout(resolve,80));
          }
        }
        if(closed)return;
        setTorchSupported(supportsCameraTorch(stream.getVideoTracks()[0]));
        if(mode==='photo'&&!isAndroidApk()&&lens==='rear'){
          void requestContinuousFocus(track).then(ok=>{if(!closed)setContinuousFocus(ok);});
        }
        setCameraReady(true);setAndroidCameraActive(true);
        if(mode==='photo'&&lens==='rear'&&navigator.mediaDevices.enumerateDevices){
          void navigator.mediaDevices.enumerateDevices().then(devices=>{
            if(!closed)setRearLensChoices(rearLensOptions(devices,normalRearDeviceId.current,parseNativeRearLensInfo(readRearCameraInfo())));
          }).catch(()=>{if(!closed&&effectiveRearPhotoLens===normalRearLens)setRearLensChoices([]);});
        }
      }catch(e){if(!closed){
        if(effectiveRearPhotoLens!==normalRearLens){
          setRearLensNotice('Không mở được ống kính đã chọn; trở về camera thường. '+(effectiveRearPhotoLens===androidWideLens?String(e instanceof Error?e.message:e).slice(0,120)+' · '+nativeWideDiagnostic():''));
          triggerTransientToast('Không mở được ống kính; trở về camera thường.');
          setRearPhotoLens(normalRearLens);
          setRearLensActual('');
        }else {startingStream?.getTracks().forEach(t=>t.stop());audioStreamRef.current?.getTracks().forEach(t=>t.stop());setCameraError(e instanceof Error?e.message:String(e));}
      }}
    };
    start();
    return ()=>{closed=true;
      nativeWideRef.current?.stop();nativeWideRef.current=null;
      startingStream?.getTracks().forEach(t=>t.stop());
      try{if(recorderRef.current&&recorderRef.current.state!=='inactive')recorderRef.current.stop();}catch{}
      streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;
      audioStreamRef.current?.getTracks().forEach(t=>t.stop());audioStreamRef.current=null;
      setAndroidCameraActive(false);
    };
    // Resolution change requires reopening camera; never modify a stream in use for recording.
  },[lens,mode,mode==='photo'?photoResolution:videoSettings.resolution,mode==='photo'?30:videoSettings.fps,cameraRetryKey,effectiveRearPhotoLens,systemPhotoPending]);

  // Safari can briefly mute/freeze a live track after a display rotation.
  // Resume the same session first, then open it once if no real frame arrives.
  // No rotation-triggered camera restart in Android or while creating media.
  useEffect(()=>{
    if(lastWebViewport.current!==isLandscapeViewport){
      lastWebViewport.current=isLandscapeViewport;
      pendingWebRotation.current=true;
    }
    if(isAndroidApk()||mode!=='photo'){pendingWebRotation.current=false;return;}
    if(!pendingWebRotation.current||!cameraReady||cameraControlsLocked||!liveRef.current)return;
    pendingWebRotation.current=false;
    const controller=new AbortController(),preview=liveRef.current;
    setWebRecovering(true);
    void waitForWebPreviewFrame(preview,controller.signal).then(ok=>{
      if(controller.signal.aborted)return;
      setWebRecovering(false);
      if(!ok){setCameraReady(false);setCameraRetryKey(key=>key+1);}
    });
    return()=>{controller.abort();setWebRecovering(false);};
  },[isLandscapeViewport,mode,cameraReady,cameraControlsLocked]);



  // GPS is prefetched ONLY when the user opted in. It must never delay the shutter.
  useEffect(()=>{
    if(watermarkConfig.locationSource!=='device'){
      latestGpsRef.current=null;return;
    }
    let alive=true;
    const refresh=()=>{void readDeviceGps(4000).then(coordinates=>{
      if(alive)latestGpsRef.current={coordinates,timestamp:Date.now()};
    }).catch(()=>{/* Retain a recent fix; do not block taking a photo. */});};
    refresh();
    const timer=window.setInterval(refresh,15000);
    return ()=>{alive=false;window.clearInterval(timer);};
  },[watermarkConfig.locationSource]);

  // A hardware Back/close during recording or commit must not silently lose video.
  useEffect(()=>{(window as any).__hnlStudioRecording=isRecording||isRecordingStarting||isFinalizing||isPhotoCapturing;
    return ()=>{(window as any).__hnlStudioRecording=false};},[isRecording,isRecordingStarting,isFinalizing,isPhotoCapturing]);
  // Stop and preserve what was recorded when the app becomes hidden/locked.
  useEffect(()=>{const hide=()=>{if(document.hidden&&recorderRef.current&&recorderRef.current.state!=='inactive')recorderRef.current.stop();};
    document.addEventListener('visibilitychange',hide);
    return ()=>document.removeEventListener('visibilitychange',hide);},[]);
  // Recording timer
  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      if(!pausedAtRef.current)setRecordSeconds(Math.floor((Date.now()-recordStartedAtRef.current-pausedTotalRef.current)/1000));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRecording]);

  const triggerTransientToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2000);
  };

  const triggerZoomUpdate = (nextZoom: number) => {
    if(captureBusy)return;
    const clamped = Math.min(5, Math.max(1, Number(nextZoom.toFixed(2))));
    setZoomLevel(clamped);
    setShowZoomBadge(true);
    if (zoomHideTimerRef.current) window.clearTimeout(zoomHideTimerRef.current);
    zoomHideTimerRef.current = window.setTimeout(() => {
      setShowZoomBadge(false);
    }, 1250);
  };

  // Pinch-to-zoom handlers
  const getTouchDistance = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = getTouchDistance(e.touches);
      pinchStartZoomRef.current = zoomLevel;
      pinchSwitchedRef.current=false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = getTouchDistance(e.touches);
      const ratio = dist / pinchStartDistRef.current;
      if(!cameraReady||captureBusy||pinchSwitchedRef.current)return;
      if(mode==='photo'&&lens==='rear'){
        const isWide=rearPhotoLens===nativeWideLens||rearPhotoLens===androidWideLens||rearLensChoices.some(o=>o.value===rearPhotoLens&&o.wide);
        const wideChoice=rearNativeMin!==null?nativeWideLens:rearLensChoices.find(o=>o.wide)?.value||(androidWide?androidWideLens:null);
        const intent=pinchLensIntent(pinchStartZoomRef.current,ratio,isWide,wideChoice,false);
        if(intent.switchTo){
          pinchSwitchedRef.current=true;lastPinchRef.current=Date.now();setRearLensNotice('');
          setZoomLevel(1);setShowZoomBadge(false);setRearPhotoLens(intent.switchTo);return;
        }
        if(intent.unavailable){pinchSwitchedRef.current=true;triggerTransientToast('Góc rộng chưa khả dụng.');return;}
        triggerZoomUpdate(intent.zoom);return;
      }
      triggerZoomUpdate(pinchStartZoomRef.current * ratio);
    }
  };

  const handleTouchEnd = () => {
    if(pinchStartDistRef.current)lastPinchRef.current=Date.now();
    pinchStartDistRef.current = null;pinchSwitchedRef.current=false;
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    // Allow wheel zoom inside viewfinder for desktop preview verification
    const delta = e.deltaY < 0 ? 0.18 : -0.18;
    triggerZoomUpdate(zoomLevel + delta);
  };

  // Tap-to-meter and focus: request actual track constraints when provided by WebView.
  // Software metering is used only as a labeled fallback; it affects previews AND exports.
  const handlePreviewTap = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (captureBusy||!previewRef.current || !liveRef.current) return;
    if (showVideoQualityPopup || showPhotoQualityPopup || showCameraFilters) { setShowVideoQualityPopup(false); setShowPhotoQualityPopup(false); setShowCameraFilters(false); return; }
    if(pinchStartDistRef.current||Date.now()-lastPinchRef.current<400)return;
    const rect=previewRef.current.getBoundingClientRect();
    const x=Math.min(.90,Math.max(.10,(e.clientX-rect.left)/rect.width));
    const y=Math.min(.90,Math.max(.10,(e.clientY-rect.top)/rect.height));
    setFocusPoint({xPct:x*100,yPct:y*100,key:Date.now()});
    const track=streamRef.current?.getVideoTracks()[0];
    let hardwareFocused=false;
    if(track && typeof track.getCapabilities==='function'){
      const caps=track.getCapabilities() as MediaTrackCapabilities & {focusMode?:string[];exposureMode?:string[];pointsOfInterest?:unknown};
      const changes:Record<string,unknown>={};
      if(caps.focusMode?.includes('single-shot'))changes.focusMode='single-shot';
      else if(caps.focusMode?.includes('continuous'))changes.focusMode='continuous';
      if(caps.pointsOfInterest!==undefined)changes.pointsOfInterest=[{x,y}];
      if(caps.exposureMode?.includes('continuous'))changes.exposureMode='continuous';
      if(Object.keys(changes).length){
        try { await track.applyConstraints({advanced:[changes as MediaTrackConstraintSet]}); hardwareFocused=true; }
        catch { /* WebView may advertise but reject camera constraints. */ }
      }
    }
    // Spot metering of the clicked camera region: predictable visual fallback on MIUI.
    // No claim of sensor autofocus/exposure adjustment when the hardware API rejects it.
    try{
      const sample=document.createElement('canvas');sample.width=64;sample.height=64;
      const ctx=sample.getContext('2d',{willReadFrequently:true});
      if(ctx){
        ctx.drawImage(liveRef.current,0,0,64,64);
        const sx=Math.min(56,Math.max(0,Math.round(x*64)-4));
        const sy=Math.min(56,Math.max(0,Math.round(y*64)-4));
        const pixels=ctx.getImageData(sx,sy,8,8).data;
        let sum=0;for(let i=0;i<pixels.length;i+=4)sum+=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
        const average=sum/64;
        setExposureFactor(Math.max(.72,Math.min(1.5,128/Math.max(40,average))));
      }
    }catch{ /* Preserve preview if this WebView blocks pixel reading. */ }
    setFocusFeedback(hardwareFocused?'Đã gửi yêu cầu lấy nét':'Bù sáng tại điểm chạm (lấy nét tự động)');
    const focusKey=Date.now();
    window.setTimeout(()=>setFocusPoint(current=>current&&current.key<=focusKey?null:current),5500);
  };

  const togglePause = () => {
    const recorder=recorderRef.current;
    if(!recorder || !isRecording)return;
    if(recorder.state==='recording' && typeof recorder.pause==='function'){
      try{recorder.pause();stampedCaptureRef.current?.setPaused(true);pausedAtRef.current=Date.now();setIsPaused(true);}catch(e){triggerTransientToast('Không thể tạm dừng: '+String(e));}
    }else if(recorder.state==='paused' && typeof recorder.resume==='function'){
      try{recorder.resume();stampedCaptureRef.current?.setPaused(false);pausedTotalRef.current+=Date.now()-pausedAtRef.current;pausedAtRef.current=0;setIsPaused(false);}
      catch(e){triggerTransientToast('Không thể quay tiếp: '+String(e));}
    }
  };

  const handleCycleOrientation = () => {
    if(cameraControlsLocked)return;
    const idx = ORIENTATION_CYCLE.indexOf(orientationDeg);
    const next = ORIENTATION_CYCLE[(idx + 1) % ORIENTATION_CYCLE.length];
    stampOrientationRef.current=next;setOrientationDeg(next);
    const label = next === 0 ? '0° (Dọc chuẩn)' : next === 90 ? '90° (Ngang phải)' : next === -90 ? '-90° (Ngang trái)' : '180° (Đảo ngược)';
    triggerTransientToast(`Hướng dấu & khung: ${label}`);
  };

  const handleCycleAspect = () => {
    if(cameraControlsLocked)return;
    const idx = ASPECT_CYCLE.indexOf(aspectRatio);
    const next = ASPECT_CYCLE[(idx + 1) % ASPECT_CYCLE.length];
    setAspectRatio(next);
  };

  const activeSceneUrl =
    lens === 'rear' ? DEMO_IMAGES.rearConstruction : DEMO_IMAGES.frontEngineer;

  const releaseFlash=async()=>{
    const track=flashTrackRef.current;flashTrackRef.current=null;
    if(track&&(track.readyState!=='live'||!await setCameraTorch(track,false))){
      // A rejected off constraint must not leave an illuminated camera running.
      track.stop();if(streamRef.current?.getVideoTracks().includes(track))setCameraRetryKey(k=>k+1);
    }
  };
  const prepareFlash=async(live:HTMLVideoElement,track?:MediaStreamTrack)=>{
    if(flashMode==='off')return;
    if(!supportsCameraTorch(track)||!track){if(flashMode==='on')triggerTransientToast('Camera không hỗ trợ điều khiển đèn LED.');return;}
    const luma=flashMode==='auto'?sampleCameraLuma(live):null;
    if(!flashNeedsLight(flashMode,luma))return;
    flashTrackRef.current=track;
    if(!await setCameraTorch(track,true)){
      await releaseFlash();triggerTransientToast('Không xác nhận được đèn LED; tiếp tục nếu camera sẵn sàng.');return;
    }
    await new Promise(resolve=>window.setTimeout(resolve,250));
  };
  // The OEM camera is a separate real capture path, not a simulated <1× zoom.
  // Android may hide auxiliary lenses from third-party apps. Let the user
  // select the lens in their own camera UI, then apply the normal HNL stamp.
  const finishSystemPhoto=()=>{
    systemPhotoLock.current=false;photoCaptureLock.current=false;
    setSystemPhotoPending(false);setIsPhotoCapturing(false);
  };
  useEffect(()=>{
    const input=systemPhotoInput.current;
    const cancelled=()=>{if(systemPhotoLock.current)finishSystemPhoto();};
    input?.addEventListener('cancel',cancelled);
    return ()=>input?.removeEventListener('cancel',cancelled);
  },[]);
  const startSystemPhoto=()=>{
    const picker=systemPhotoInput.current;
    if(!picker||!isAndroidApk()||mode!=='photo'||lens!=='rear'||captureBlocked||photoCaptureLock.current||cameraControlsLocked)return;
    systemPhotoLock.current=true;photoCaptureLock.current=true;
    setSystemPhotoPending(true);setShowPhotoQualityPopup(false);setShowCameraFilters(false);setCameraReady(false);setRearLensNotice('');setRearPhotoLens(normalRearLens);setZoomLevel(1);
    nativeWideRef.current?.stop();nativeWideRef.current=null;
    streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;
    if(liveRef.current)liveRef.current.srcObject=null;
    try{picker.value='';picker.click();}catch(error){finishSystemPhoto();triggerTransientToast('Không mở được Camera gốc: '+String(error));}
  };
  const receiveSystemPhoto=async(file:File|undefined)=>{
    if(!systemPhotoLock.current)return;
    setIsPhotoCapturing(true);
    let image:ImageBitmap|undefined;
    try{
      if(!file)return;
      if(!file.size||file.size>80*1024*1024)throw Error('Ảnh camera gốc trống hoặc quá lớn.');
      image=await createImageBitmap(file,{imageOrientation:'from-image'});
      const edge=photoResolution==='4K'?3840:photoResolution==='720p'?1280:1920;
      const scale=Math.min(1,edge/Math.max(image.width,image.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không khởi tạo được Canvas');
      // The OEM app already applied its own exposure/orientation; do not
      // crop for HNL zoom or rotate the raster a second time.
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const output=cropCapturedCanvas(canvas,aspectRatio);
      const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(Error('Không xuất được ảnh')),'image/jpeg',photoJpegQuality/100));
      const fix=latestGpsRef.current;
      const shotGps=watermarkConfig.locationSource==='device'&&fix&&Date.now()-fix.timestamp<30000?fix.coordinates:undefined;
      const shotAddress=watermarkConfig.locationSource==='device'
        ?nearbyGpsAddress(watermarkConfig.coordinates,shotGps||'',watermarkConfig.locationText)
        :watermarkConfig.locationSource==='manual'?watermarkConfig.locationText:'';
      const at=new Date();
      const item:MediaItem={timemarkCode:previewCode,id:`cam-oem-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        title:`Ảnh HNL ${at.toLocaleString('vi-VN')}`,kind:'photo',origin:'newly-picked',url:URL.createObjectURL(blob),rawBlob:blob,
        createdAt:at.toISOString(),resolutionLabel:`${output.width} × ${output.height}`,
        sizeLabel:`${(blob.size/1048576).toFixed(1)} MB`,location:shotAddress,
        coordinates:watermarkConfig.locationSource==='device'?(shotGps||''):watermarkConfig.locationSource==='manual'?watermarkConfig.coordinates:'',
        photoCode:capturePreviewCode,customNote:watermarkConfig.customNote,templateId:watermarkConfig.templateId,
        orientationDeg:0,captureWatermark:mediaWatermarkConfig({...watermarkConfig,dateTimeIso:at.toISOString(),autoTime:false,locationText:shotAddress,coordinates:watermarkConfig.locationSource==='device'?(shotGps||''):watermarkConfig.coordinates},{location:shotAddress,coordinates:shotGps||''}),edits:{...DEFAULT_IMAGE_EDITS,...cameraFilterEdits}};
      await onCapturePhoto(item);setPreviewCode(createTimemarkCode());
    }catch(error){triggerTransientToast('Ảnh từ Camera gốc chưa được lưu: '+String(error));}
    finally{image?.close();finishSystemPhoto();}
  };
  const handleShutterPress = async () => {
    if(captureBlocked)return; // Do not allocate another capture behind the recovery dialog.
    if(webRecovering)return;
    const live=liveRef.current;
    if(!cameraReady||!live||live.readyState<2){triggerTransientToast('Camera chưa sẵn sàng; kiểm tra quyền truy cập.');return;}
    if(mode==='photo'){
      if(photoCaptureLock.current)return;
      photoCaptureLock.current=true;setIsPhotoCapturing(true);setShowPhotoQualityPopup(false);setShowCameraFilters(false);
      // Lock the visible orientation at shutter press, including burst frames.
      const shotLandscape=isLandscapeViewport;
      const shotBounds=previewRef.current?.getBoundingClientRect();
      const shotVisibleAspect=shotBounds&&shotBounds.height>0?shotBounds.width/shotBounds.height:(shotLandscape?4/3:3/4);
      try{
      const count=burstMode?3:1;
      if(flashMode!=='off'&&!nativeWideRef.current)await prepareFlash(live,streamRef.current?.getVideoTracks()[0]);
      if(flashMode!=='off'&&nativeWideRef.current)triggerTransientToast('Đèn flash chưa hỗ trợ ở camera góc rộng Camera2.');
      // With flash off, capture the actual frame without waiting for a lamp.
      if(!streamRef.current?.getVideoTracks().some(t=>t.readyState==='live'))throw Error('Camera đã ngắt; vui lòng thử lại.');
      const fix=latestGpsRef.current;
      const shotGps=watermarkConfig.locationSource==='device'&&fix&&Date.now()-fix.timestamp<30000?fix.coordinates:undefined;
      // A GPS-resolved address belongs to the same place, never to a new fix
      // far away or a different photo. No reverse-geocode network call on shutter.
      const shotAddress=watermarkConfig.locationSource==='device'
        ?nearbyGpsAddress(watermarkConfig.coordinates,shotGps||'',watermarkConfig.locationText)
        :watermarkConfig.locationSource==='manual'?watermarkConfig.locationText:'';
      setShutterFlash(true);window.setTimeout(()=>setShutterFlash(false),160);
      for(let i=0;i<count;i++){
        const nativeShot=nativeWideRef.current?await nativeWideRef.current.capture(photoJpegQuality):null;
        const source=nativeShot||live;
        const canvas=document.createElement('canvas');canvas.width=nativeShot?.width||live.videoWidth;canvas.height=nativeShot?.height||live.videoHeight;
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không khởi tạo được Canvas');
        if(lens==='front'){ctx.translate(canvas.width,0);ctx.scale(-1,1);}
        const w=canvas.width/zoomLevel,h=canvas.height/zoomLevel;
        ctx.filter=`brightness(${exposureFactor})`;
        ctx.drawImage(source,(canvas.width-w)/2,(canvas.height-h)/2,w,h,0,0,canvas.width,canvas.height);
        ctx.filter='none';
        if(i===count-1&&flashTrackRef.current)await releaseFlash();
        // The preview watermark already rotates correctly. Rotate the actual
        // image pixels when the camera track raster has the wrong portrait/
        // landscape shape for the physical handset. No EXIF-only workaround.
        const quarter=isAndroidApk()?capturedPhotoTurn(canvas.width,canvas.height,
          physicalPhotoAngleRef.current,autoStampOrientationRef.current):0;
        const output=isAndroidApk()?cropCapturedCanvas(orientCapturedCanvas(canvas,quarter),aspectRatio)
          :cropWebCapturedCanvas(canvas,aspectRatio,shotLandscape,shotVisibleAspect);
        const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(Error('Không xuất được ảnh')),'image/jpeg',photoJpegQuality/100));
        const timemarkCode=i===0?previewCode:createTimemarkCode();
        const at=new Date();const item:MediaItem={timemarkCode,id:`cam-${Date.now()}-${i}-${Math.random().toString(36).slice(2,7)}`,
          title:`Ảnh HNL ${at.toLocaleString('vi-VN')}`,kind:'photo',origin:'newly-picked',url:URL.createObjectURL(blob),rawBlob:blob,
          createdAt:at.toISOString(),resolutionLabel:`${output.width} × ${output.height}`,
          sizeLabel:`${(blob.size/1048576).toFixed(1)} MB`,location:shotAddress,
          coordinates:watermarkConfig.locationSource==='device'?(shotGps||''):watermarkConfig.locationSource==='manual'?watermarkConfig.coordinates:'',photoCode:i===0?capturePreviewCode:captureStampCode(
            watermarkConfig.templateId,watermarkConfig.showPhotoCode,
            watermarkConfig.photoCodePrefix,watermarkConfig.photoCodeSeq+i,timemarkCode),
          customNote:watermarkConfig.customNote,templateId:watermarkConfig.templateId,
          orientationDeg:0, captureWatermark:mediaWatermarkConfig({...watermarkConfig,photoCodeSeq:watermarkConfig.photoCodeSeq+i,dateTimeIso:at.toISOString(),autoTime:false,locationText:shotAddress,coordinates:watermarkConfig.locationSource==='device'?(shotGps||''):watermarkConfig.coordinates},{location:shotAddress,coordinates:shotGps||''}),edits:{...DEFAULT_IMAGE_EDITS,...cameraFilterEdits}};
        await onCapturePhoto(item);
        setPreviewCode(createTimemarkCode());
        if(i<count-1)await new Promise(resolve=>window.setTimeout(resolve,230));
      }
      // Quiet success: only the camera shutter flash and updated thumbnail signal a saved photo.
      }catch(error){triggerTransientToast('Chụp hoặc lưu ảnh chưa hoàn tất: '+String(error));}
      finally{if(flashTrackRef.current)await releaseFlash();photoCaptureLock.current=false;setIsPhotoCapturing(false);}
      return;
    }
    if(isFinalizing||isRecordingStarting||startPendingRef.current)return;
    if(!isRecording){
      startPendingRef.current=true;setIsRecordingStarting(true);setShowCameraFilters(false);setShowVideoQualityPopup(false);
      try{
      let stream=streamRef.current;if(!stream||!stream.active)throw Error('Camera chưa sẵn sàng');
      if(typeof MediaRecorder==='undefined')throw Error('WebView không hỗ trợ MediaRecorder');
      if(!isLiveMicrophone(stream)&&!isLiveMicrophone(audioStreamRef.current)){
        // LAST CHANCE: release the camera-only session before requesting mic.
        // Re-requesting audio-only while a video-only WebView track owns MIUI
        // failed even when Android RECORD_AUDIO was granted.
        live.srcObject=null;
        const recovered=await reopenVideoWithMicrophone(
          navigator.mediaDevices,cameraVideoConstraints(lens,videoSettings),stream);
        stream=recovered.stream;
        streamRef.current=stream;
        audioStreamRef.current=recovered.microphoneStream||null;
        live.srcObject=stream;
        await live.play().catch(()=>{});
        if(!recovered.hasLiveMicrophone){
          const message=describeMicFailure(recovered.microphoneError);
          setMicrophoneReady(false);setAudioUnavailable(true);setAudioIssue(message);
          if(!allowSilentRecording)throw Error(message+' Không ghi video câm. Kiểm tra quyền Micro trong Android, rồi bấm Thử lại micro.');
        }
      }
      if(streamRef.current!==stream||!stream.active)return;
      const microphone=isLiveMicrophone(stream)?stream:audioStreamRef.current;
      const hasReadyMic=isLiveMicrophone(microphone)&&microphone!.getAudioTracks().some(track=>!track.muted);
      setMicrophoneReady(hasReadyMic);
      setAudioUnavailable(!hasReadyMic);
      if(hasReadyMic)setAudioIssue('');
      else if(!allowSilentRecording)throw Error('Micro không truyền âm thanh (bị hệ thống tắt/ngắt). Không tạo video câm; hãy kiểm tra công tắc quyền Micro của Android.');
      setTorchSupported(supportsCameraTorch(stream.getVideoTracks()[0]));
      if(flashMode!=='off')await prepareFlash(live,stream.getVideoTracks()[0]);
      if(streamRef.current!==stream||!stream.getVideoTracks().some(t=>t.readyState==='live'))throw Error('Camera đã ngắt; vui lòng thử lại.');
      const photoCode=capturePreviewCode;
      // The export raster is normalized once at record start.
      const stampConfig={...watermarkConfig};
      const capture=await createStampedVideoCapture(live,stampConfig,
        ()=>autoStampOrientationRef.current,()=>physicalPhotoAngleRef.current,
        photoCode,lens,zoomLevel,exposureFactor,videoSettings.fps,aspectRatio,cameraColorFilter);
       setShowCameraFilters(false);
      stampedCaptureRef.current=capture;
      if(document.hidden||streamRef.current!==stream||!stream.active)throw Error('Camera không còn sẵn sàng để bắt đầu quay.');
      const activeMicrophone=isLiveMicrophone(stream)?stream:audioStreamRef.current;
      const hasAudio=hasReadyMic;
      const recStream=new MediaStream([...capture.stream.getVideoTracks(),...(hasAudio?activeMicrophone!.getAudioTracks():[])]);
      // A microphone may be disconnected while recording. Keep the recorded
      // video frames, but notify that its audio cannot be guaranteed.
      if(hasAudio)for(const track of recStream.getAudioTracks()){
        track.addEventListener('ended',()=>{
          setMicrophoneReady(false);setAudioUnavailable(true);
          setAudioIssue('Micro đã ngắt khi đang quay. Video có thể mất tiếng từ thời điểm này.');
        },{once:true});
        track.addEventListener('mute',()=>{
          setMicrophoneReady(false);setAudioUnavailable(true);
          setAudioIssue('Android đã tạm ngắt nguồn âm thanh micro trong lúc quay.');
        });
        track.addEventListener('unmute',()=>{
          setMicrophoneReady(true);setAudioUnavailable(false);setAudioIssue('');
        });
      }
      const type=supportedVideoMime(watermarkConfig.videoFormat||'auto',hasAudio);
      const rec=new MediaRecorder(recStream,{mimeType:type,videoBitsPerSecond:videoSettings.quality==='Tối đa'?8000000:videoSettings.quality==='Cao'?5000000:2500000});
      recorderRef.current=rec;chunksRef.current=[];
      rec.ondataavailable=e=>{if(e.data?.size)chunksRef.current.push(e.data);};
      rec.onerror=()=>triggerTransientToast('Lỗi ghi video; vui lòng kiểm tra lại.');
      rec.onstop=async()=>{
        setIsFinalizing(true);
        if(recorderRef.current===rec)recorderRef.current=null;
        stampedCaptureRef.current?.stop();stampedCaptureRef.current=null;
        if(flashTrackRef.current)await releaseFlash();
        if(pausedAtRef.current){pausedTotalRef.current+=Date.now()-pausedAtRef.current;pausedAtRef.current=0;}
        setIsPaused(false);
        audioStreamRef.current?.getTracks().forEach(t=>t.stop());audioStreamRef.current=null;
        setIsFinalizing(true);
        const live=liveRef.current,source=streamRef.current;
        if(live&&source&&source.active){if(live.srcObject!==source)live.srcObject=source;void live.play().catch(()=>{});}
        const chunks=chunksRef.current.splice(0);const blob=new Blob(chunks,{type:rec.mimeType||type});
        // Recorder configuration and aggregate byte rate are not measured codec bitrate.
        // No location, serial, device ID, or user media is emitted.
        const activeMs=Math.max(0,Date.now()-recordStartedAtRef.current-pausedTotalRef.current);
        console.info('HNL_VIDEO_OUTPUT_DIAGNOSTICS',JSON.stringify({mimeType:rec.mimeType||type,
          requestedFps:videoSettings.fps,requestedResolution:videoSettings.resolution,
          width:capture.width,height:capture.height,videoBitsPerSecond:rec.videoBitsPerSecond,
          audioBitsPerSecond:rec.audioBitsPerSecond,hasAudio,bytes:blob.size,activeMs,
          estimatedContainerBitsPerSecond:recordingOutputEstimate(blob.size,activeMs)}));
        setIsRecording(false);
        if(!blob.size){triggerTransientToast('Không ghi được video.');setIsFinalizing(false);return;}
        const date=new Date(),item:MediaItem={id:`video-${Date.now()}`,title:`Video HNL ${date.toLocaleString('vi-VN')}`,
          kind:'video',origin:'newly-picked',rawBlob:blob,url:URL.createObjectURL(blob),createdAt:date.toISOString(),
          durationSec:Math.max(1,Math.round((Date.now()-recordStartedAtRef.current-pausedTotalRef.current)/1000)),resolutionLabel:`${capture.width} × ${capture.height} · tối đa ${Math.min(30,videoSettings.fps)} FPS`,
          sizeLabel:`${(blob.size/1048576).toFixed(1)} MB`,location:watermarkConfig.locationText,coordinates:watermarkConfig.coordinates,
          photoCode,timemarkCode:previewCode,customNote:watermarkConfig.customNote,templateId:watermarkConfig.templateId,
          orientationDeg:0,captureWatermark:stampConfig,isStamped:isRenderableStamp(stampConfig.templateId)&&stampConfig.templateId!=='none',edits:{...DEFAULT_IMAGE_EDITS}};
        try{await onSaveVideo(item);setPreviewCode(createTimemarkCode());setLastRecordedVideo(item);setShowVideoReview(false);setIsReviewPlaying(false);}
        catch(e){triggerTransientToast('Không lưu được video gốc: '+String(e));}
        finally{setIsFinalizing(false);}

      };
      rec.start(1000);pausedAtRef.current=0;pausedTotalRef.current=0;setIsPaused(false);recordStartedAtRef.current=Date.now();setRecordSeconds(0);setIsRecording(true);setShowVideoQualityPopup(false);
      }catch(e){
        if(flashTrackRef.current)await releaseFlash();
        stampedCaptureRef.current?.stop();stampedCaptureRef.current=null;
        audioStreamRef.current?.getTracks().forEach(t=>t.stop());audioStreamRef.current=null;
        triggerTransientToast('Không khởi tạo được video: '+String(e));
        if(liveRef.current&&streamRef.current?.active)void liveRef.current.play().catch(()=>{});
      }finally{startPendingRef.current=false;setIsRecordingStarting(false);}
    }else if(recorderRef.current&&recorderRef.current.state!=='inactive'){setIsFinalizing(true);recorderRef.current.stop();}
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const latestItem = recentMedia[0];

  const previewAspectStyle = (): React.CSSProperties => {
    if(!isAndroidApk()&&aspectRatio!=='full'&&typeof CSS!=='undefined'&&CSS.supports('width','1cqw')){
      const ratio=aspectRatio==='1:1'?1:aspectRatio==='16:9'?(isLandscapeViewport?16/9:9/16):(isLandscapeViewport?4/3:3/4);
      return {width:`min(100cqw, ${ratio*100}cqh)`,height:`min(100cqh, ${100/ratio}cqw)`,aspectRatio:String(ratio),maxWidth:'100%',maxHeight:'100%'};
    }
    if (aspectRatio === '1:1') return { aspectRatio: '1 / 1', maxHeight: '100%' };
    if (aspectRatio === '4:3') return { aspectRatio: isLandscapeViewport ? '4 / 3' : '3 / 4', maxHeight: '100%' };
    if (aspectRatio === '16:9') return { aspectRatio: isLandscapeViewport ? '16 / 9' : '9 / 16', maxHeight: '100%' };
    return { width: '100%', height: '100%' };
  };

  // TEST45: restore the approved TEST35 live camera watermark geometry.
  // Draw at the viewfinder's visible size; do not normalize typography to
  // camera sensor pixels. JPEG/video export still use their own full raster.
  // Uniform canvas scaling still guards against distortion during rotation.
  const watermarkTurn: OrientationDeg = normalizeStampAngle(orientationDeg);
  const iconRotationStyle: React.CSSProperties = {
    transform: isLandscapeViewport ? 'none' : `rotate(${orientationDeg}deg)`,
    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
  };

  // Render Video Review Overlay (after stopping recording or reopening last video)
  if (showVideoReview && lastRecordedVideo) {
    return (
      <div data-hnl-screen="video-review" className="relative w-full h-full bg-[#04070E] text-[#F8FAFC] flex flex-col justify-between select-none overflow-hidden">
        {/* Top bar */}
        <div
          className="flex items-center justify-between px-3 py-2.5 bg-[#060B14]/90 border-b border-white/10 z-20"
          style={{ paddingTop: 'max(10px, var(--hnl-safe-top))' }}
        >
          <button
            type="button"
            onClick={() => {
              setIsReviewPlaying(false);
              setShowVideoReview(false);
            }}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-[#F8FAFC]"
            aria-label="Đóng xem lại video"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0">
            <div className="text-sm font-semibold truncate">Xem lại Video</div>
            <div className="text-[11px] text-[#94A3B8] font-mono-tabular">
              {lastRecordedVideo.resolutionLabel} · {formatDuration(lastRecordedVideo.durationSec || 1)}
            </div>
          </div>
          <div className="w-[44px]" />
        </div>

        {/* Video Canvas */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center bg-black p-2">
          <div className="relative w-full max-w-2xl h-full max-h-[72vh] rounded-xl overflow-hidden bg-[#08101E]">
            <video
              src={lastRecordedVideo.url}
              controls
              playsInline
              preload="metadata"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* Scrubber + Save / Share Actions */}
        <div
          className="px-4 py-3 bg-[#091220] border-t border-white/10 space-y-3 z-20"
          style={{ paddingBottom: 'max(14px, var(--hnl-safe-bottom))' }}
        >
          <p className="text-[11px] text-[#94A3B8]">Video được ghi từ camera thực tế. Dùng trình phát ở trên để tua hoặc phát lại.</p>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setIsReviewPlaying(false);
                setShowVideoReview(false);
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-[#F8FAFC]"
            >
              Quay lại
            </button>
            <button
              type="button"
              onClick={() => {
                setShowVideoReview(false);
                onOpenLibrary();
              }}
              className="min-h-[44px] px-3 rounded-xl bg-[#E2B74B] hover:bg-[#ECC768] text-[#060B14] text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              Xem trong thư viện
            </button>
            <button
              type="button"
              onClick={() => onShareMedia(lastRecordedVideo)}
              className="min-h-[44px] px-3 rounded-xl bg-[#162642] hover:bg-[#1E3256] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              Chia sẻ
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-hnl-screen="camera"
      className={`relative w-full h-full bg-[#03060B] text-[#F8FAFC] flex ${
        isLandscapeViewport ? 'flex-row' : 'flex-col'
      } overflow-hidden select-none`}
    >
      {/* 1. SLIM TOP TOOLBAR (Portrait: top bar; Landscape: left slim rail) */}
      <div data-hnl-camera-toolbar="true"
        className={`z-30 bg-[#060B14]/88 backdrop-blur-md border-white/[0.08] shrink-0 flex ${
          isLandscapeViewport
            ? 'flex-col items-center justify-between w-14 py-3 border-r'
            : 'flex-row items-center justify-between px-1.5 min-[361px]:px-2.5 py-1.5 border-b'
        }`}
        style={
          isLandscapeViewport
            ? { paddingLeft: 'var(--hnl-safe-left)' }
            : { paddingTop: 'max(6px, var(--hnl-safe-top))' }
        }
      >
        <button
          type="button"
          onClick={() => {
            if (photoCaptureLock.current||startPendingRef.current||cameraControlsLocked||recorderRef.current?.state==='recording') {
              triggerTransientToast('Hãy chờ chụp/quay và lưu hoàn tất trước khi thoát.');
              return;
            }
            onCloseCamera();
          }}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#F8FAFC] hover:bg-white/10 active:scale-95 transition"
          aria-label="Đóng camera về trang chính"
          title="Đóng camera"
        >
          <X className="w-5 h-5" style={iconRotationStyle} />
        </button>

        <div className={`flex items-center gap-1 ${isLandscapeViewport ? 'flex-col' : 'flex-row'}`}>
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition ${
              showGrid ? 'text-[#E2B74B] bg-[#E2B74B]/12' : 'text-[#94A3B8] hover:bg-white/10'
            }`}
            aria-label="Bật tắt lưới bố cục"
            title="Lưới 3×3"
          >
            <Grid3X3 className="w-[19px] h-[19px]" style={iconRotationStyle} />
          </button>

          <button
            type="button"
            disabled={cameraControlsLocked}
            onClick={handleCycleOrientation}
            className={`min-w-[44px] min-h-[44px] px-1.5 flex items-center justify-center gap-1 rounded-full transition ${
              orientationDeg !== 0
                ? 'text-[#E2B74B] bg-[#E2B74B]/12'
                : 'text-[#94A3B8] hover:bg-white/10'
            }`}
            aria-label="Xoay thủ công khi khóa xoay Android"
            title="Xoay thủ công 0° / 90° / -90° / 180°"
          >
            <RotateCw className="w-[18px] h-[18px]" style={iconRotationStyle} />
            <span className="text-[11px] font-mono-tabular font-medium">
              {orientationDeg}°
            </span>
          </button>

          <button
            type="button"
            disabled={cameraControlsLocked}
            onClick={handleCycleAspect}
            className="min-w-[44px] min-h-[44px] px-2 flex items-center justify-center rounded-full text-[#F8FAFC] hover:bg-white/10 transition text-[12px] font-mono-tabular font-medium"
            aria-label="Đổi tỷ lệ khung hình"
            title="Tỷ lệ khung hình"
          >
            {aspectRatio === 'full' ? 'FULL' : aspectRatio}
          </button>

          <button type="button" disabled={isPhotoCapturing||isRecording||isRecordingStarting||isFinalizing||!onChangeWatermarkConfig}
            onClick={()=>{setShowPhotoQualityPopup(false);setShowVideoQualityPopup(false);setShowCameraFilters(p=>!p);}}
            aria-label="Bộ lọc camera" title="Bộ lọc ảnh và video"
            aria-pressed={showCameraFilters}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition disabled:opacity-40 ${showCameraFilters?'bg-[#E2B74B] text-[#060B14]':cameraFilterActive?'text-[#E2B74B] bg-[#E2B74B]/12':'text-[#94A3B8] hover:bg-white/10'}`}>
            <Palette className="w-[19px] h-[19px]" style={iconRotationStyle}/>
          </button>
          {mode === 'photo' && (
            <button type="button" disabled={isPhotoCapturing||!onChangeWatermarkConfig}
              onClick={()=>{setShowCameraFilters(false);setShowPhotoQualityPopup(p=>!p);}}
              className={`min-w-[44px] min-h-[44px] px-2 flex items-center justify-center gap-1 rounded-full transition text-[11px] font-mono-tabular font-semibold ${showPhotoQualityPopup?'bg-[#E2B74B] text-[#060B14]':'bg-white/[0.08] text-[#E2B74B] hover:bg-white/15'}`}
              aria-label="Tùy chỉnh chất lượng ảnh" title="Độ phân giải và chất lượng JPEG">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {!isLandscapeViewport && <span className="hidden min-[361px]:inline">{photoResolution}</span>}
            </button>
          )}
          {mode === 'video' && (
            <button
              type="button"
              disabled={isRecording || isRecordingStarting || isFinalizing || isPhotoCapturing || systemPhotoPending}
               onClick={() => {setShowCameraFilters(false);setShowVideoQualityPopup((p) => !p);}}
              className={`min-w-[44px] min-h-[44px] px-2 flex items-center justify-center gap-1 rounded-full transition text-[11px] font-mono-tabular font-semibold ${
                showVideoQualityPopup
                  ? 'bg-[#E2B74B] text-[#060B14]'
                  : 'bg-white/[0.08] text-[#E2B74B] hover:bg-white/15'
              }`}
              aria-label="Tùy chỉnh chất lượng video"
              title="Độ phân giải, FPS và chất lượng"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {!isLandscapeViewport && <span className="hidden min-[361px]:inline">{videoSettings.resolution}</span>}
            </button>
          )}
        </div>
      </div>

      {showCameraFilters && (
        <section aria-label="Bộ lọc ảnh và video" className={`absolute z-40 rounded-xl bg-[#0D1729]/95 backdrop-blur-xl border border-white/15 p-2 shadow-xl space-y-1.5 ${isLandscapeViewport?'left-16 bottom-3 w-[min(280px,38%)] max-h-[85%] overflow-y-auto':'left-2 right-2 bottom-[calc(128px+var(--hnl-safe-bottom,0px))] max-h-[50%] overflow-y-auto overscroll-contain'}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Bộ lọc · <span className="text-[#E2B74B]" role="status">{PHOTO_FILTERS.find(p=>p.id===cameraFilterId)?.label||'Gốc'}</span></span>
            <button type="button" className="text-xs text-[#E2B74B] min-h-8 px-2" onClick={()=>setShowCameraFilters(false)}>Xong</button>
          </div>
          {mode==='photo'&&<div className="flex gap-1" role="group" aria-label="Nhóm hiệu ứng camera">
            {(['color','beauty','hd'] as const).map((tab)=><button key={tab} type="button" aria-pressed={cameraEffectTab===tab} onClick={()=>setCameraEffectTab(tab)}
              className={`flex-1 min-h-9 rounded-lg text-xs ${cameraEffectTab===tab?'bg-[#E2B74B] text-[#060B14]':'bg-white/5 text-white'}`}>{tab==='color'?'Bộ lọc':tab==='beauty'?'Làm đẹp':'Chất lượng HD'}</button>)}
          </div>}
          {(mode==='video'||cameraEffectTab==='color')&&<>
          <div className="flex gap-1.5 overflow-x-auto pb-1 overscroll-x-contain">
            {PHOTO_FILTERS.map(p=><button key={p.id} type="button" aria-pressed={cameraFilterId===p.id}
              onClick={()=>onChangeWatermarkConfig?.({cameraPhotoFilter:p.id,cameraFilterStrength:p.id==='original'?0:100})}
              className={`relative shrink-0 w-[65px] rounded-lg p-1 border text-[10px] font-medium ${cameraFilterId===p.id?'border-[#E2B74B] text-[#E2B74B]':'border-white/10 text-white'}`}>
              {filterThumbnail?<img src={filterThumbnail} alt="" draggable={false} className="w-full h-11 rounded object-cover" style={{filter:photoFilterCss({...DEFAULT_IMAGE_EDITS,photoFilter:p.id,filterStrength:100})}}/>:<span className="flex h-11 items-center justify-center rounded bg-[#192844]"><Palette className="w-4 h-4"/></span>}
              {cameraFilterId===p.id&&<Check className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#E2B74B] text-[#060B14]"/>}
              <span className="block mt-1 whitespace-nowrap">{p.label}</span></button>)}
          </div>
          {cameraFilterId!=='original'&&<label className="flex items-center gap-2 text-[11px] text-[#CBD5E1]"><span className="shrink-0">Cường độ</span>
            <input type="range" min={0} max={100} step={1} value={cameraFilterStrength}
              aria-label="Cường độ bộ lọc camera" onChange={e=>onChangeWatermarkConfig?.({cameraFilterStrength:Number(e.target.value)})}
              className="min-w-0 flex-1 accent-[#E2B74B] h-2"/>
            <span className="w-9 text-right text-[#E2B74B]">{cameraFilterStrength}%</span>
          </label>}
          {!filterThumbnail&&<p className="text-[10px] text-[#94A3B8]">Ảnh mẫu hiện khi camera sẵn sàng.</p>}
          </>}
          {mode==='photo'&&cameraEffectTab!=='color'&&<div className="space-y-1">
            {HD_CONTROLS.filter(([key])=>cameraEffectTab==='beauty'?(key==='skinBright'||key==='skinSmooth'):(key!=='skinBright'&&key!=='skinSmooth')).map(([key,label])=>
              <label key={key} className="flex items-center gap-2 min-h-9 text-xs text-white">
                <span className="w-24 shrink-0">{label}</span>
                <input type="range" min={0} max={100} step={1} value={resolvePhotoEnhance(cameraFilterEdits)[key]} aria-label={label}
                  onChange={ev=>onChangeWatermarkConfig?.({cameraEnhance:{...watermarkConfig.cameraEnhance,[key]:Number(ev.target.value)}})}
                  className="min-w-0 flex-1 accent-[#E2B74B] touch-pan-x h-8"/>
                <span className="w-9 text-right tabular-nums">{Math.round(resolvePhotoEnhance(cameraFilterEdits)[key])}%</span>
              </label>)}
            <div className="flex items-center justify-between gap-2">
              <button type="button" className="text-xs text-[#E2B74B] min-h-8" onClick={()=>onChangeWatermarkConfig?.({cameraEnhance:Object.fromEntries(HD_CONTROLS.map(([key])=>[key,0]))})}>Tắt HD</button>
              <button type="button" className="text-xs text-[#E2B74B] min-h-8" onClick={()=>onChangeWatermarkConfig?.({cameraEnhance:{}})}>HD của mẫu</button>
              <p role="status" className="text-[10px] text-[#94A3B8] text-right">{!isAndroidApk()?'HD áp dụng khi lưu ảnh; giữ khung ngắm gốc.':liveHDUnavailable?'Không xem trước được HD; ảnh lưu vẫn xử lý.':cameraHDActive?'Xem trước HD nhẹ · ảnh lưu đủ độ phân giải':'Kéo thanh để xem hiệu ứng.'}</p>
            </div>
          </div>}
        </section>
      )}

      {/* Photo settings mirror the video settings slot, not a new toolbar row. */}
      {mode==='photo' && showPhotoQualityPopup && (
        <div className={`absolute z-40 w-[260px] max-w-[calc(100%-24px)] max-h-[calc(100%-24px)] overflow-y-auto rounded-2xl bg-[#0D1729]/95 backdrop-blur-xl border border-white/15 p-3.5 shadow-2xl space-y-3 ${isLandscapeViewport?'top-3 left-16':'top-14 right-3 max-h-[calc(100%-68px)]'}`}>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#F8FAFC]">Chất lượng ảnh</span>
            <button type="button" onClick={()=>setShowPhotoQualityPopup(false)} className="text-xs text-[#94A3B8] hover:text-white px-1.5 py-0.5">Xong</button>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#94A3B8]">Độ phân giải yêu cầu</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['720p','1080p','4K'] as VideoResolution[]).map(res=>(
                <button key={res} type="button" aria-pressed={photoResolution===res} disabled={isPhotoCapturing}
                  onClick={()=>onChangeWatermarkConfig?.({photoResolution:res})}
                  className={`min-h-[36px] rounded-lg text-xs font-mono-tabular font-medium transition ${photoResolution===res?'bg-[#E2B74B] text-[#060B14] font-semibold':'bg-white/[0.06] text-[#F8FAFC] hover:bg-white/10'}`}>{res}</button>
              ))}
            </div>
            <p className="text-[11px] text-[#94A3B8]">Tùy khả năng camera; không phóng lớn ảnh để giả lập 4K.</p>
            <p className="text-[11px] text-[#E2B74B]" role="status">Khung camera thật: {cameraReady&&liveRef.current?.videoWidth?liveRef.current.videoWidth+' × '+liveRef.current.videoHeight:'Đang kết nối'}</p>
            {!isAndroidApk()&&<p className="text-[11px] text-[#94A3B8]">Lấy nét: {continuousFocus?'Liên tục':'Thiết bị quản lý'}</p>}
            {!isAndroidApk()&&<label className="flex items-center justify-between gap-2 text-xs text-[#CBD5E1]">Khung ngắm
              <select aria-label="Chế độ khung ngắm" value={webPreviewMode} disabled={cameraControlsLocked}
                className="rounded-lg bg-[#17253D] px-2 min-h-9 text-xs text-white"
                onChange={e=>chooseWebPreview(e.target.value as WebPreviewMode)}>
                <option value="direct">Trực tiếp</option><option value="compatible">Tương thích</option>
              </select>
            </label>}
            {!isAndroidApk()&&compatiblePreviewFailed&&<p role="status" className="text-[11px] text-[#94A3B8]">Đang dùng khung ngắm trực tiếp.</p>}
            {!isAndroidApk()&&lens==='rear'&&(rearNativeMin!==null||rearLensChoices.some(o=>o.wide))&&
              <label className="flex items-center justify-between gap-2 text-xs text-[#CBD5E1]">Ống kính
                <select aria-label="Ống kính camera sau" disabled={!cameraReady||cameraControlsLocked} value={rearPhotoLens}
                  className="rounded-lg bg-[#17253D] px-2 min-h-9 text-xs text-white"
                  onChange={e=>{if(photoCaptureLock.current||cameraControlsLocked)return;setRearLensNotice('');setZoomLevel(1);setShowZoomBadge(false);setRearPhotoLens(e.target.value);}}>
                  <option value={normalRearLens}>1×</option>
                  {rearNativeMin!==null&&<option value={nativeWideLens}>Góc rộng {Number(rearNativeMin.toFixed(2))}×</option>}
                  {rearLensChoices.filter(o=>o.wide).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>}
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#94A3B8]">Mức nén JPEG · {photoJpegQuality}%</div>
            <div className="grid grid-cols-3 gap-1.5">
              {([{label:'Chuẩn',value:85},{label:'Cao',value:95},{label:'Tối đa',value:100}]).map(q=>(
                <button key={q.value} type="button" aria-pressed={photoJpegQuality===q.value} disabled={isPhotoCapturing}
                  onClick={()=>onChangeWatermarkConfig?.({jpegQuality:q.value})}
                  className={`min-h-[36px] rounded-lg text-xs font-medium transition ${photoJpegQuality===q.value?'bg-[#E2B74B] text-[#060B14] font-semibold':'bg-white/[0.06] text-[#F8FAFC] hover:bg-white/10'}`}>{q.label}</button>
              ))}
            </div>
            <input type="range" min={70} max={100} step={1} value={photoJpegQuality} aria-label="Chất lượng JPEG ảnh chụp"
              disabled={isPhotoCapturing} onChange={e=>onChangeWatermarkConfig?.({jpegQuality:Number(e.target.value)})}
              className="w-full accent-[#E2B74B] h-2" />
            <p className="text-[11px] text-[#94A3B8]">Áp dụng cho ảnh chụp thường, liên tiếp và ảnh đóng dấu mới. Không đổi chất lượng video.</p>
          </div>
          {/* Optional fallback is in photo settings only, never over the viewfinder. */}
          {isAndroidApk()&&lens==='rear'&&rearPhotoLens===normalRearLens&&!cameraControlsLocked&&
            (rearNativeMin===null&&!rearLensChoices.some(o=>o.wide)&&!androidWide||!!rearLensNotice)&&
            <button type="button" onClick={startSystemPhoto} disabled={captureBlocked||!cameraReady} title={wideDiagnostic||'Dùng camera hệ thống'}
              className="min-h-9 w-full rounded-lg border border-white/15 bg-white/[0.06] text-[#F8FAFC] text-xs">Camera gốc</button>}
        </div>
      )}

      {/* Video Quality Popup (Clean floating popover, zero frame clutter) */}
      {mode === 'video' && showVideoQualityPopup && (
        <div
          className={`absolute z-40 w-[260px] max-w-[calc(100%-24px)] rounded-2xl bg-[#0D1729]/95 backdrop-blur-xl border border-white/15 p-3.5 shadow-2xl space-y-3 ${
            isLandscapeViewport ? 'top-3 left-16' : 'top-14 right-3'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#F8FAFC]">Chất lượng Video</span>
            <button
              type="button"
              onClick={() => setShowVideoQualityPopup(false)}
              className="text-xs text-[#94A3B8] hover:text-white px-1.5 py-0.5"
            >
              Xong
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-[#94A3B8]">Định dạng file video</label>
            <select aria-label="Định dạng video camera" value={watermarkConfig.videoFormat||'auto'}
              onChange={e=>onChangeWatermarkConfig?.({videoFormat:e.target.value as WatermarkConfig['videoFormat']})}
              disabled={isRecording||isRecordingStarting}
              className="h-9 w-full rounded-lg border border-white/15 bg-[#101C30] px-2 text-xs text-white">
              <option value="auto">Tự động: ưu tiên MP4</option>
              <option value="mp4">MP4 (chỉ nếu máy hỗ trợ)</option>
              <option value="webm">WebM VP8/Opus</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#94A3B8]">Độ phân giải</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['720p', '1080p', '4K'] as VideoResolution[]).map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => setVideoSettings((s) => ({ ...s, resolution: res }))}
                  className={`min-h-[36px] rounded-lg text-xs font-mono-tabular font-medium transition ${
                    videoSettings.resolution === res
                      ? 'bg-[#E2B74B] text-[#060B14] font-semibold'
                      : 'bg-white/[0.06] text-[#F8FAFC] hover:bg-white/10'
                  }`}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-[#94A3B8]">Tốc độ khung hình (FPS)</div>
            <div className="grid grid-cols-3 gap-1.5">
              {([24, 30] as VideoFps[]).map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => setVideoSettings((s) => ({ ...s, fps }))}
                  className={`min-h-[36px] rounded-lg text-xs font-mono-tabular font-medium transition ${
                    videoSettings.fps === fps
                      ? 'bg-[#E2B74B] text-[#060B14] font-semibold'
                      : 'bg-white/[0.06] text-[#F8FAFC] hover:bg-white/10'
                  }`}
                >
                  {fps} FPS
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-[#94A3B8]">Canvas chèn dấu hiện ghi tối đa 30 FPS. Không quảng cáo 60 FPS khi chưa có encoder hỗ trợ.</p>
          <label className="flex gap-2 items-start rounded-xl bg-[#17253D] p-2.5 text-xs text-[#E2B74B]">
            <input type="checkbox" checked={allowSilentRecording} onChange={e=>setAllowSilentRecording(e.target.checked)} className="mt-0.5 accent-[#E2B74B]" />
            <span>Cho phép quay không tiếng khi micro lỗi (mặc định tắt). Nếu không bật, ứng dụng sẽ báo nguyên nhân và không tạo video câm.</span>
          </label>
          <div className="flex items-center justify-between gap-2">
            <p role="status" className={`text-xs ${microphoneReady?'text-emerald-300':'text-amber-200'}`}>
              {microphoneReady?'Micro đã kết nối với camera (chưa kiểm chứng file có tiếng)':'Micro chưa sẵn sàng'}
            </p>
            <button type="button" disabled={isRecording||isRecordingStarting||isFinalizing||!cameraReady}
              onClick={()=>{setAudioIssue('');setCameraRetryKey(v=>v+1);}}
              className="shrink-0 min-h-9 px-2 rounded-lg border border-[#E2B74B]/40 text-xs text-[#E2B74B] disabled:opacity-40">Thử lại micro</button>
          </div>
          {audioIssue&&<p role="alert" className="text-xs text-red-200">{audioIssue}</p>}
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#94A3B8]">Mức nén &amp; Bitrate</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['Chuẩn', 'Cao', 'Tối đa'] as VideoQualityLevel[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setVideoSettings((s) => ({ ...s, quality: q }))}
                  className={`min-h-[36px] rounded-lg text-xs font-medium transition ${
                    videoSettings.quality === q
                      ? 'bg-[#E2B74B] text-[#060B14] font-semibold'
                      : 'bg-white/[0.06] text-[#F8FAFC] hover:bg-white/10'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. LARGE CAMERA VIEWFINDER PREVIEW (No stray white lines or corner frame brackets) */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#020408] p-1 sm:p-2 overflow-hidden" style={!isAndroidApk()?{containerType:'size'}:undefined}>
        <div
          ref={previewRef}
          onClick={handlePreviewTap}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onWheel={handleWheelZoom}
          style={previewAspectStyle()}
          className="relative w-full h-full max-w-full max-h-full overflow-hidden rounded-xl bg-[#070E1A] flex items-center justify-center touch-none cursor-crosshair"
        >
          {/* Live camera stream — never an illustrative/mock photo. */}
          <video ref={liveRef} autoPlay playsInline muted
            aria-label="Khung ngắm camera trực tiếp"
            style={{transform:zoomLevel===1&&lens==='rear'?'none':`scale(${zoomLevel}) ${lens==='front'?'scaleX(-1)':''}`,filter:videoCanvasFilter(exposureFactor,cameraColorFilter),transition:'transform 110ms ease-out'}}
            className="w-full h-full object-cover select-none pointer-events-none" />
          <canvas ref={liveHDRef} aria-hidden="true" className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
            style={{visibility:'hidden',transform:lens==='front'?'scaleX(-1)':'none',filter:cameraColorFilter}} />
          {!isAndroidApk()&&<canvas ref={compatiblePreviewRef} aria-hidden="true" data-hnl-compatible-preview
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
            style={{visibility:'hidden',filter:videoCanvasFilter(exposureFactor,cameraColorFilter)}}/>}
          {cameraReady && mode==='video' && isRecording && audioUnavailable && <div role="status" className="absolute top-14 left-3 z-20 max-w-[70%] rounded-md bg-[#7F1D1D]/90 px-2 py-1 text-left text-[11px] text-white pointer-events-none">Micro tắt · Video không tiếng</div>}
          {webRecovering&&cameraReady&&<div role="status" className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-lg bg-black/75 text-xs text-white">Đang ổn định camera…</div>}
          {!cameraReady && <div className="absolute inset-0 z-10 flex flex-col gap-3 items-center justify-center p-6 bg-[#071121] text-center">
            <p className="text-sm text-[#F8FAFC]">{cameraError||'Đang mở camera thực tế…'}</p>
            <button type="button" onClick={()=>{setCameraError('');setCameraRetryKey(k=>k+1);}} className="rounded-xl bg-[#E2B74B] px-4 py-2 text-[#071121] font-bold text-sm">Thử mở lại camera</button>
          </div>}

          {/* Optional 3x3 Composition Grid */}
          {showGrid && (
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
              <div className="border-r border-b border-white/18" />
              <div className="border-r border-b border-white/18" />
              <div className="border-b border-white/18" />
              <div className="border-r border-b border-white/18" />
              <div className="border-r border-b border-white/18" />
              <div className="border-b border-white/18" />
              <div className="border-r border-white/18" />
              <div className="border-r border-white/18" />
              <div />
            </div>
          )}

          {/* Watermark sits cleanly ON preview without control occlusion */}
          <WatermarkOverlay config={watermarkConfig} orientationDeg={watermarkTurn}
            photoCode={capturePreviewCode}/>

          <div className="absolute top-2 left-2 z-30 flex items-center gap-1 rounded-lg bg-[#060B14]/85 px-1.5 text-xs text-[#E2B74B]" onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onTouchMove={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}>
            {flashMode==='off'?<ZapOff className="w-4 h-4"/>:<Zap className="w-4 h-4"/>}
            <select aria-label="Chế độ flash camera" title={torchSupported?'Đèn LED: tự động theo độ sáng, bật, tắt':'Camera hiện không hỗ trợ điều khiển đèn LED'} value={torchSupported?flashMode:'off'}
              disabled={!cameraReady||!torchSupported||isPhotoCapturing||isRecording||isRecordingStarting||isFinalizing}
              onChange={e=>(mode==='photo'?setPhotoFlashMode:setVideoFlashMode)(e.target.value as CameraFlashMode)}
              className="min-h-[40px] max-w-[85px] bg-[#060B14] text-[#E2B74B] text-[11px] rounded disabled:opacity-50">
              <option value="auto">Tự động</option><option value="on">Bật</option><option value="off">Tắt</option>
            </select>
            {!torchSupported&&cameraReady&&<span className="text-[10px] text-[#CBD5E1]">Không hỗ trợ</span>}
          </div>
          <input ref={systemPhotoInput} type="file" accept="image/*" capture="environment" hidden onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';void receiveSystemPhoto(file);}}/>
          {mode==='photo'&&lens==='rear'&&<div className="absolute top-2 right-2 z-30 max-w-[48%] flex flex-col items-end gap-1" onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onTouchMove={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}>
            {isAndroidApk()&&(rearNativeMin!==null||rearLensChoices.some(o=>o.wide)||androidWide)&&<select aria-label="Ống kính camera sau"  title="Chọn ống kính thật hoặc zoom quang do camera cung cấp; không giả lập góc rộng."
              disabled={!cameraReady||cameraControlsLocked} value={rearPhotoLens}
              onChange={e=>{if(photoCaptureLock.current||cameraControlsLocked)return;setRearLensNotice('');setZoomLevel(1);setShowZoomBadge(false);setRearPhotoLens(e.target.value);}}
              className="min-h-10 max-w-full rounded-lg bg-[#060B14]/90 border border-white/15 text-[#E2B74B] px-2 text-xs disabled:opacity-50">
              <option value={normalRearLens}>1×</option>
              {rearNativeMin!==null&&<option value={nativeWideLens}>{rearPhotoLens===nativeWideLens&&rearLensActual?rearLensActual:`Góc rộng ${Number(rearNativeMin.toFixed(2))}×`}</option>}
              {rearLensChoices.filter(o=>o.wide).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
              {androidWide&&<option value={androidWideLens}>{rearPhotoLens===androidWideLens&&rearLensActual?rearLensActual:'Góc rộng · Camera2'}</option>}
            </select>}
            {systemPhotoPending&&!isPhotoCapturing&&<button type="button" onClick={finishSystemPhoto} className="min-h-10 rounded-lg bg-[#060B14]/90 border border-white/15 text-white px-2 text-xs">Quay lại</button>}
          </div>}
          {/* Recording live timer */}
          {isRecording && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-[#060B14]/80 backdrop-blur-md border border-[#EF4444]/40 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
              <span className="text-xs font-mono-tabular font-semibold text-white">
                {formatDuration(recordSeconds)}{isPaused?' · TẠM DỪNG':''}
              </span>
              <span className="text-[11px] font-mono-tabular text-[#94A3B8]">
                {videoSettings.resolution}
              </span>
            </div>
          )}

          {/* Transient Zoom Readout (only shown while zooming) */}
          {showZoomBadge && (
            <div className={`absolute ${mode==='photo'&&lens==='rear'&&isAndroidApk()&&(rearNativeMin!==null||rearLensChoices.some(o=>o.wide)||androidWide)?'top-16':'top-3'} right-3 z-20 px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-sm text-[#E2B74B] text-xs font-mono-tabular font-semibold pointer-events-none`}>
              {rearPhotoLens===normalRearLens||mode!=='photo'||lens!=='rear'?zoomLevel.toFixed(1)+'×':'Góc rộng · '+zoomLevel.toFixed(1)+'×'}
            </div>
          )}

          {/* Transient Tap-to-Focus Reticle */}
          {focusPoint && (
            <div
              key={focusPoint.key}
              style={{ left: `${focusPoint.xPct}%`, top: `${focusPoint.yPct}%` }}
              className="animate-focus-reticle absolute z-20 w-14 h-14 rounded-full border-[1.5px] border-[#E2B74B] pointer-events-none flex items-center justify-center"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#E2B74B]" />
            </div>
          )}

          {focusPoint && (
            <div className="absolute z-30 flex items-center gap-2 rounded-lg bg-[#091423]/90 px-2 py-1.5 shadow-lg"
              style={{top:`${Math.min(85,focusPoint.yPct+6)}%`,left:`${Math.max(5,Math.min(45,focusPoint.xPct-20))}%`}}
              onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
              <span className="text-[10px] text-[#E2B74B]">Sáng</span>
              <input type="range" min="0.72" max="1.5" step="0.02" value={exposureFactor}
                aria-label="Bù sáng tại điểm chạm" disabled={captureBusy} className="w-24 accent-[#E2B74B]"
                onChange={e=>setExposureFactor(Number(e.target.value))}/>
              <span className="text-[10px] tabular-nums">{Math.round(exposureFactor*100)}%</span>
              <span className="sr-only">{focusFeedback}</span>
            </div>
          )}

          {/* Shutter flash feedback */}
          {shutterFlash && (
            <div className="absolute inset-0 z-30 bg-white/75 pointer-events-none transition-opacity duration-100" />
          )}

          {/* Transient feedback toast */}
          {toastMsg && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[90%] px-3 py-1.5 rounded-lg bg-[#0B1424]/92 border border-[#E2B74B]/35 text-[12px] text-[#F8FAFC] whitespace-nowrap truncate shadow-lg">
              {toastMsg}
            </div>
          )}
        </div>
      </div>

      {/* 3. FIXED BOTTOM / RIGHT SHUTTER CONTROL CLUSTER */}
      <div
        className={`z-30 bg-[#060B14]/94 backdrop-blur-md border-white/[0.08] shrink-0 flex ${
          isLandscapeViewport
            ? 'flex-col-reverse items-center justify-between w-28 py-3 px-2 border-l'
            : 'flex-col gap-2.5 px-4 pt-2.5 pb-3 border-t'
        }`}
        style={
          isLandscapeViewport
            ? { paddingRight: 'max(8px, var(--hnl-safe-right))' }
            : { paddingBottom: 'max(14px, var(--hnl-safe-bottom))' }
        }
      >
        {/* Mode Switcher (ẢNH / VIDEO) + Burst Toggle + Reopen Last Video */}
        <div
          className={`flex items-center justify-between gap-2 ${
            isLandscapeViewport ? 'flex-col w-full' : 'w-full'
          }`}
        >
          {/* Reopen last recorded video if closed */}
          {lastRecordedVideo && !isRecording && !isLandscapeViewport ? (
            <button
              type="button"
              disabled={cameraControlsLocked}
              onClick={onOpenLibrary}
              className="min-h-[36px] px-2.5 rounded-lg bg-[#121F36] text-[11px] font-medium text-[#E2B74B] flex items-center gap-1.5 hover:bg-[#192B4A] transition shrink-0"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Xem video</span>
            </button>
          ) : (
            <div className={isLandscapeViewport ? 'hidden' : 'w-16'} />
          )}

          {/* Mode Toggle */}
          <div className={`flex items-center bg-[#111C30] p-0.5 rounded-xl border border-white/[0.07] ${isLandscapeViewport ? 'flex-col w-full' : 'flex-row'}`}>
            <button
              type="button"
              disabled={isRecording || isRecordingStarting || isFinalizing || isPhotoCapturing || systemPhotoPending}
              onClick={() => {
                setMode('photo');
                setShowVideoQualityPopup(false);
                setShowPhotoQualityPopup(false);
                setShowCameraFilters(false);
              }}
              className={`min-h-[34px] ${isLandscapeViewport ? 'w-full px-1' : 'px-3.5'} rounded-[10px] text-xs font-semibold tracking-wide transition ${
                mode === 'photo'
                  ? 'bg-[#E2B74B] text-[#060B14]'
                  : 'text-[#94A3B8] hover:text-white'
              } disabled:opacity-40`}
            >
              ẢNH
            </button>
            <button
              type="button"
              disabled={isRecording || isRecordingStarting || isFinalizing || isPhotoCapturing || systemPhotoPending}
              onClick={() => {if(!isRecording){setShowPhotoQualityPopup(false);setShowCameraFilters(false);setMode('video');}}}
              className={`min-h-[34px] ${isLandscapeViewport ? 'w-full px-1' : 'px-3.5'} rounded-[10px] text-xs font-semibold tracking-wide transition ${
                mode === 'video'
                  ? 'bg-[#E2B74B] text-[#060B14]'
                  : 'text-[#94A3B8] hover:text-white'
              } disabled:opacity-40`}
            >
              VIDEO
            </button>
          </div>

          {/* Burst mode button */}
          {mode === 'photo' ? (
            <button
              type="button"
              disabled={captureBusy}
              onClick={() => setBurstMode((b) => !b)}
              className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition shrink-0 ${
                burstMode
                  ? 'bg-[#E2B74B]/20 text-[#E2B74B] border border-[#E2B74B]/50'
                  : 'bg-white/[0.06] text-[#94A3B8] hover:text-white'
              }`}
              aria-pressed={burstMode}
              title="Bật/tắt chụp liên tiếp"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Liên tiếp</span>
            </button>
          ) : (
            <div className={isLandscapeViewport ? 'hidden' : 'w-16'} />
          )}
        </div>

        {/* Fixed 3-Item Shutter Row (Left: Gallery | Center: Shutter | Right: Flip) */}
        <div
          className={`flex items-center justify-between ${
            isLandscapeViewport ? 'flex-col-reverse gap-4 w-full' : 'w-full max-w-md mx-auto px-2'
          }`}
        >
          {/* Left: Gallery Picker Thumbnail */}
          <button
            type="button"
            disabled={isRecording || isRecordingStarting || isFinalizing || isPhotoCapturing || systemPhotoPending}
            onClick={onOpenLibrary}
            className="relative w-12 h-12 rounded-xl overflow-hidden border border-white/25 bg-[#111C30] flex items-center justify-center hover:border-[#E2B74B] active:scale-95 transition disabled:opacity-40"
            aria-label="Xem ảnh, video đã chụp"
            title="Xem lại ảnh và video đã chụp"
          >
            {latestItem?.kind==='photo' ? <PhotoPreview compact media={latestItem} config={latestItem.captureWatermark||watermarkConfig}/>
              : latestItem?.kind === 'video' ? <Film className="w-6 h-6 text-[#E2B74B]" aria-label="Video đã quay" /> : <Images className="w-6 h-6 text-[#E2B74B]" />}
            <span className="absolute inset-0 bg-black/20 flex items-end justify-end p-1">
              <Images className="w-3.5 h-3.5 text-white drop-shadow" />
            </span>
          </button>

          {/* Center: Commercial Shutter / Record Button */}
          <button
            type="button"
            disabled={isRecordingStarting || isFinalizing || isPhotoCapturing || (mode==='photo'&&(!cameraReady||webRecovering))}
             onClick={()=>{handleShutterPress().catch(e=>triggerTransientToast('Lỗi chụp/quay: '+String(e)));}}
            aria-label={
              mode === 'photo'
                ? 'Chụp ảnh'
                : isRecording
                  ? 'Dừng quay video'
                  : 'Bắt đầu quay video'
            }
            className="relative w-[72px] h-[72px] rounded-full border-[3px] border-[#F8FAFC] flex items-center justify-center active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B74B]"
          >
            {mode === 'photo' ? (
              <span
                className={`w-[58px] h-[58px] rounded-full transition-colors ${
                  burstMode ? 'bg-[#E2B74B]' : 'bg-[#F8FAFC]'
                } flex items-center justify-center`}
              >
                {burstMode && (
                  <span className="text-[11px] font-mono-tabular font-bold text-[#060B14]">×3</span>
                )}
              </span>
            ) : isRecording ? (
              <span className="w-7 h-7 rounded-md bg-[#EF4444] transition-all" />
            ) : (
              <span className="w-[56px] h-[56px] rounded-full bg-[#EF4444] transition-all" />
            )}
          </button>

          {/* While recording, keep the same fixed control slot for Pause/Resume. */}
          {isRecording && <button type="button" onClick={togglePause}
            className="w-12 h-12 rounded-full bg-[#19253D] border border-[#E2B74B]/50 text-[#E2B74B] flex items-center justify-center"
            aria-label={isPaused?'Tiếp tục quay video':'Tạm dừng quay video'}
            title={isPaused?'Tiếp tục quay':'Tạm dừng'}>
            {isPaused?<Play className="w-5 h-5"/>:<Pause className="w-5 h-5"/>}
          </button>}
          {/* Right: Flip Front / Rear Camera */}
          <button
            type="button"
            disabled={isRecording || isRecordingStarting || isFinalizing || isPhotoCapturing || systemPhotoPending}
            style={isRecording?{display:'none'}:undefined}
            onClick={() => {
              setLens((l) => (l === 'rear' ? 'front' : 'rear'));
              triggerTransientToast(lens === 'rear' ? 'Đã chuyển Camera trước' : 'Đã chuyển Camera sau');
            }}
            className="w-12 h-12 rounded-full bg-[#111C30] border border-white/10 hover:bg-[#192844] text-[#F8FAFC] flex items-center justify-center active:scale-95 transition disabled:opacity-40"
            aria-label="Đổi camera trước và sau"
            title="Đổi camera trước/sau"
          >
            <RefreshCw className="w-5 h-5" style={iconRotationStyle} />
          </button>
        </div>
      </div>
    </div>
  );
};

/** Real-time video watermark raster, stabilized to the session's initial output aspect.
 * The camera sensor/display orientation is independent from a manual stamp rotation.
 */
import type {AspectRatioMode,OrientationDeg, WatermarkConfig} from '../types/hnl';
import {prepareTimemarkFont} from './timemarkRenderer';
import {loadWatermarkLogo} from './watermarkLogo';
import {drawConfiguredStamp,isRenderableStamp} from './stampRenderer';
import {capturedPhotoTurn,orientedFrameSize} from './capturedPhotoOrientation';
import {cameraCenterCrop,outputAspect} from './cameraFrameGeometry';
import {createVideoFramePacer,createCameraFramePacer,canSkipVideoBackground,videoCanvasFilter,neutralRearCrop} from './videoFramePacer';
import {sparseStampTiles,type StampTile} from './videoStampTiles';
import {canCacheTimemarkLayer,createVideoRenderStats,videoInputSnapshot,videoPreviewDelta} from './videoRenderDiagnostics';

type StampedCapture={stream:MediaStream;stop:()=>void;width:number;height:number;setPaused:(paused:boolean)=>void;updateView:(zoom:number,brightness:number)=>void};

/** `orientation` is the automatic sensor/display residual, NEVER the manual stamp button.
 * `physicalAngle` may update while recording. Canvas dimensions remain fixed for the codec.
 */
export async function createStampedVideoCapture(
 video:HTMLVideoElement,
 config:WatermarkConfig,
 orientation:OrientationDeg|(()=>OrientationDeg),
 physicalAngle:number|(()=>number),
 photoCode:string,
 lens:'front'|'rear',
 zoom:number,
 brightness:number,
 desiredFps:number,
 aspectMode:AspectRatioMode='full',
 colorFilter='none'
):Promise<StampedCapture>{
 if(!isRenderableStamp(config.templateId))throw Error('Không tìm thấy bộ xuất video cho mẫu dấu này.');
 if(video.videoWidth<=0||video.videoHeight<=0||video.readyState<2)throw Error('Khung hình camera chưa sẵn sàng để ghi dấu.');
 const getStampAngle=()=>typeof orientation==='function'?orientation():orientation;
 const getPhysicalAngle=()=>typeof physicalAngle==='function'?physicalAngle():physicalAngle;
 const startTurn=capturedPhotoTurn(video.videoWidth,video.videoHeight,getPhysicalAngle(),getStampAngle());
 const initial=orientedFrameSize(video.videoWidth,video.videoHeight,startTurn);
 const firstCrop=cameraCenterCrop(initial.width,initial.height,outputAspect(aspectMode,initial.width,initial.height));
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(firstCrop.width));
 canvas.height=Math.max(1,Math.round(firstCrop.height));
 const ctx=canvas.getContext('2d',{alpha:false});
 if(!ctx||typeof canvas.captureStream!=='function')throw Error('WebView không hỗ trợ quay video có dấu trực tiếp (CanvasCapture).');
 await prepareTimemarkFont(config.fontKey);
 const logo=await loadWatermarkLogo(config);
 const fps=Math.min(30,Math.max(15,desiredFps));
 const shouldDraw=createVideoFramePacer(fps);
 const shouldDrawCamera=createCameraFramePacer(fps);
 let frameFilter=videoCanvasFilter(brightness,colorFilter),currentZoom=zoom,paused=false;
 // Keep the approved renderer and exact output dimensions. A full-size alpha
 // layer costs roughly 8 MiB at 1080p; never allocate one for larger rasters.
 let layer:HTMLCanvasElement|null=null,layerCtx:CanvasRenderingContext2D|null=null;
 let layerKey:string|null=null;
 let stampTiles:StampTile[]|null=null;
 let tileAnalysisFailed=false,tileAnalysisMs=0;
 if(canCacheTimemarkLayer(config.templateId,canvas.width,canvas.height,photoCode,config.autoTime,config.dateTimeIso)){
   try{
     layer=document.createElement('canvas');layer.width=canvas.width;layer.height=canvas.height;
     layerCtx=layer.getContext('2d',{alpha:true});
     if(!layerCtx){layer.width=0;layer.height=0;layer=null;}
   }catch{layer=null;layerCtx=null;}
 }
 const releaseLayer=()=>{
   if(layer){layer.width=0;layer.height=0;}
   layer=null;layerCtx=null;layerKey=null;stampTiles=null;
 };
 const stats=createVideoRenderStats(fps);
 // Two snapshots only; avoid extra camera callbacks or pixel readbacks.
 const readInput=()=>{
   let settings:MediaTrackSettings|undefined,quality:VideoPlaybackQuality|undefined;
   try{const source=video.srcObject;if(source instanceof MediaStream)settings=source.getVideoTracks()[0]?.getSettings();}catch{/* unavailable */}
   try{quality=video.getVideoPlaybackQuality?.();}catch{/* unavailable */}
   return videoInputSnapshot(settings,quality);
 };
 const inputStart=readInput();
 let active=true,frameId=0;
 // Prefer new decoded camera frames. Older WebViews retain the proven rAF
 // scheduler; do not add a second concurrent loop or force a lower resolution.
 let cameraClock=typeof video.requestVideoFrameCallback==='function'&&typeof video.cancelVideoFrameCallback==='function';
 let pendingCamera=false;
 const schedule=()=>{
  if(cameraClock){
   try{
    frameId=video.requestVideoFrameCallback((now,metadata)=>frame(now,metadata.mediaTime));
    pendingCamera=true;return;
   }catch{cameraClock=false;}
  }
  pendingCamera=false;frameId=window.requestAnimationFrame(frame);
 };
 const frame=(now:number,mediaTime?:number)=>{
  if(!active)return;
  schedule();
  if(paused)return;
  if(video.readyState<2||!video.videoWidth||!video.videoHeight)return;
  if(mediaTime===undefined?!shouldDraw(now):!shouldDrawCamera(mediaTime))return;
  const renderStart=performance.now();
  const rawWidth=video.videoWidth,rawHeight=video.videoHeight;
  // Re-evaluate sensor angle every frame. If device rotates mid-recording,
  // keep a fixed encoder canvas and CENTER CROP rather than stretching video.
  const turn=capturedPhotoTurn(rawWidth,rawHeight,getPhysicalAngle(),getStampAngle());
  const oriented=orientedFrameSize(rawWidth,rawHeight,turn);
  const fillScale=Math.max(canvas.width/oriented.width,canvas.height/oriented.height);
  const cropZoom=Math.max(1,Math.min(5,currentZoom));
  const direct=neutralRearCrop(rawWidth,rawHeight,canvas.width,canvas.height,cropZoom,turn,lens,frameFilter);
  if(direct){
    // Explicit neutral state, including after previous transformed frames.
    ctx.filter='none';
    ctx.drawImage(video,direct.x,direct.y,direct.w,direct.h,0,0,canvas.width,canvas.height);
  }
  else{
  ctx.save();
  if(!canSkipVideoBackground(rawWidth,rawHeight,canvas.width,canvas.height,turn,cropZoom,frameFilter)){
   ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
  }
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.scale(fillScale,fillScale);
  ctx.rotate(turn*Math.PI/180);
  if(lens==='front')ctx.scale(-1,1);
  const srcW=rawWidth/cropZoom,srcH=rawHeight/cropZoom;
  ctx.filter=frameFilter;
  ctx.drawImage(video,(rawWidth-srcW)/2,(rawHeight-srcH)/2,srcW,srcH,
   -rawWidth/2,-rawHeight/2,rawWidth,rawHeight);
  ctx.restore();
  }
  if(config.templateId!=='none'){
    const timestamp=config.autoTime?{...config,dateTimeIso:toLocalTime(new Date())}:config;
    if(layer&&layerCtx){
      try{
        // A single recording has a fixed stamp configuration, dimensions,
        // orientation and serial. Refresh original Timemark only when its visible minute changes.
        const key=config.autoTime?timestamp.dateTimeIso.slice(0,16):timestamp.dateTimeIso;
        if(layerKey!==key){
          layerCtx.clearRect(0,0,layer.width,layer.height);
          drawConfiguredStamp(layerCtx,canvas.width,canvas.height,timestamp,0,photoCode,logo);
          layerKey=key;stats.stampRasterized();
          // Bounded stamp-only readback once per refresh; retain full-layer fallback.
          stampTiles=null;
          if(!tileAnalysisFailed&&layer.width*layer.height>1280*720){
            const begin=performance.now();
            try{stampTiles=sparseStampTiles(layerCtx.getImageData(0,0,layer.width,layer.height).data,layer.width,layer.height);}
            catch{tileAnalysisFailed=true;}
            finally{tileAnalysisMs+=performance.now()-begin;}
          }
        }
        if(stampTiles){for(const tile of stampTiles)ctx.drawImage(layer,tile.x,tile.y,tile.w,tile.h,tile.x,tile.y,tile.w,tile.h);}
        else ctx.drawImage(layer,0,0);
      }catch{
        releaseLayer();
        drawConfiguredStamp(ctx,canvas.width,canvas.height,timestamp,0,photoCode,logo);
        stats.stampRasterized();
      }
    }else{
      drawConfiguredStamp(ctx,canvas.width,canvas.height,timestamp,0,photoCode,logo);
      stats.stampRasterized();
    }
  }
  stats.frame(now,performance.now()-renderStart);
 };
 const stream=canvas.captureStream(fps);
 frame(performance.now());
 return {stream,width:canvas.width,height:canvas.height,
  setPaused:value=>{paused=value;},
  updateView:(nextZoom,nextBrightness)=>{if(Number.isFinite(nextZoom))currentZoom=nextZoom;if(Number.isFinite(nextBrightness))frameFilter=videoCanvasFilter(nextBrightness,colorFilter);},
  stop:()=>{
  if(!active)return;
  active=false;
  if(pendingCamera){try{video.cancelVideoFrameCallback(frameId);}catch{/* already stopped */}}
  else window.cancelAnimationFrame(frameId);
  const inputEnd=readInput();
  releaseLayer();
  stream.getTracks().forEach(track=>track.stop());
  // Canvas-side timing only (includes any recorder pause). Never report
  // this as encoded FPS or actual dropped frames. No personal metadata.
  console.info('HNL_VIDEO_RENDER_DIAGNOSTICS',JSON.stringify({
    width:canvas.width,height:canvas.height,scheduler:cameraClock?'camera-frame':'animation-frame',...stats.summary(),inputStart,inputEnd,
    stampTileAnalysisMs:Math.round(tileAnalysisMs*100)/100,
    ...videoPreviewDelta(inputStart,inputEnd)
  }));
 }};
}
function toLocalTime(date:Date):string{
 const pad=(n:number)=>String(n).padStart(2,'0');
 return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

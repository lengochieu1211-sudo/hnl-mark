/** Geometry for live four-edge overlay. All points use the camera raster after
 * any digital crop (the same crop used to save the shutter JPEG).
 * The overlay is drawn in the unscaled object-contain rectangle: with digital
 * zoom the preview is CSS-scaled, so the crop already accounts for that scale.
 */
export type LivePoint={x:number;y:number};
export type LiveQuad=[LivePoint,LivePoint,LivePoint,LivePoint];
export type LiveFrameRect={left:number;top:number;width:number;height:number};
const finitePositive=(value:number)=>Number.isFinite(value)&&value>0;

export function scannerLiveContainRect(
 viewportWidth:number,viewportHeight:number,rasterWidth:number,rasterHeight:number
):LiveFrameRect|null{
 if(![viewportWidth,viewportHeight,rasterWidth,rasterHeight].every(finitePositive))return null;
 const scale=Math.min(viewportWidth/rasterWidth,viewportHeight/rasterHeight);
 const width=rasterWidth*scale,height=rasterHeight*scale;
 return {left:(viewportWidth-width)/2,top:(viewportHeight-height)/2,width,height};
}

export function scannerLiveSourceCrop(rawWidth:number,rawHeight:number,softwareZoom:number):LiveFrameRect{
 if(![rawWidth,rawHeight,softwareZoom].every(finitePositive))throw Error('Camera chưa có kích thước hợp lệ');
 const zoom=Math.max(1,Math.min(8,softwareZoom));
 const width=rawWidth/zoom,height=rawHeight/zoom;
 return {left:(rawWidth-width)/2,top:(rawHeight-height)/2,width,height};
}

/** Mean normalized distance between two sets of corners. Treat a large sudden
 * jump as a new candidate, not as a confidently tracked document. */
export function scannerLiveQuadDelta(a:LiveQuad,b:LiveQuad):number{
 return a.reduce((sum,p,i)=>sum+Math.hypot(p.x-b[i].x,p.y-b[i].y),0)/4;
}

export function scannerLiveBlendQuad(previous:LiveQuad,next:LiveQuad,weight=.45):LiveQuad{
 const alpha=Math.max(0,Math.min(1,weight));
 return previous.map((p,i)=>({x:p.x+(next[i].x-p.x)*alpha,y:p.y+(next[i].y-p.y)*alpha})) as LiveQuad;
}

/** Require all four corners to agree. A single jumping corner must not be
 * hidden by the average across the other three. */
export function scannerLiveMaxDelta(a:LiveQuad,b:LiveQuad):number{
 return Math.max(...a.map((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y)));
}
export function scannerLiveQuadsAgree(a:LiveQuad,b:LiveQuad):boolean{
 return scannerLiveQuadDelta(a,b)<.055&&scannerLiveMaxDelta(a,b)<.085;
}
/** Hold subpixel-sized jitter, follow modest motion smoothly, and avoid
 * trailing a document that is genuinely moving across the live frame. */
export function scannerLiveStabilizeQuad(previous:LiveQuad,next:LiveQuad):LiveQuad{
 const delta=scannerLiveMaxDelta(previous,next);
 if(delta<=.004)return previous;
 return scannerLiveBlendQuad(previous,next,delta>=.04?.8:delta>=.015?.55:.3);
}

/** Live analysis may advance only on a new, valid media timestamp. */
export function scannerLiveFrameFresh(time:number,lastTime:number):boolean{
 return Number.isFinite(time)&&time>=0&&time>lastTime;
}

/** A real presented-frame callback, when supported, is stronger evidence than the
 * media playback clock. Only one callback is awaited per detector iteration. */
export type ScannerFrameStamp={mediaTime:number;presentedFrames:number|null;kind:'presented'|'clock'};
type ScannerFrameSource={currentTime:number;
 requestVideoFrameCallback?:(callback:(now:number,meta:{mediaTime:number;presentedFrames:number})=>void)=>number;
 cancelVideoFrameCallback?:(handle:number)=>void};
export function waitForScannerFrame(video:ScannerFrameSource,lastTime:number,lastPresented:number,signal:AbortSignal,timeoutMs=500):Promise<ScannerFrameStamp|null>{
 if(signal.aborted)return Promise.resolve(null);
 // Older engines retain the existing clock-only compatibility path.
 if(typeof video.requestVideoFrameCallback!=='function'){
  return Promise.resolve(scannerLiveFrameFresh(video.currentTime,lastTime)?{mediaTime:video.currentTime,presentedFrames:null,kind:'clock'}:null);
 }
 return new Promise(resolve=>{
  let settled=false,handle:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const finish=(stamp:ScannerFrameStamp|null)=>{
   if(settled)return;settled=true;
   if(timer!==undefined)clearTimeout(timer);
   signal.removeEventListener('abort',abort);
   if(handle!==undefined)try{video.cancelVideoFrameCallback?.(handle);}catch{}
   resolve(stamp);
  };
  const abort=()=>finish(null);
  signal.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>finish(null),Math.max(20,Math.min(1500,timeoutMs)));
  try{
   // Never substitute an advancing clock after a supported callback stalls.
   handle=video.requestVideoFrameCallback!((_now,meta)=>{
    if(signal.aborted||!Number.isFinite(meta.mediaTime)||meta.mediaTime<0||
     !Number.isSafeInteger(meta.presentedFrames)||meta.presentedFrames<=lastPresented)return finish(null);
    finish({mediaTime:meta.mediaTime,presentedFrames:meta.presentedFrames,kind:'presented'});
   });
   if(settled&&handle!==undefined)try{video.cancelVideoFrameCallback?.(handle);}catch{}
  }catch{finish(null);}
 });
}

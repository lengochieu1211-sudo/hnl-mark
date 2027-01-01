import {cameraCenterCrop} from './cameraFrameGeometry.ts';

export type WebPreviewMode='direct'|'compatible';
export function defaultWebPreviewMode(userAgent:string,platform:string,touchPoints:number):WebPreviewMode{
 return /iPhone|iPad|iPod/i.test(userAgent)||(platform==='MacIntel'&&touchPoints>1)?'compatible':'direct';
}
export function compatiblePreviewGeometry(rawW:number,rawH:number,cssW:number,cssH:number,dpr:number,zoom:number){
 if(![rawW,rawH,cssW,cssH].every(v=>Number.isFinite(v)&&v>0))return null;
 const crop=cameraCenterCrop(rawW,rawH,cssW/cssH),z=Math.max(1,Math.min(5,Number.isFinite(zoom)?zoom:1));
 const sw=crop.width/z,sh=crop.height/z;
 // Render up to the actual source crop and physical screen pixels; do not
 // enlarge a small source, or use the earlier 360/720px HD working surface.
 const pixelRatio=Math.max(1,Math.min(3,Number.isFinite(dpr)?dpr:1));
 const width=Math.max(1,Math.round(Math.min(sw,cssW*pixelRatio,1920)));
 const height=Math.max(1,Math.round(width*sh/sw));
 const scale=Math.min(1,1920/height);
 return {sx:crop.x+(crop.width-sw)/2,sy:crop.y+(crop.height-sh)/2,sw,sh,
  width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
type Settings={zoom:number;front:boolean};
/** A separate, opaque, screen-sized canvas bypasses Safari's media-element
 * compositor. No pixel readback, sharpening, stream changes or capture
 * substitution. The native video stays mounted and visible underneath.
 * A stalled/error/hidden canvas yields to raw video instead of freezing. */
export function startCompatiblePreview(video:HTMLVideoElement,canvas:HTMLCanvasElement,frame:HTMLElement,
 settings:()=>Settings,onError:()=>void){
 let stopped=false,timer=0,lastTime=Number.NaN,lastKey='',lastPaint=0;
 const hide=()=>{canvas.style.visibility='hidden';};
 hide();
 const ctx=canvas.getContext('2d',{alpha:false});
 const stop=()=>{stopped=true;window.clearTimeout(timer);hide();};
 if(!ctx){onError();return stop;}
 const draw=()=>{
   if(stopped)return;
   const now=performance.now();
   try{
     if(document.hidden||video.paused||video.readyState<2||video.videoWidth<=0||video.videoHeight<=0){
       hide();lastTime=Number.NaN;lastKey='';
     }else{
       const {zoom,front}=settings(),r=frame.getBoundingClientRect();
       const g=compatiblePreviewGeometry(video.videoWidth,video.videoHeight,r.width,r.height,window.devicePixelRatio,zoom);
       const key=g?JSON.stringify([g,front]):'';
       if(g&&(video.currentTime!==lastTime||key!==lastKey)){
         if(video.currentTime!==lastTime)lastPaint=now;
         if(canvas.width!==g.width||canvas.height!==g.height){canvas.width=g.width;canvas.height=g.height;}
         ctx.setTransform(front?-1:1,0,0,1,front?g.width:0,0);
         ctx.drawImage(video,g.sx,g.sy,g.sw,g.sh,0,0,g.width,g.height);
         ctx.setTransform(1,0,0,1,0,0);
         lastTime=video.currentTime;lastKey=key;
         canvas.style.visibility=now-lastPaint<850?'visible':'hidden';
       } else if(!g||now-lastPaint>=850)hide();
     }
     // Limit work, not raster detail, when rendering is expensive.
     timer=window.setTimeout(draw,document.hidden?250:Math.max(33,Math.min(125,(performance.now()-now)*2)));
   }catch{stop();onError();}
 };
 draw();return stop;
}

/** Scanner-only, non-destructive orientation and color transformations.
 * Editing operates on a derived view. ScanPage.original is never replaced.
 * Order is significant: ops are applied sequentially to the displayed image.
 */
export type ScanImageOp='cw'|'ccw'|'flip-h'|'flip-v';
export type ScanPoint={x:number;y:number};
export type ScanQuad=[ScanPoint,ScanPoint,ScanPoint,ScanPoint];
export type ScanColorAdjust={brightness:number;contrast:number;saturation:number};
export const DEFAULT_SCAN_COLOR:ScanColorAdjust={brightness:100,contrast:100,saturation:100};
export const isScanImageOp=(value:unknown):value is ScanImageOp=>
 value==='cw'||value==='ccw'||value==='flip-h'||value==='flip-v';
/** Reduce all rotate/flip histories to one of the eight square symmetries.
 * This prevents unbounded metadata growth and keeps restored previews stable. */
export function normalizeScanOps(raw:ScanImageOp[]):ScanImageOp[]{
 const allowed=raw.filter(isScanImageOp);
 const signatures=[{x:0,y:0},{x:1,y:0},{x:0,y:1}].map(p=>scanPointAfterOps(p,allowed));
 const choices:ScanImageOp[][]=[[],['cw'],['cw','cw'],['ccw'],['flip-h'],['flip-v'],['cw','flip-h'],['cw','flip-v']];
 const match=choices.find(candidate=>signatures.every((p,i)=>{
  const q=scanPointAfterOps([{x:0,y:0},{x:1,y:0},{x:0,y:1}][i],candidate);
  return Math.abs(p.x-q.x)<1e-10&&Math.abs(p.y-q.y)<1e-10;
 }));
 return match||[];
}
export const safeScanOps=(ops:unknown):ScanImageOp[]=>Array.isArray(ops)?normalizeScanOps(ops.filter(isScanImageOp)):[];
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export function safeScanColor(input?:Partial<ScanColorAdjust>|null):ScanColorAdjust{
 const check=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?clamp(n,0,200):100;
 return {brightness:check(input?.brightness),contrast:check(input?.contrast),saturation:check(input?.saturation)};
}
export function scanPointAfterOp(p:ScanPoint,op:ScanImageOp):ScanPoint{
 if(op==='cw')return{x:1-p.y,y:p.x};
 if(op==='ccw')return{x:p.y,y:1-p.x};
 if(op==='flip-h')return{x:1-p.x,y:p.y};
 return{x:p.x,y:1-p.y};
}
export function scanPointAfterOps(p:ScanPoint,ops:ScanImageOp[]):ScanPoint{
 return ops.reduce((q,op)=>scanPointAfterOp(q,op),p);
}
/** TL,TR,BR,BL must remain in that order after an image transform. */
export function scanQuadAfterOp(corners:ScanQuad,op:ScanImageOp):ScanQuad{
 const permutation:Record<ScanImageOp,number[]>={
  cw:[3,0,1,2],ccw:[1,2,3,0],'flip-h':[1,0,3,2],'flip-v':[3,2,1,0]
 };
 return permutation[op].map(i=>scanPointAfterOp(corners[i],op)) as ScanQuad;
}
export function scanOrientedSize(width:number,height:number,ops:ScanImageOp[]):{width:number;height:number}{
 const odd=ops.reduce((n,op)=>n+Number(op==='cw'||op==='ccw'),0)%2;
 return odd?{width:height,height:width}:{width,height};
}
/** Affine source-pixel -> oriented output-pixel matrix for drawImage(). */
export function scanAffine(width:number,height:number,ops:ScanImageOp[]):[number,number,number,number,number,number]{
 if(width<=0||height<=0)throw Error('Ảnh quét không có kích thước hợp lệ');
 const size=scanOrientedSize(width,height,ops);
 const p=scanPointAfterOps({x:0,y:0},ops);
 const ex=scanPointAfterOps({x:1,y:0},ops);
 const ey=scanPointAfterOps({x:0,y:1},ops);
 return [(ex.x-p.x)*size.width/width,(ex.y-p.y)*size.height/width,
         (ey.x-p.x)*size.width/height,(ey.y-p.y)*size.height/height,
          p.x*size.width,p.y*size.height];
}
/** After orientation, all image geometry and corners share one coordinate space. */
export function drawScannerOriented(ctx:CanvasRenderingContext2D,image:CanvasImageSource,sourceW:number,sourceH:number,ops:ScanImageOp[],scale=1){
 const matrix=scanAffine(sourceW,sourceH,ops);
 ctx.setTransform(matrix[0]*scale,matrix[1]*scale,matrix[2]*scale,matrix[3]*scale,matrix[4]*scale,matrix[5]*scale);
 ctx.drawImage(image,0,0,sourceW,sourceH);
 ctx.setTransform(1,0,0,1,0,0);
}
/** Filter pixels after perspective and preset scan filtering. */
export function adjustScanRgb(r:number,g:number,b:number,input?:Partial<ScanColorAdjust>):[number,number,number]{
 const a=safeScanColor(input),sat=a.saturation/100,contrast=a.contrast/100,bright=a.brightness/100;
 const mid=.2126*r+.7152*g+.0722*b;
 const pixel=(v:number)=>clamp((mid+(v-mid)*sat-127.5)*contrast+127.5,0,255)*bright;
 return [clamp(pixel(r),0,255),clamp(pixel(g),0,255),clamp(pixel(b),0,255)];
}

/** Opt-in document illumination correction after geometric rectification.
 * Spatial background estimation from bright, nearly neutral samples.
 * No external service, OCR, image generation or modification of the source file. */
export type ScanIlluminationMode='shadow'|'clean-paper';
const lum=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;
const abort= (signal?:AbortSignal)=>{if(signal?.aborted)throw Error('Đã hủy xử lý ảnh');};
const yieldUi=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

/** Estimates the upper neutral-paper percentile in fixed normalized tiles.
 * Denser colored/photos and unreliable dark tiles cannot act as paper samples.
 * Bilinear interpolation is confidence weighted; unknown areas fade to no-op.
 * Upper-bound grid and sampling keep scratch memory independent of full size. */
export async function correctScanIllumination(
 pixels:Uint8ClampedArray,w:number,h:number,mode:ScanIlluminationMode,signal?:AbortSignal,amount=100
):Promise<Uint8ClampedArray>{
 abort(signal);
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||pixels.length!==w*h*4)
  throw Error('Sai kích thước dữ liệu ảnh khử bóng');
 const fraction=Number.isFinite(amount)?clamp(amount,0,100)/100:1;
 if(w<24||h<24||fraction===0)return pixels;
 // Approximately 1/24 of the long edge; identical grid at preview/export scale.
 const cols=Math.max(2,Math.round(24*w/Math.max(w,h))),rows=Math.max(2,Math.round(24*h/Math.max(w,h)));
 const hist=new Uint16Array(cols*rows*64),samples=new Uint32Array(cols*rows),neutral=new Uint32Array(cols*rows);
 const stride=Math.max(1,Math.floor(Math.max(w,h)/480));
 let total=0,paper=0;
 for(let y=0;y<h;y+=stride){
  abort(signal);
  const ty=Math.min(rows-1,Math.floor(y*rows/h));
  for(let x=0;x<w;x+=stride){
   const tx=Math.min(cols-1,Math.floor(x*cols/w)),tile=ty*cols+tx,i=(y*w+x)*4;
   if(pixels[i+3]<250)continue;
   total++;samples[tile]++;
   const r=pixels[i],g=pixels[i+1],b=pixels[i+2],l=lum(r,g,b),spread=Math.max(r,g,b)-Math.min(r,g,b);
   // Exclude deep ink and strong chroma; a moderately shadowed white sheet can still qualify.
   if(l<62||spread>Math.min(42,15+l*.17))continue;
   neutral[tile]++;paper++;hist[tile*64+Math.min(63,Math.floor(l/4))]++;
  }
  if(y%(32*stride)===0)await yieldUi();
 }
 // A primarily colored or very dark photograph is not reliable paper.
 if(!total||paper/total<.42)return pixels;
 const bg=new Float32Array(cols*rows),trust=new Float32Array(cols*rows);
 for(let t=0;t<bg.length;t++){
  const fraction=neutral[t]/Math.max(1,samples[t]);
  if(neutral[t]<5||fraction<.24)continue;
  const rank=Math.ceil(neutral[t]*.76);let acc=0,bin=0;
  for(;bin<63;bin++){acc+=hist[t*64+bin];if(acc>=rank)break;}
  const estimate=bin*4+2;
  if(estimate<76)continue;
  bg[t]=estimate;
  trust[t]=clamp((fraction-.24)/.34,0,1);
 }
 const trusted=Array.from(trust).filter(v=>v>.4).length;
 if(trusted<Math.max(3,bg.length*.3))return pixels;
 const target=mode==='clean-paper'?248:237;
 const strength=(mode==='clean-paper'?1:.88)*fraction;
 const maxGain=mode==='clean-paper'?2:1.8;
 // Precompute x interpolation indices, then use only four field samples/pixel.
 const x0=new Uint16Array(w),x1=new Uint16Array(w),xf=new Float32Array(w);
 for(let x=0;x<w;x++){
  const g=clamp((x+.5)*cols/w-.5,0,cols-1);
  x0[x]=Math.floor(g);x1[x]=Math.min(cols-1,x0[x]+1);xf[x]=g-x0[x];
 }
 for(let y=0;y<h;y++){
  abort(signal);
  const gy=clamp((y+.5)*rows/h-.5,0,rows-1),cy=Math.floor(gy),ny=Math.min(rows-1,cy+1),fy=gy-cy;
  for(let x=0;x<w;x++){
   const i=(y*w+x)*4;if(pixels[i+3]<250)continue;
   const a=cy*cols+x0[x],b=cy*cols+x1[x],c=ny*cols+x0[x],d=ny*cols+x1[x],fx=xf[x];
   const wa=(1-fy)*(1-fx)*trust[a],wb=(1-fy)*fx*trust[b],wc=fy*(1-fx)*trust[c],wd=fy*fx*trust[d],conf=wa+wb+wc+wd;
   if(conf<.18)continue;
   const field=(wa*bg[a]+wb*bg[b]+wc*bg[c]+wd*bg[d])/conf;
   if(field>=target||field<76)continue;
   const r=pixels[i],g=pixels[i+1],blue=pixels[i+2],l=lum(r,g,blue),high=Math.max(r,g,blue),spread=high-Math.min(r,g,blue);
   // Avoid whitening dark letters, dark QR codes, photographs, or vivid stamps.
   const ink=clamp((l/field-.16)/.52,0,1);
   const chroma=1-.8*clamp((spread-15)/60,0,1);
   const gain=1+(Math.min(maxGain,target/field)-1)*strength*clamp(conf/.8,0,1)*ink*chroma;
   // Preserve hue: scale all RGB channels alike, do not clip only one channel.
   const safeGain=Math.min(gain,255/Math.max(1,high));
   pixels[i]=r*safeGain;pixels[i+1]=g*safeGain;pixels[i+2]=blue*safeGain;
  }
  if(y%32===0)await yieldUi();
 }
 abort(signal);return pixels;
}


/** Print presets are optional derivatives, never the archival master.
 * Grayscale uses a monotone tone curve, not a hard binary cutoff. Color mode
 * makes near-neutral paper brighter while protecting chromatic stamps/marks. */
export type ScanPrintMode='print-color'|'print-gray';
export const isScanPrintMode=(value:unknown):value is ScanPrintMode=>value==='print-color'||value==='print-gray';
const PRINT_TONE_POINTS=[[0,0],[48,24],[96,59],[144,122],[192,207],[230,250],[248,255],[255,255]] as const;
const PRINT_TONE=Uint8Array.from({length:256},(_,value)=>{
 let i=1;while(i<PRINT_TONE_POINTS.length-1&&value>PRINT_TONE_POINTS[i][0])i++;
 const [a,b]=PRINT_TONE_POINTS[i-1],[c,d]=PRINT_TONE_POINTS[i];
 return Math.round(b+(d-b)*(value-a)/(c-a));
});
export async function applyScanPrintTone(pixels:Uint8ClampedArray,w:number,h:number,mode:ScanPrintMode,signal?:AbortSignal,amount=100):Promise<Uint8ClampedArray>{
 abort(signal);
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||pixels.length!==w*h*4)
  throw Error('Sai kích thước dữ liệu ảnh in');
 const fraction=Number.isFinite(amount)?clamp(amount,0,100)/100:1;
 if(mode==='print-color'&&fraction===0)return pixels;
 for(let y=0;y<h;y++){
  abort(signal);
  for(let x=0;x<w;x++){
   const i=(y*w+x)*4;if(pixels[i+3]<250)continue;
   const r=pixels[i],g=pixels[i+1],b=pixels[i+2],l=lum(r,g,b),
    hi=Math.max(r,g,b),lo=Math.min(r,g,b),v=PRINT_TONE[Math.round(l)];
   if(mode==='print-gray'){pixels[i]=pixels[i+1]=pixels[i+2]=l+(v-l)*fraction;continue;}
   const neutral=1-clamp((hi-lo-10)/38,0,1);
   // Protect saturated regions; a common channel gain avoids hue shifts.
   const target=l+(v-l)*(.24+.76*neutral);
   const gain=clamp(target/Math.max(l,1),0,255/Math.max(hi,1));
   // Only nearly neutral highlights can converge to white. Dark strokes stay dark.
   const whiten=neutral*neutral*clamp((l-224)/24,0,1);
   pixels[i]=r+(r*gain+(255-r*gain)*whiten-r)*fraction;
   pixels[i+1]=g+(g*gain+(255-g*gain)*whiten-g)*fraction;
   pixels[i+2]=b+(b*gain+(255-b*gain)*whiten-b)*fraction;
  }
  if(y%40===0)await yieldUi();
 }
 abort(signal);return pixels;
}

/** Temporary PDF-only settings. The stored preference contains numeric controls,
 * never images, metadata, filenames or any document content. */
export type ScanPrintProfile={
 strength:number; brightness:number; contrast:number; sharpness:number|null; quality:'standard'|'high';
};
export const DEFAULT_PRINT_PROFILE:Readonly<ScanPrintProfile>=Object.freeze({
 strength:100,brightness:100,contrast:100,sharpness:null,quality:'high'
});
export const SCAN_PRINT_PROFILE_KEY='hnlmark.scan.print-profile.v1';
const bounded=(v:unknown,lo:number,hi:number,fallback:number)=>
 typeof v==='number'&&Number.isFinite(v)?Math.round(Math.max(lo,Math.min(hi,v))):fallback;
export function safePrintProfile(input:unknown):ScanPrintProfile{
 const p=input&&typeof input==='object'?input as Partial<ScanPrintProfile>:{};
 return {strength:bounded(p.strength,0,100,100),brightness:bounded(p.brightness,85,115,100),
  contrast:bounded(p.contrast,80,120,100),sharpness:typeof p.sharpness==='number'&&Number.isFinite(p.sharpness)?
   bounded(p.sharpness,0,100,65):null,quality:p.quality==='standard'?'standard':'high'};
}
export function readPrintProfile(storage?:Pick<Storage,'getItem'>):ScanPrintProfile{
 try{return safePrintProfile(JSON.parse((storage??localStorage).getItem(SCAN_PRINT_PROFILE_KEY)||'null'));}
 catch{return {...DEFAULT_PRINT_PROFILE};}
}
export function savePrintProfile(profile:ScanPrintProfile,storage?:Pick<Storage,'setItem'>):boolean{
 try{(storage??localStorage).setItem(SCAN_PRINT_PROFILE_KEY,JSON.stringify(safePrintProfile(profile)));return true;}
 catch{return false;}
}

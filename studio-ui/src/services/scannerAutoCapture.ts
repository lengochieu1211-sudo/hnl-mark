/** Offline, conservative automatic shutter. No image bytes leave the device.
 * The thresholds are starter values for downsampled luma, not a guarantee of OCR quality. */
import type {LiveQuad} from './scannerLiveEdges';
export type ScannerAutoEvidence={signature:Uint8Array;quad:LiveQuad|null;mean:number;contrast:number;detail:number;edgeFraction:number};
export type ScannerAutoStatus='searching'|'moving'|'light'|'blur'|'holding'|'ready'|'next'|'paused';
export type ScannerAutoState={last:ScannerAutoEvidence|null;anchor:ScannerAutoEvidence|null;since:number;count:number;at:number;
 latched:boolean;captured:Uint8Array|null;missing:number};
export type ScannerAutoRequest={evidence:ScannerAutoEvidence;geometry:string;sampledAt:number};
const GRID_X=24,GRID_Y=18;
const luma=(data:Uint8ClampedArray,i:number)=>(data[i]*77+data[i+1]*150+data[i+2]*29)/256;
const delta=(a:LiveQuad,b:LiveQuad)=>Math.max(...a.map((q,i)=>Math.hypot(q.x-b[i].x,q.y-b[i].y)));
export const freshScannerAutoState=():ScannerAutoState=>({last:null,anchor:null,since:0,count:0,at:0,latched:false,captured:null,missing:0});
/** Reset only the live dwell. Keep the last-capture latch across pauses,
 * zoom/focus changes, mode changes, and transient detector errors. */
export const pauseScannerAuto=(s:ScannerAutoState):ScannerAutoState=>({...s,last:null,anchor:null,since:0,count:0,at:0,missing:0});
export const markScannerAutoCaptured=(s:ScannerAutoState,evidence:ScannerAutoEvidence|null):ScannerAutoState=>
 ({...pauseScannerAuto(s),latched:true,captured:evidence?evidence.signature.slice():null});
export function scannerAutoSceneDelta(a:Uint8Array,b:Uint8Array):number{
 if(a.length!==GRID_X*GRID_Y||a.length!==b.length)return 1;
 let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
 return sum/(a.length*255);
}
export function measureScannerAutoFrame(frame:Pick<ImageData,'width'|'height'|'data'>,quad:LiveQuad|null):ScannerAutoEvidence{
 const {width:w,height:h,data}=frame;
 if(w<32||h<32||data.length!==w*h*4)throw Error('Khung quét tự động không hợp lệ');
 const sample=(x:number,y:number)=>luma(data,(Math.max(0,Math.min(h-1,Math.round(y)))*w+
  Math.max(0,Math.min(w-1,Math.round(x))))*4);
 const signature=new Uint8Array(GRID_X*GRID_Y);
 for(let y=0;y<GRID_Y;y++)for(let x=0;x<GRID_X;x++){
  let sum=0;for(const dy of [.25,.75])for(const dx of [.25,.75])
   sum+=sample((x+dx)*w/GRID_X,(y+dy)*h/GRID_Y);
  signature[y*GRID_X+x]=Math.round(sum/4);
 }
 if(!quad)return {signature,quad:null,mean:0,contrast:0,detail:0,edgeFraction:0};
 // Sample document interior only, never the high-contrast outer border or desk.
 // Bilinear quad interpolation is adequate for quality estimation, not for export.
 let total=0,total2=0,lap2=0,edges=0,n=0;
 for(let iy=0;iy<32;iy++)for(let ix=0;ix<48;ix++){
  const u=.10+.80*(ix+.5)/48,v=.10+.80*(iy+.5)/32;
  const x=((1-v)*((1-u)*quad[0].x+u*quad[1].x)+v*((1-u)*quad[3].x+u*quad[2].x))*(w-1);
  const y=((1-v)*((1-u)*quad[0].y+u*quad[1].y)+v*((1-u)*quad[3].y+u*quad[2].y))*(h-1);
  const c=sample(x,y),l=sample(x-1,y),r=sample(x+1,y),t=sample(x,y-1),b=sample(x,y+1);
  const lap=4*c-l-r-t-b;
  total+=c;total2+=c*c;lap2+=lap*lap;n++;
  if(Math.abs(l-r)+Math.abs(t-b)>24)edges++;
 }
 return {signature,quad,mean:total/n,contrast:Math.sqrt(Math.max(0,total2/n-(total/n)**2)),detail:Math.sqrt(lap2/n),edgeFraction:edges/n};
}
/** Auto rejects very small or clipped documents even if the general detector
 * has an estimate. Manual capture still accepts such frames for editing. */
export function scannerAutoQuadEligible(q:LiveQuad|null):boolean{
 if(!q||q.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<.012||p.x>.988||p.y<.012||p.y>.988))return false;
 const area=Math.abs(q.reduce((sum,p,i)=>{const n=q[(i+1)%4];return sum+p.x*n.y-n.x*p.y;},0))/2;
 return area>=.12;
}
const quality=(e:ScannerAutoEvidence):'light'|'blur'|null=>{
 if(![e.mean,e.contrast,e.detail,e.edgeFraction].every(Number.isFinite))return 'blur';
 if(e.mean<32||e.mean>247)return 'light';
 if(e.detail<10||e.contrast<9||e.edgeFraction<.012)return 'blur';
 return null;
};
const motionOK=(a:ScannerAutoEvidence,b:ScannerAutoEvidence)=>!!a.quad&&!!b.quad&&
 delta(a.quad,b.quad)<=.018&&scannerAutoSceneDelta(a.signature,b.signature)<=.026;
export function advanceScannerAuto(state:ScannerAutoState,e:ScannerAutoEvidence,now:number,
 available:boolean):{state:ScannerAutoState;status:ScannerAutoStatus;capture:boolean}{
 const out=(s:ScannerAutoState,status:ScannerAutoStatus,capture=false)=>({state:s,status,capture});
 if(!available||!Number.isFinite(now))return out(pauseScannerAuto(state),'paused');
 if(state.latched){
  // Two separate missing-document samples + visible scene change. A one-frame
  // detector failure on the same stationary page must not re-arm the shutter.
  const absent=!e.quad&&(!state.captured||scannerAutoSceneDelta(state.captured,e.signature)>.045);
  const contiguous=state.at>0&&now>state.at&&now-state.at<=2800;
  const missing=absent?(contiguous?state.missing+1:1):0;
  if(missing>=2)return out({...freshScannerAutoState(),at:now,last:e},'searching');
  return out({...state,missing,at:now,last:e},'next');
 }
 if(!scannerAutoQuadEligible(e.quad))return out({...pauseScannerAuto(state),at:now,last:e},'searching');
 const bad=quality(e);if(bad)return out({...pauseScannerAuto(state),at:now,last:e},bad);
 const contiguous=state.at>0&&now>state.at&&now-state.at<=2800;
 if(!contiguous||!state.last||!state.anchor||!motionOK(state.last,e)||!motionOK(state.anchor,e))
  return out({...state,last:e,anchor:e,at:now,since:now,count:1},state.anchor&&contiguous?'moving':'holding');
 const next={...state,last:e,at:now,count:state.count+1};
 return next.count>=3&&now-next.since>=900?out(next,'ready',true):out(next,'holding');
}
/** Recheck the actual shutter raster, not a potentially stale/smoothed preview. */
export function scannerAutoFinalFrameMatches(request:ScannerAutoEvidence,actual:ScannerAutoEvidence):boolean{
 return scannerAutoQuadEligible(request.quad)&&scannerAutoQuadEligible(actual.quad)&&!quality(request)&&!quality(actual)&&motionOK(request,actual);
}

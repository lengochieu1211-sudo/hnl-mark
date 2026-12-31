import {flattenDocument,scanWarpOuterCorners,transformScanWarpGrid,validCorners,validScanWarp,
 safeScanQuality,scanSharpnessPercent,saveScanBatchEditIfCurrent,
 type ScanPage,type ScanBatchEdit,type ScanFilter,type ScanQuality} from './documentScanner';
import {safeScanOps,safeScanColor,scanQuadAfterOp,normalizeScanOps,type ScanColorAdjust} from './scannerEdits';
import {detectScannerTextOrientation,textRotationOps} from './scannerTextOrientation';

export type ScanBatchScope='current'|'selected'|'all';
export type ScanBatchQuality={filter:ScanFilter;sharpnessLevel:number;quality:ScanQuality;color?:ScanColorAdjust};
export type ScanBatchResult={status:'saved';page:ScanPage}|{status:'upright'|'uncertain'|'not-ready'|'stale'|'canceled'};
export function scanBatchTargets(visible:ScanPage[],selection:string[],editingId:string|null,scope:ScanBatchScope):ScanPage[]{
 const selected=new Set(selection);
 return visible.filter(p=>scope==='all'||(scope==='current'?p.id===editingId:selected.has(p.id)));
}

/** Per-page OCR/quality, always based on the original and its own saved crop.
 * No OCR result, rotation, or perspective is copied from another page. */
export async function processScanBatchPage(page:ScanPage,kind:'rotate'|'quality',quality:ScanBatchQuality,
 signal:AbortSignal,stillActive:()=>boolean):Promise<ScanBatchResult>{
 const active=()=>!signal.aborted&&stillActive();
 if(!active())return {status:'canceled'};
 if(page.autoProcessPending||!page.original?.size||!validCorners(page.corners)||
  (page.warpGrid&&!validScanWarp(page.corners,page.warpGrid))||
  (!page.processed&&page.detectionConfidence!=='estimated'))return {status:'not-ready'};
 const edit:ScanBatchEdit={corners:page.corners,warpGrid:page.warpGrid,transformOps:page.transformOps,
  filter:page.filter,sharpness:page.sharpness,sharpnessLevel:page.sharpnessLevel,
  renderQuality:page.renderQuality,colorAdjust:page.colorAdjust};
 if(kind==='rotate'){
  const preview=await flattenDocument(page.original,page.corners,'color',signal,
   {operations:page.transformOps,warpGrid:page.warpGrid,sharpness:'off',previewMaxEdge:1100});
  if(!active())return {status:'canceled'};
  const result=await detectScannerTextOrientation(preview,signal);
  if(!active())return {status:'canceled'};
  if(!result.reliable)return {status:'uncertain'};
  if(result.turn===0)return {status:'upright'};
  const ops=textRotationOps(result.turn);
  if(page.warpGrid){
   edit.warpGrid=ops.reduce((grid,op)=>transformScanWarpGrid(grid,op),page.warpGrid);
   edit.corners=scanWarpOuterCorners(edit.warpGrid);
  }else edit.corners=ops.reduce((quad,op)=>scanQuadAfterOp(quad,op),page.corners);
  edit.transformOps=normalizeScanOps([...safeScanOps(page.transformOps),...ops]);
 }else{
  edit.filter=quality.filter;
  edit.sharpnessLevel=Number.isFinite(quality.sharpnessLevel)?Math.round(Math.max(0,Math.min(100,quality.sharpnessLevel))):45;
  edit.sharpness=edit.sharpnessLevel===0?'off':'auto';
  edit.renderQuality=safeScanQuality(quality.quality);
  if(quality.color)edit.colorAdjust=safeScanColor(quality.color);
 }
 if(!active())return {status:'canceled'};
 const jpeg=await flattenDocument(page.original,edit.corners,edit.filter,signal,{
  operations:edit.transformOps,adjustments:edit.colorAdjust,sharpness:edit.sharpness||'off',
  sharpnessLevel:scanSharpnessPercent(edit),warpGrid:edit.warpGrid,renderQuality:edit.renderQuality});
 if(!active())return {status:'canceled'};
 const saved=await saveScanBatchEditIfCurrent(page,edit,jpeg,active);
 return saved?{status:'saved',page:saved}:{status:active()?'stale':'canceled'};
}

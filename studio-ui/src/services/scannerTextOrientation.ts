import {scoreTextDirection,chooseTextDirection,type TextDirectionEvidence,type TextDirectionResult,type TextQuarterTurn} from './scannerTextOrientationScore';
import {drawScannerOriented,scanOrientedSize,type ScanImageOp} from './scannerEdits';
export const textRotationOps=(turn:TextQuarterTurn):ScanImageOp[]=>turn===90?['cw']:turn===180?['cw','cw']:turn===270?['ccw']:[];
const localAssetBase=()=>new URL('./ocr/',document.baseURI).href;
const fallback=(reason:TextDirectionResult['reason']):TextDirectionResult=>({turn:0,reliable:false,reason});
let active=false,initializationFailed=false;
/** Only one local OCR worker, four bounded crops. No OCR value is saved or logged.
 * No network URLs except app-local bundled assets. Failed/ambiguous OCR must not
 * prevent scan capture, geometry processing or export. */
export async function detectScannerTextOrientation(blob:Blob,signal?:AbortSignal):Promise<TextDirectionResult>{
 if(signal?.aborted)return fallback('cancelled');
 if(initializationFailed||typeof Worker==='undefined'||typeof WebAssembly==='undefined')return fallback('unavailable');
 if(active)return fallback('busy');
 active=true;
 let worker:Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>|undefined;
 let bitmap:ImageBitmap|undefined;
 let stopped=false,timer:ReturnType<typeof setTimeout>|undefined;
 let cancel=()=>{};
 const work=async():Promise<TextDirectionResult>=>{
  const {createWorker,OEM,PSM}=await import('tesseract.js');
  if(stopped)return fallback('cancelled');
  const base=localAssetBase();
  const created=await createWorker('vie+eng',OEM.LSTM_ONLY,{
   workerPath:base+'worker.min.js',corePath:base,langPath:base,
   workerBlobURL:false,cacheMethod:'none',gzip:false,logger:()=>{},errorHandler:()=>cancel()
  });
  if(stopped){await created.terminate();return fallback('cancelled');}
  worker=created;
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'180'});
  if(stopped)return fallback('cancelled');
  bitmap=await createImageBitmap(blob);
  if(stopped){bitmap.close();bitmap=undefined;return fallback('cancelled');}
  const scale=Math.min(1,1100/Math.max(bitmap.width,bitmap.height));
  const candidates:TextDirectionEvidence[]=[];
  const canvas=document.createElement('canvas');
  try{
   for(const turn of [0,90,180,270] as const){
    if(stopped)return fallback('cancelled');
    const ops=textRotationOps(turn),size=scanOrientedSize(bitmap.width,bitmap.height,ops);
    canvas.width=Math.max(1,Math.round(size.width*scale));canvas.height=Math.max(1,Math.round(size.height*scale));
    const ctx=canvas.getContext('2d');if(!ctx)return fallback('unavailable');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    drawScannerOriented(ctx,bitmap,bitmap.width,bitmap.height,ops,scale);
    const data=(await worker.recognize(canvas,{rotateAuto:false},{text:true})).data;
    candidates.push(scoreTextDirection(turn,data.text,data.confidence));
   }
   return chooseTextDirection(candidates);
  }finally{canvas.width=canvas.height=1;}
 };
 try{
  const fail=new Promise<TextDirectionResult>(resolve=>{
   cancel=()=>resolve(fallback(signal?.aborted?'cancelled':'unavailable'));
   timer=setTimeout(cancel,45000);
   signal?.addEventListener('abort',cancel,{once:true});
  });
  const result=await Promise.race([work().catch(()=>fallback('unavailable')),fail]);
  // Do not repeatedly spawn workers if local assets failed to initialize.
  if(!worker&&result.reason==='unavailable')initializationFailed=true;
  return result;
 }finally{
  stopped=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
  bitmap?.close();if(worker)await worker.terminate().catch(()=>{});
  active=false;
 }
}

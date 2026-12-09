/** Deadline-based frame pacing. Missed slots are discarded, never replayed.
 * A small tolerance accounts for floating-point and display scheduling jitter. */
export function createVideoFramePacer(fps:number){
 const interval=1000/Math.min(30,Math.max(15,Number.isFinite(fps)?fps:30));
 let deadline:number|null=null;
 return (now:number)=>{
  if(!Number.isFinite(now))return false;
  if(deadline===null)deadline=now;
  if(now+.5<deadline)return false;
  deadline+=Math.max(1,Math.floor((now+.5-deadline)/interval)+1)*interval;
  return true;
 };
}
export function videoCanvasFilter(brightness:number,colorFilter:string){
 const neutral=colorFilter==='none'||colorFilter==='brightness(100%) contrast(100%) saturate(100%)';
 if(brightness===1&&neutral)return 'none';
 return `brightness(${brightness})${neutral?'':' '+colorFilter}`;
}

/** Source timestamps (seconds) are independent of display refresh. Select
 * the nearest target time slot, never replay missed slots or duplicate frames. */
export function createCameraFramePacer(fps:number){
 const rate=Math.min(30,Math.max(15,Number.isFinite(fps)?fps:30));
 let origin:number|null=null,lastTime:number|null=null,lastSlot=-1;
 return (mediaTime:number)=>{
  if(!Number.isFinite(mediaTime)||mediaTime<0)return false;
  if(lastTime!==null&&mediaTime===lastTime)return false;
  if(origin===null||(lastTime!==null&&mediaTime<lastTime)){origin=mediaTime;lastSlot=-1;}
  lastTime=mediaTime;
  const slot=Math.floor((mediaTime-origin)*rate+.5+1e-7);
  if(slot<=lastSlot)return false;
  lastSlot=slot;return true;
 };
}
/** The opaque, unfiltered camera frame already covers the complete canvas.
 * Keep the original black fill in every other geometry/filter case. */
export function canSkipVideoBackground(rawW:number,rawH:number,outputW:number,outputH:number,turn:number,zoom:number,filter:string){
 return turn===0&&zoom===1&&filter==='none'&&rawW===outputW&&rawH===outputH&&rawW>0&&rawH>0;
}

/** Exact source rectangle of the existing center-fill transform, for neutral rear camera. */
export function neutralRearCrop(rawW:number,rawH:number,outW:number,outH:number,zoom:number,turn:number,lens:string,filter:string){
 if(turn!==0||lens!=='rear'||filter!=='none'||![rawW,rawH,outW,outH,zoom].every(Number.isFinite)||Math.min(rawW,rawH,outW,outH,zoom)<=0)return null;
 const scale=Math.max(outW/rawW,outH/rawH),z=Math.max(1,Math.min(5,zoom));
 const w=outW/scale/z,h=outH/scale/z;
 return {x:(rawW-w)/2,y:(rawH-h)/2,w,h};
}

/** Bounded cache eligibility and constant-memory composition timing.
 * Encoded media must be inspected separately, e.g. with ffprobe. */
export const TIMEMARK_CACHE_MAX_PIXELS=1920*1080;
export function canCacheTimemarkLayer(template:string,width:number,height:number,code:string,autoTime:boolean,dateIso:string){
 return template==='timemark'&&width>0&&height>0&&width*height<=TIMEMARK_CACHE_MAX_PIXELS
   &&code.length===14&&(autoTime||Number.isFinite(Date.parse(dateIso)));
}
export function createVideoRenderStats(fps:number){
 const targetFps=Math.min(30,Math.max(15,Number.isFinite(fps)?fps:30));
 const interval=1000/targetFps;
 let count=0,first=0,last=0,sum=0,max=0,maxGap=0,overBudget=0,stampRasters=0;
 const round=(n:number)=>Math.round(n*100)/100;
 return {
   frame(now:number,cost:number){
     if(!Number.isFinite(now)||!Number.isFinite(cost)||cost<0||(count>0&&now<last))return;
     if(count===0)first=now;
     else maxGap=Math.max(maxGap,now-last);
     last=now;count++;sum+=cost;max=Math.max(max,cost);
     if(cost>interval)overBudget++;
   },
   stampRasterized(){stampRasters++;},
   summary(){
     const elapsed=Math.max(0,last-first);
     return {targetFps,composedFrames:count,compositionFps:elapsed>0?round((count-1)*1000/elapsed):null,
       sampleMs:round(elapsed),meanRenderMs:count?round(sum/count):null,maxRenderMs:round(max),
       maxGapMs:round(maxGap),overBudgetFrames:overBudget,stampRasterizations:stampRasters};
   },
 };
}

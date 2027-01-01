/** Safari may pause the preview or stop delivering video frames while rotating.
 * Check actual frame progress, never merely a nonzero videoWidth. Bounded,
 * cancellable and does not open a second camera or touch a recording. */
export function waitForWebPreviewFrame(video:HTMLVideoElement,signal:AbortSignal,timeout=2500):Promise<boolean>{
 return new Promise(resolve=>{
  if(signal.aborted){resolve(false);return;}
  let done=false,callback:number|undefined,interval:ReturnType<typeof setInterval>|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const finish=(ok:boolean)=>{
   if(done)return;done=true;
   if(callback!==undefined)try{video.cancelVideoFrameCallback?.(callback);}catch{}
   if(interval!==undefined)clearInterval(interval);
   if(timer!==undefined)clearTimeout(timer);
   signal.removeEventListener('abort',abort);
   resolve(ok);
  };
  const abort=()=>finish(false);
  signal.addEventListener('abort',abort,{once:true});
  const started=video.currentTime;
  const frameOK=()=>video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0&&!video.paused;
  timer=setTimeout(()=>finish(false),timeout);
  if(typeof video.requestVideoFrameCallback==='function'){
    const check=()=>{if(done)return;if(frameOK())finish(true);else callback=video.requestVideoFrameCallback(check);};
    callback=video.requestVideoFrameCallback(check);
  }else{
    interval=setInterval(()=>{if(frameOK()&&video.currentTime>started+.015)finish(true);},80);
  }
  // Resume the same stream first. The caller owns the bounded reopen if
  // playback remains unavailable; never try repeated background restarts.
  try{void Promise.resolve(video.play()).catch(()=>{});}catch{/* no frame will time out */}
 });
}

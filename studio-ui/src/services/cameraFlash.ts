/** Track-based LED, not a synchronized still strobe. Auto samples once. */
export type CameraFlashMode='auto'|'on'|'off';
export function supportsCameraTorch(track?:MediaStreamTrack|null):boolean{
 try{return !!track&&track.readyState==='live'&&(track.getCapabilities() as MediaTrackCapabilities&{torch?:boolean}).torch===true;}catch{return false;}
}
export function flashNeedsLight(mode:CameraFlashMode,luma:number|null):boolean{
 return mode==='on'||(mode==='auto'&&luma!==null&&Number.isFinite(luma)&&luma<55);
}
export function sampleCameraLuma(video:HTMLVideoElement):number|null{
 try{
  if(video.readyState<2||!video.videoWidth||!video.videoHeight)return null;
  const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
  ctx.drawImage(video,0,0,16,16);const pixels=ctx.getImageData(0,0,16,16).data;
  let total=0;for(let i=0;i<pixels.length;i+=4)total+=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
  return total/(pixels.length/4);
 }catch{return null;}
}
export async function setCameraTorch(track:MediaStreamTrack,enabled:boolean,timeoutMs=1800):Promise<boolean>{
 if(!supportsCameraTorch(track))return false;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const applied=await Promise.race([track.applyConstraints({advanced:[{torch:enabled} as MediaTrackConstraintSet]}).then(()=>true),new Promise<boolean>(resolve=>{timer=setTimeout(()=>{try{track.stop();}catch{}resolve(false);},timeoutMs);})]);
  return applied&&track.readyState==='live'&&(track.getSettings() as MediaTrackSettings&{torch?:boolean}).torch===enabled;
 }catch{return false;}finally{if(timer!==undefined)clearTimeout(timer);}
}

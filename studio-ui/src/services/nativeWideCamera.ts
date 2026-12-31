/** Camera2 fallback for real rear ultra-wide frames when WebView exposes no auxiliary track. */
const bridge=()=>(window as any).HNLAndroidBridge as any;
export const androidWideLens='android-wide';
export function nativeWideAvailable():boolean{try{return !!bridge()?.hasNativeWide?.();}catch{return false;}}
export function nativeWideDiagnostic():string{try{const d=JSON.parse(bridge()?.getNativeWideDiagnostic?.()||'{}');return d.permission===false?'Chưa cấp quyền camera':typeof d.camera2Ids==='number'?'Android cấp '+d.camera2Ids+' camera · '+d.routes+' đường góc rộng':'';}catch{return '';}}
type Status={state:string;sequence:number;rotation:number;captureRotation:number;capturing:boolean;error?:string;zoom?:number;fov?:number};
const delay=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function decode(data:string):Promise<HTMLImageElement>{
 const image=new Image();
 return new Promise((resolve,reject)=>{image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Ảnh Camera2 không đọc được'));image.src='data:image/jpeg;base64,'+data;});
}
function rotate(canvas:HTMLCanvasElement,img:HTMLImageElement,angle:number){
 const a=((angle%360)+360)%360,quarter=a===90||a===270;
 const w=quarter?img.naturalHeight:img.naturalWidth,h=quarter?img.naturalWidth:img.naturalHeight;
 if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas Camera2 không khả dụng');
 ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.translate(w/2,h/2);ctx.rotate(a*Math.PI/180);
 ctx.drawImage(img,-img.naturalWidth/2,-img.naturalHeight/2);ctx.setTransform(1,0,0,1,0,0);
}
export type NativeWideSession={stream:MediaStream;label:string;capture:(quality:number)=>Promise<HTMLCanvasElement>;stop:()=>void};
export async function openNativeWide(edge:number,aborted:()=>boolean,onLost:(message:string)=>void):Promise<NativeWideSession>{
 const b=bridge(),token=String(b?.startNativeWide?.(edge)||'');
 if(!token)throw Error('Android không cho mở camera góc rộng');
 let stopped=false,stream:MediaStream|null=null,timer:ReturnType<typeof setTimeout>|undefined,seq=-1,lastFrame=Date.now();
 const stop=()=>{if(stopped)return;stopped=true;if(timer!==undefined)clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());try{b.stopNativeWide(token);}catch{}};
 const state=():Status=>JSON.parse(b.nativeWideStatus(token));
 const canvas=document.createElement('canvas');
 try{
  const until=Date.now()+12000;let s:Status;
  for(;;){
   if(aborted())throw Error('Đã hủy đổi camera');s=state();
   if(s.state==='error'||s.state==='closed')throw Error(s.error||'Camera2 đã ngắt');
   if(s.state==='ready'){const raw=b.nativeWidePreview(token,seq);if(raw){const img=await decode(raw);rotate(canvas,img,s.rotation);seq=s.sequence;lastFrame=Date.now();break;}}
   if(Date.now()>until)throw Error('Camera2 không phản hồi góc rộng');
   await delay(100);
  }
  if(aborted())throw Error('Đã hủy đổi camera');
  stream=canvas.captureStream(10);
  const frameTrack=stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack|undefined;
  frameTrack?.requestFrame?.();
  const pump=async()=>{
   if(stopped||aborted()){stop();return;}
   try{
    const next=state();if(next.state!=='ready')throw Error(next.error||'Camera2 đã ngắt');
    if(next.sequence>seq){const raw=b.nativeWidePreview(token,seq);if(raw){const img=await decode(raw);if(stopped||aborted())return;rotate(canvas,img,next.rotation);seq=next.sequence;lastFrame=Date.now();frameTrack?.requestFrame?.();}}
   if(next.capturing)lastFrame=Date.now();
    if(Date.now()-lastFrame>4500)throw Error('Camera2 không cập nhật khung ngắm');
   }catch(e){stop();if(!aborted())onLost(String(e));return;}
   if(!stopped)timer=setTimeout(pump,100);
  };
  timer=setTimeout(pump,100);
  const capture=async(quality:number)=>{
   if(stopped||aborted()||!b.nativeWideCapture(token,Math.round(quality)))throw Error('Camera2 chưa sẵn sàng chụp');
   const end=Date.now()+8500;
   while(Date.now()<end&&!stopped&&!aborted()){
    const st=state();if(st.state!=='ready')throw Error(st.error||'Camera2 đã ngắt');
    const raw=b.nativeWideStill(token);if(raw){
     const img=await decode(raw);if(stopped||aborted())throw Error('Đã hủy chụp');
     const result=document.createElement('canvas');rotate(result,img,st.captureRotation);return result;
    }
    if(!st.capturing)throw Error('Camera2 không trả ảnh chụp');
    await delay(120);
   }throw Error('Camera2 chụp quá thời gian');
  };
  return {stream,label:s.zoom&&s.zoom<.99?'Góc rộng '+Number(s.zoom.toFixed(2))+'× (Camera2)':s.fov?'Góc rộng (~'+Math.round(s.fov)+'° • Camera2)':'Góc rộng (Camera2)',capture,stop};
 }catch(e){stop();throw e;}
}

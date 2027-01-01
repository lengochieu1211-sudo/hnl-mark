/** Rear photo lenses: never infer ultrawide from ordinal device ID or fake CSS zoom. */
export type NativeRearLens={id:string;fovDeg:number};
export type RearLensOption={value:string;label:string;wide:boolean};
type ZoomRange={min?:number;max?:number;step?:number};
type CameraSettings=MediaTrackSettings&{zoom?:number};
export const normalRearLens='normal';
export const nativeWideLens='native-wide';
export function photoDeviceId(choice:string):string|undefined{
 return choice.startsWith('device:')&&choice.length>7?choice.slice(7):undefined;
}
export function parseNativeRearLensInfo(raw:string):NativeRearLens[]{
 try{const a=JSON.parse(raw);return Array.isArray(a)?a.filter((x:NativeRearLens)=>typeof x.id==='string'&&x.id.length<=80&&Number.isFinite(x.fovDeg)&&x.fovDeg>0&&x.fovDeg<180).slice(0,16):[];}catch{return [];}
}
export function nativeWideMinimum(track:Pick<MediaStreamTrack,'getCapabilities'>|undefined):number|null{
 try{const z=(track?.getCapabilities() as MediaTrackCapabilities&{zoom?:ZoomRange})?.zoom;
 return typeof z?.min==='number'&&Number.isFinite(z.min)&&z.min>0&&z.min<.99&&typeof z.max==='number'&&z.max>=1?z.min:null;}catch{return null;}
}
const camera2Id=(label:string)=>/^camera2\s+([^,\s]+)(?:\s*,|$)/i.exec(label.trim())?.[1];
export function rearLensOptions(devices:Pick<MediaDeviceInfo,'kind'|'deviceId'|'label'>[],normalId:string,metadata:NativeRearLens[]):RearLensOption[]{
 const ids=new Set<string>();const opts:RearLensOption[]=[];
 const normal=devices.find(d=>d.deviceId===normalId);
 const normalFov=normal?metadata.find(c=>c.id===camera2Id(normal.label))?.fovDeg:undefined;
 for(const d of devices){
  if(d.kind!=='videoinput'||!d.deviceId||d.deviceId===normalId||ids.has(d.deviceId)||!d.label)continue;
  const label=d.label.toLowerCase();
  if(/\b(front|user|selfie)\b|camera trước/.test(label))continue;
  const meta=metadata.find(c=>c.id===camera2Id(d.label));
  const explicitWide=/ultra[\s_-]*wide|super[\s_-]*wide|góc siêu rộng|góc rộng/.test(label);
  const rear=!!meta||/\b(back|rear|environment)\b|camera sau/.test(label)||explicitWide;
  if(!rear)continue;
  const measuredWide=!!meta&&meta.fovDeg>=88&&(normalFov===undefined||meta.fovDeg>=normalFov+12);
  ids.add(d.deviceId);
  opts.push({value:'device:'+d.deviceId,wide:explicitWide||measuredWide,
   label:explicitWide?'Góc rộng · '+(opts.length+1):measuredWide?'Góc rộng (~'+Math.round(meta!.fovDeg)+'°)':'Camera sau '+(opts.length+2)+' · chưa rõ góc'});
 }
 return opts.sort((a,b)=>Number(b.wide)-Number(a.wide));
}
export function confirmedPhotoDevice(track:Pick<MediaStreamTrack,'getSettings'>|undefined,id:string):boolean{
 const st=track?.getSettings();return !!id&&st?.deviceId===id&&st.facingMode!=='user';
}
/** Read back hardware zoom ratio after applying a constraint; advanced constraints can be ignored. */
export async function applyVerifiedNativeWide(track:Pick<MediaStreamTrack,'getCapabilities'|'getSettings'|'applyConstraints'>):Promise<number>{
 const min=nativeWideMinimum(track);if(min===null)throw Error('Camera không cung cấp zoom góc rộng.');
 const constraints={advanced:[{zoom:min} as unknown as MediaTrackConstraintSet]};
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{await Promise.race([track.applyConstraints(constraints),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Camera không phản hồi đổi góc rộng.')),3500);})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
 const actual=(track.getSettings() as CameraSettings).zoom;
 if(typeof actual!=='number'||!Number.isFinite(actual)||actual<=0||actual>=.99||Math.abs(actual-min)>.08)
  throw Error('Không xác nhận được tỷ lệ góc rộng từ camera.');
 return actual;
}

/** Hysteresis at the optical boundary: one switch per gesture, never digital <1. */
export function pinchLensIntent(startZoom:number,ratio:number,isWide:boolean,wideChoice:string|null,switched:boolean):{zoom:number;switchTo?:string;unavailable?:boolean}{
 const effective=startZoom*ratio;
 if(!switched&&!isWide&&effective<.84)
  return wideChoice?{zoom:1,switchTo:wideChoice}:{zoom:1,unavailable:true};
 if(!switched&&isWide&&effective>1.22)return {zoom:1,switchTo:normalRearLens};
 return {zoom:Math.max(1,Math.min(5,effective))};
}

/** Photo-only web negotiation. Request native 4:3 pixels rather than a
 * 16:9 video raster which loses pixels when the portrait viewfinder crops it.
 * Ideals, never exact constraints; actual dimensions must be read from video. */
export function webPhotoDimensions(longEdge:number,portrait:boolean):Pick<MediaTrackConstraints,'width'|'height'>{
 const shortEdge=Math.round(longEdge*3/4);
 return {width:{ideal:portrait?shortEdge:longEdge},height:{ideal:portrait?longEdge:shortEdge}};
}
export async function requestContinuousFocus(track:Pick<MediaStreamTrack,'getCapabilities'|'applyConstraints'|'getSettings'>|undefined):Promise<boolean>{
 try{
  const caps=track?.getCapabilities() as (MediaTrackCapabilities&{focusMode?:string[]})|undefined;
  if(!track||!caps?.focusMode?.includes('continuous'))return false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([track.applyConstraints({advanced:[{focusMode:'continuous'} as MediaTrackConstraintSet]}),
    new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),1200);})]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
  return (track.getSettings() as MediaTrackSettings&{focusMode?:string}).focusMode==='continuous';
 }catch{return false;}
}

import {isAndroidApk} from './deviceBridge';

export async function registerOfflineShell(){
 if(!import.meta.env.PROD||isAndroidApk()||!window.isSecureContext||!('serviceWorker' in navigator))return;
 try{await navigator.serviceWorker.register(new URL('./sw.js',document.baseURI),{updateViaCache:'none'});}
 catch(error){console.warn('HNL Mark: chưa chuẩn bị được ứng dụng để dùng offline',error);}
}
export async function offlineWebStatus(){
 if(isAndroidApk())return {ready:false,persisted:false,supported:false};
 let ready=false,persisted=false;
 try{
   // Confirm this app's worker has the complete shell; older legacy workers
   // on the same origin do not support this probe.
   const controller=navigator.serviceWorker?.controller;
   if(controller)ready=await new Promise<boolean>(resolve=>{
     const channel=new MessageChannel();
     let timer:ReturnType<typeof setTimeout>;
     const finish=(value:boolean)=>{clearTimeout(timer);channel.port1.close();resolve(value);};
     timer=setTimeout(()=>finish(false),2000);
     channel.port1.onmessage=event=>finish(event.data?.ready===true&&String(event.data?.version).startsWith('hnlmark-studio-shell-'));
     try{controller.postMessage('HNL_MARK_OFFLINE_STATUS',[channel.port2]);}catch{finish(false);}
   });
 }catch{}
 try{persisted=await navigator.storage?.persisted?.()||false;}catch{}
 return {ready,persisted,supported:typeof navigator.storage?.persist==='function'};
}
export async function requestOfflinePersistence(){
 try{if(typeof navigator.storage?.persist==='function')return await navigator.storage.persist();}catch{}
 return false;
}

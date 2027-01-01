import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const dist=resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);}
const files=walk(dist).map(file=>relative(dist,file).split('\\').join('/')).filter(file=>file!=='sw.js'&&!file.endsWith('.map')).sort();
if(!files.includes('index.html')||!files.some(x=>x.endsWith('.js')))throw Error('Incomplete HNL Mark web build');
const hash=createHash('sha256');
for(const file of files){hash.update(file+'\0');hash.update(readFileSync(join(dist,file)));}
const version=hash.digest('hex').slice(0,24);
// User content stays in IndexedDB; cache ONLY immutable, built application assets.
// Cache installation is all-or-nothing. No forced reload on upgrade; the new
// worker waits until existing tabs close to avoid mismatching chunks.
const source=`/* HNL Mark offline app shell; generated from exact build */
const NAME='hnlmark-studio-shell-${version}';
const PREFIX='hnlmark-studio-shell-';
const URLS=${JSON.stringify(files)}.map(path=>new URL(path,self.registration.scope).href);
const SHELL=new URL('index.html',self.registration.scope).href;
const ROOT=new URL('./',self.registration.scope).href;
const ALLOWED=new Set(URLS);
// Cache only exact known static URLs; use the same matching policy on install,
// readiness and request. A header variation for a static asset is not a miss.
// Safari/WebKit may reject or silently fail disk-backed CacheStorage.
// A separate versioned IndexedDB shell store can preserve static bytes without
// touching, migrating or clearing the user's media databases.
const DB='hnlmark-static-shell-v1', STORE='assets';
let dbPromise;
function shellDb(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const q=indexedDB.open(DB,1);
   q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains(STORE))q.result.createObjectStore(STORE,{keyPath:'id'});};
   q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 }).catch(error=>{dbPromise=null;throw error;});
 return dbPromise;
}
const key=url=>NAME+'|'+url;
async function bytesGet(url){
 const db=await shellDb();
 return new Promise((resolve,reject)=>{const q=db.transaction(STORE).objectStore(STORE).get(key(url));q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
}
async function bytesPut(url,response){
 const bytes=await response.arrayBuffer();
 if(!bytes.byteLength)throw Error('Empty static asset '+new URL(url).pathname);
 const record={id:key(url),version:NAME,type:response.headers.get('content-type')||'application/octet-stream',bytes};
 const db=await shellDb();
 await new Promise((resolve,reject)=>{const t=db.transaction(STORE,'readwrite');t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error);t.objectStore(STORE).put(record);});
}
async function clearShellRows(predicate){
 const db=await shellDb();
 await new Promise((resolve,reject)=>{const t=db.transaction(STORE,'readwrite');t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error);
  const q=t.objectStore(STORE).openCursor();q.onsuccess=()=>{const c=q.result;if(!c)return;if(predicate(c.value.version))c.delete();c.continue();};});
}
async function cacheOpen(){try{return await caches.open(NAME);}catch{return null;}}
async function match(cache,url){
 try{const response=await cache?.match(url,{ignoreVary:true});if(response?.ok)return response;}catch{}
 try{const entry=await bytesGet(url);if(entry?.bytes?.byteLength)return new Response(entry.bytes,{headers:{'Content-Type':entry.type}});}catch{}
 return undefined;
}
async function missingAssets(cache){
 const missing=[];
 for(const url of URLS)if(!(await match(cache,url))?.ok)missing.push(url);
 return missing;
}
async function putAsset(cache,url,forceBytes=false){
 const response=await fetch(new Request(url,{cache:'reload',credentials:'same-origin'}));
 if(!response.ok||response.type==='opaque')throw Error('Cannot cache '+new URL(url).pathname);
 if(!forceBytes&&cache){
   try{await cache.put(url,response.clone());return;}catch{}
 }
 await bytesPut(url,response);
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await cacheOpen();
 try{
   // Limit simultaneous response bodies and verify the complete installed shell.
   for(let i=0;i<URLS.length;i+=3)
     await Promise.all(URLS.slice(i,i+3).map(url=>putAsset(cache,url)));
   let missing=await missingAssets(cache);
   // If CacheStorage claimed success but did not retain a static file, use
   // the byte store instead. This retry is bounded to this exact build.
   for(const url of missing)await putAsset(cache,url,true);
   missing=await missingAssets(cache);
   if(missing.length)throw Error('Offline shell incomplete: '+missing.map(url=>new URL(url).pathname).join(', '));
 }catch(error){try{await caches.delete(NAME);}catch{}try{await clearShellRows(v=>v===NAME);}catch{}throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 try{for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==NAME)await caches.delete(name);}catch{}
 try{await clearShellRows(v=>v!==NAME);}catch{}
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 if(event.data!=='HNL_MARK_OFFLINE_STATUS'||!event.ports[0])return;
 event.waitUntil((async()=>{
   let ready=false,missing=[];
   try{const cache=await cacheOpen();missing=await missingAssets(cache);ready=missing.length===0;}catch{}
   event.ports[0].postMessage({ready,version:NAME,missing:missing.map(url=>new URL(url).pathname)});
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 if(request.mode==='navigate'&&(request.url===ROOT||request.url===SHELL)){
   event.respondWith(cacheOpen().then(cache=>match(cache,SHELL)).then(found=>found||fetch(request)));return;
 }
 if(ALLOWED.has(request.url))event.respondWith(cacheOpen().then(cache=>match(cache,request.url)).then(found=>found||fetch(request)));
});
`;
writeFileSync(join(dist,'sw.js'),source);
console.log('Offline app shell:',files.length,'local assets',version);

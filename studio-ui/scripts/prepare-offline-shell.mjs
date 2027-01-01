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
const match=(cache,url)=>cache.match(url,{ignoreVary:true});
async function missingAssets(cache){
 const missing=[];
 for(const url of URLS)if(!(await match(cache,url))?.ok)missing.push(url);
 return missing;
}
async function putAsset(cache,url){
 const response=await fetch(new Request(url,{cache:'reload',credentials:'same-origin'}));
 if(!response.ok||response.type==='opaque')throw Error('Cannot cache '+new URL(url).pathname);
 await cache.put(url,response);
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(NAME);
 try{
   // Some WebKit persistent profiles report success for a batch before every
   // entry is readable. Use individual committed puts, then actual match.
   for(let i=0;i<URLS.length;i+=3)
     await Promise.all(URLS.slice(i,i+3).map(url=>putAsset(cache,url)));
   let missing=await missingAssets(cache);
   // One bounded retry of only the absent files, never endless fetching.
   for(const url of missing)await putAsset(cache,url);
   missing=await missingAssets(cache);
   if(missing.length)throw Error('Offline shell incomplete: '+missing.map(url=>new URL(url).pathname).join(', '));
 }catch(error){await caches.delete(NAME);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==NAME)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 if(event.data!=='HNL_MARK_OFFLINE_STATUS'||!event.ports[0])return;
 event.waitUntil((async()=>{
   let ready=false,missing=[];
   try{const cache=await caches.open(NAME);missing=await missingAssets(cache);ready=missing.length===0;}catch{}
   event.ports[0].postMessage({ready,version:NAME,missing:missing.map(url=>new URL(url).pathname)});
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 if(request.mode==='navigate'&&(request.url===ROOT||request.url===SHELL)){
   event.respondWith(caches.open(NAME).then(cache=>match(cache,SHELL)).then(found=>found||fetch(request)));return;
 }
 if(ALLOWED.has(request.url))event.respondWith(caches.open(NAME).then(cache=>match(cache,request.url)).then(found=>found||fetch(request)));
});
`;
writeFileSync(join(dist,'sw.js'),source);
console.log('Offline app shell:',files.length,'local assets',version);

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
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(NAME);
 try{
   // Use a bounded pool: iOS storage/camera already compete for memory.
   for(let i=0;i<URLS.length;i+=6)
     await cache.addAll(URLS.slice(i,i+6).map(url=>new Request(url,{cache:'reload'})));
 }catch(error){await caches.delete(NAME);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==NAME)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 if(event.data!=='HNL_MARK_OFFLINE_STATUS'||!event.ports[0])return;
 event.waitUntil((async()=>{
   let ready=false;
   try{const cache=await caches.open(NAME);const keys=new Set((await cache.keys()).map(req=>req.url));ready=URLS.every(url=>keys.has(url));}catch{}
   event.ports[0].postMessage({ready,version:NAME});
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 if(request.mode==='navigate'&&(request.url===ROOT||request.url===SHELL)){
   event.respondWith(caches.open(NAME).then(cache=>cache.match(SHELL)).then(found=>found||fetch(request)));return;
 }
 if(ALLOWED.has(request.url))event.respondWith(caches.open(NAME).then(cache=>cache.match(request.url)).then(found=>found||fetch(request)));
});
`;
writeFileSync(join(dist,'sw.js'),source);
console.log('Offline app shell:',files.length,'local assets',version);

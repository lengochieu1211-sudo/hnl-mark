// Only bundled assets; no runtime CDN. Vite serves /ocr from public locally
// and copies it into dist. APK packager copies dist recursively.
import {copyFileSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const dir=path.join(root,'public','ocr');
rmSync(dir,{recursive:true,force:true});mkdirSync(dir,{recursive:true});
const files=[
 ['tesseract.js/dist/worker.min.js','worker.min.js'],
 ['tesseract.js/dist/worker.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'],
 ['tesseract.js/LICENSE.md','TESSERACT_JS_LICENSE.md'],
 ['tesseract.js-core/LICENSE','TESSERACT_CORE_LICENSE.txt'],
 ['tesseract.js-core/tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm.js'],
 ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'],
 ['@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz','vie.traineddata'],
 ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata'],
];
const manifest={};
for(const [source,name] of files){
 const src=path.join(root,'node_modules',source),dst=path.join(dir,name);
 // aapt automatically gunzips and renames .gz assets. Use plain traineddata
 // in both Web and Android so the worker always asks for the exact same URL.
 if(source.endsWith('.gz'))writeFileSync(dst,gunzipSync(readFileSync(src)));else copyFileSync(src,dst);
 const bytes=readFileSync(dst);manifest[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
writeFileSync(path.join(dir,'NOTICE.txt'),'Tesseract.js, Tesseract.js-core and Vietnamese/English traineddata: Apache-2.0. Language model source: github.com/tesseract-ocr/tessdata_best and npm @tesseract.js-data/{vie,eng}; redistribution via pinned npm packages. See TESSERACT_JS_LICENSE.md and TESSERACT_CORE_LICENSE.txt.\n');
console.log('PASS locally bundled OCR assets:',Object.values(manifest).reduce((s,x)=>s+x.bytes,0),'bytes');

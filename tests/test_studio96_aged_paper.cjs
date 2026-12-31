/** Deterministic, anonymous synthetic paper scenes. No actual personal documents. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
let ts;try{ts=require('../studio-ui/node_modules/typescript')}catch{ts=require('typescript')}
const base=path.join(__dirname,'../studio-ui/src/services');
function load(name,imports={}){
 const source=fs.readFileSync(path.join(base,name+'.ts'),'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const mod={exports:{}};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:k=>{if(!(k in imports))throw Error('Unexpected '+k);return imports[k]},Uint8Array,Uint32Array,Int32Array,Uint8ClampedArray,Float32Array,Blob,Math,Map,Set,Date,console,Number,Error,Array,setTimeout});
 return mod.exports;
}
const scan=load('documentScanner',{'./scannerEdits':load('scannerEdits'),'./scannerPrintLayout':load('scannerPrintLayout')});
const quad=[[.18,.14],[.81,.17],[.85,.85],[.14,.82]];
const box=[[.17,.14],[.83,.14],[.83,.86],[.17,.86]];
function contains(x,y,q){if(!q)return false;let v=false;for(let i=0,j=3;i<4;j=i++){const a=q[i],b=q[j];if(((a[1]>y)!==(b[1]>y))&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])v=!v;}return v}
function scene(o){
 const w=360,h=460,data=new Uint8ClampedArray(w*h*4),q=o.q===undefined?quad:o.q;
 let seed=123456;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/(w-1),v=y/(h-1),p=4*(y*w+x);
  let inside=contains(u,v,q);
  if(o.torn&&inside&&u<.18&&v>.51&&v<.56)inside=false;
  seed=(1664525*seed+1013904223)>>>0;
  const grain=o.texture=== 'wood'?14*Math.sin(x*.18+y*.008)+8*Math.sin(x*.042+y*.022)
   :o.texture==='cloth'?10*Math.sin(x*.37)+10*Math.cos(y*.28)
   :o.texture==='stone'?13*Math.sin(x*.039+y*.062)+10*Math.cos(x*.063-y*.024)
   :o.texture==='tiles'?((x%65<2||y%80<2)?-25:0):0;
  const noise=(seed/4294967296-.5)*(inside?5:7);
  const shade=(o.shadow||0)*(v-.5);
  let rgb=(inside?o.paper:o.bg).map(n=>n+(inside?0:grain)+noise+shade);
  if(inside){
   if(o.fold&&Math.abs(v-.5)<.025)rgb=rgb.map(n=>n-57);
   if(o.stain&&((u-.26)**2+(v-.74)**2<.010))rgb=[rgb[0]-24,rgb[1]-41,rgb[2]-55];
   if(o.wrinkle&&Math.abs(u-.54-.04*Math.sin(y*.03))<.012)rgb=rgb.map(n=>n-24);
   if(u>.26&&u<.73&&(Math.abs((v-.29)% .065)<.009)&&v>.26&&v<.74)rgb=rgb.map(n=>n-(o.faint?22:73));
  }
  for(let c=0;c<3;c++)data[p+c]=rgb[c];data[p+3]=255;
 }
 return {width:w,height:h,data,quad:q};
}
const cases=[
 ['old-yellow-wood',{paper:[193,178,132],bg:[151,123,85],texture:'wood',stain:true,wrinkle:true}],
 ['faded-yellow-beige',{paper:[213,197,156],bg:[206,190,151],texture:'stone',faint:true}],
 ['yellow-dark-cloth-fold',{q:box,paper:[179,160,112],bg:[69,62,49],texture:'cloth',fold:true,shadow:42}],
 ['old-brown-wood-shadow',{q:box,paper:[156,134,90],bg:[123,98,64],texture:'wood',shadow:45,stain:true}],
 ['old-cream-gray-stone',{paper:[211,202,166],bg:[130,133,130],texture:'stone',wrinkle:true,torn:true}],
 ['faded-paper-light-gray',{paper:[201,200,181],bg:[199,202,194],texture:'cloth',faint:true}],
 ['old-beige-tile',{paper:[214,201,169],bg:[182,179,171],texture:'tiles',stain:true}],
 ['darkold-on-blue-cloth',{q:box,paper:[137,124,85],bg:[61,77,95],texture:'cloth',fold:true}],
 ['plain-wood-no-paper',{q:null,paper:[200,180,130],bg:[145,120,85],texture:'wood'}],
 ['stone-no-paper',{q:null,paper:[200,180,130],bg:[200,188,159],texture:'stone'}],
 ['cloth-no-paper',{q:null,paper:[200,180,130],bg:[175,160,120],texture:'cloth'}],
 ['tile-no-paper',{q:null,paper:[200,180,130],bg:[197,193,178],texture:'tiles'}],
];
for(const [name,o] of cases){
 const p=scene(o),t=Date.now(),r=scan.detectDocumentEdges(p,'paper');
 const err=p.quad&&r.confidence==='estimated'?Math.max(...r.corners.map((v,i)=>Math.hypot(v.x-p.quad[i][0],v.y-p.quad[i][1]))):0;
 console.log(name,r.confidence,'error='+err.toFixed(3),'ms='+String(Date.now()-t));
 if(!p.quad||name==='faded-yellow-beige')assert.equal(r.confidence,'manual',name+' uncertain scene must preserve full image');
 else {assert.equal(r.confidence,'estimated',name);assert.ok(err<.075,name+' excessive corner error '+err);}

}
function ruled(mode){
 const width=520,height=560,data=new Uint8ClampedArray(width*height*4);
 const rows=[.23,.34,.48,.58,.73];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=x/(width-1),v=y/(height-1),warp=mode==='curved'?.054*Math.sin(Math.PI*u):0;
  const ink=mode!=='blank'&&rows.some(y0=>Math.abs(v-y0-warp)<.004);
  const k=(y*width+x)*4;data[k]=ink?68:217;data[k+1]=ink?57:199;data[k+2]=ink?47:166;data[k+3]=255;
 }
 return {width,height,data};
}
const qr=[{x:.12,y:.12},{x:.88,y:.12},{x:.88,y:.88},{x:.12,y:.88}];
const grid=scan.suggestScanWarpFromLines(ruled('curved'),qr);
const vert=ruled('curved'),rotData=new Uint8ClampedArray(vert.data.length);
for(let y=0;y<vert.height;y++)for(let x=0;x<vert.width;x++){
 const a=4*(y*vert.width+x),b=4*(x*vert.height+y);rotData.set(vert.data.subarray(a,a+4),b);
}
const verticalRules=scan.suggestScanWarpFromLines({width:vert.height,height:vert.width,data:rotData},qr);
assert.ok(verticalRules&&verticalRules.axis==='horizontal'&&scan.validScanWarp(qr,verticalRules),'Bent vertical rules suggest horizontal strip grid');
console.log('curved grid',JSON.stringify(grid));
assert.ok(grid&&grid.axis==='vertical'&&scan.validScanWarp(qr,grid),'Curved repeated baselines suggest a valid reversible grid');
assert.equal(scan.suggestScanWarpFromLines(ruled('flat'),qr),null,'Already straight rules must not warp');
assert.equal(scan.suggestScanWarpFromLines(ruled('blank'),qr),null,'No lines must not invent correction');
const bands=scan.scanWarpBands(qr,grid);
let before=0,after=0,N=0;
for(const u of [.2,.4,.6,.8]){
 const v=.34,p=scan.mapScanWarpOutput(u,v,bands,grid.axis);
 const x=(p.x-.12)/.76,y=(p.y-.12)/.76;
 before+=Math.abs(.054*Math.sin(Math.PI*u));
 after+=Math.abs(y-v-.054*Math.sin(Math.PI*x));N++;
}
console.log('Mean line error before/after',before/N,after/N);
assert.ok(after<before*.65,'Suggested grid should straighten the synthetic bowed rule');

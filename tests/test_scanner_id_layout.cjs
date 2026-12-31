/** Exact paper geometry plus real PDF writer integration; no personal images. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('../studio-ui/node_modules/typescript');
const root=path.join(__dirname,'../studio-ui/src/services');
const load=(name,imports={})=>{
 const js=ts.transpileModule(fs.readFileSync(path.join(root,name+'.ts'),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
 }).outputText;
 const mod={exports:{}};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:p=>{if(!(p in imports))throw Error(p);return imports[p];},
  Uint8Array,Uint32Array,Int32Array,Uint8ClampedArray,Float32Array,Blob,Math,Map,Set,Date,console,Number,Error,Array,
  TextEncoder,TextDecoder,setTimeout,createImageBitmap:async(blob)=>({width:blob.size===1?200:856,height:540,close(){}})
 });
 return mod.exports;
};
const layout=load('scannerPrintLayout'),{planIdCardPages,DEFAULT_ID_CARD_LAYOUT:d}=layout;
const scan=load('documentScanner',{'./scannerEdits':load('scannerEdits'),'./scannerPrintLayout':layout});
const pt=n=>n*72/25.4,A4=[pt(210),pt(297)],close=(a,b)=>assert.ok(Math.abs(a-b)<.001,`${a} != ${b}`);
let scenarios=0;
function verify(paper,margin,count,options){
 const pages=planIdCardPages(...paper,pt(margin),count,options),cards=pages.flatMap(p=>p.cards);
 assert.equal(cards.length,count);
 cards.forEach((c,i)=>{assert.equal(c.imageIndex,i);close(c.w,pt(85.60));close(c.h,pt(53.98));});
 let m=options.marginsMm||{left:margin,right:margin,top:margin,bottom:margin};
 for(const page of pages){
  for(const [i,c] of page.cards.entries()){
   assert.ok(c.x+1e-6>=pt(m.left));assert.ok(c.y+1e-6>=pt(m.bottom));
   assert.ok(c.x+c.w<=paper[0]-pt(m.right)+1e-6);assert.ok(c.y+c.h<=paper[1]-pt(m.top)+1e-6);
   for(const other of page.cards.slice(i+1))
    assert.ok(c.x+c.w<=other.x+1e-7||other.x+other.w<=c.x+1e-7||c.y+c.h<=other.y+1e-7||other.y+other.h<=c.y+1e-7,'overlap');
  }
  assert.equal(page.cards.length%options.facesPerPerson,0);
  const minY=Math.min(...page.cards.map(c=>c.y)),maxY=Math.max(...page.cards.map(c=>c.y+c.h));
  if(options.alignY==='top')close(maxY,paper[1]-pt(m.top));
  if(options.alignY==='bottom')close(minY,pt(m.bottom));
  if(options.alignY==='center')close(minY-pt(m.bottom),paper[1]-pt(m.top)-maxY);
  const minX=Math.min(...page.cards.map(c=>c.x)),maxX=Math.max(...page.cards.map(c=>c.x+c.w));
  if(options.alignX==='left')close(minX,pt(m.left));
  if(options.alignX==='right')close(maxX,paper[0]-pt(m.right));
  if(options.alignX==='center')close(minX-pt(m.left),paper[0]-pt(m.right)-maxX);
 }
 scenarios++;return pages;
}
for(const alignY of ['top','center','bottom'])for(const alignX of ['left','center','right']){
 verify(A4,10,1,{...d,facesPerPerson:1,alignY,alignX});
 verify(A4,10,10,{...d,peoplePerPage:4,alignY,alignX});
 verify(A4,10,6,{...d,peoplePerPage:4,peopleColumns:2,pairDirection:'vertical',alignY,alignX});
 verify(A4,10,9,{...d,facesPerPerson:1,peoplePerPage:8,peopleColumns:2,alignY,alignX});
 verify([pt(297),pt(210)],10,9,{...d,facesPerPerson:1,peoplePerPage:6,peopleColumns:3,alignY,alignX});
 verify(A4,10,4,{...d,peoplePerPage:2,alignY,alignX,marginsMm:{top:15,right:7,bottom:20,left:5}});
}
const one=verify(A4,10,2,d)[0].cards,legacy=layout.idCardPrintLayout(...A4,pt(10),2,pt(6));
one.forEach((c,i)=>{close(c.x,legacy[i].x);close(c.y,legacy[i].y);});
const vertical=verify(A4,10,2,{...d,pairDirection:'vertical'})[0].cards;
assert.ok(vertical[0].y>vertical[1].y);close(vertical[0].x,vertical[1].x);
assert.throws(()=>planIdCardPages(...A4,pt(10),3,d),/số ảnh chẵn/);
assert.throws(()=>planIdCardPages(...A4,pt(10),8,{...d,peopleColumns:2,peoplePerPage:4}),/Không đủ chỗ/);
assert.throws(()=>planIdCardPages(pt(148),pt(210),pt(10),2,d),/Không đủ chỗ/);
assert.throws(()=>planIdCardPages(...A4,pt(10),2,{...d,faceGapMm:NaN}),/không hợp lệ/);
assert.throws(()=>planIdCardPages(...A4,pt(10),2,{...d,marginsMm:{top:-1,right:0,bottom:0,left:0}}),/Lề CCCD/);
(async()=>{
 const jpeg=()=>new Blob([Uint8Array.from([255,216,255,217])],{type:'image/jpeg'});
 const opts={paper:'A4',landscape:false,marginMm:10,customWidthMm:210,customHeightMm:297,twoPerPage:false,
  idCardPrintSize:true,idCardLayout:{...d,peoplePerPage:2,alignY:'top'}};
 const pdf=await scan.createScannerPdf(Array.from({length:6},jpeg),opts);
 const body=new TextDecoder('latin1').decode(await pdf.arrayBuffer()),plan=planIdCardPages(...A4,pt(10),6,opts.idCardLayout);
 assert.ok(body.includes('/Count 2'));
 const draws=[...body.matchAll(/q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/Im(\d+) Do Q/g)];
 assert.equal(draws.length,6);
 plan.flatMap(p=>p.cards).forEach((c,i)=>{for(const [j,v] of [c.w,c.h,c.x,c.y].entries())close(Number(draws[i][j+1]),v);});
 assert.equal((body.match(/\/DCTDecode/g)||[]).length,6);
 await assert.rejects(()=>scan.createScannerPdf([jpeg(),jpeg(),jpeg()],opts),/số ảnh chẵn/);
 await assert.rejects(()=>scan.createScannerPdf([new Blob(['x'],{type:'image/jpeg'}),jpeg()],opts),/chưa đúng tỷ lệ/);
 const doc=await scan.createScannerPdf([jpeg(),jpeg()],{...opts,idCardPrintSize:false,twoPerPage:true});
 assert.ok(new TextDecoder().decode(await doc.arrayBuffer()).includes('/Count 1'));
 console.log(`PASS CCCD: ${scenarios} layouts, margins/bounds/no overlap, odd count rejected, PDF matrices equal preview, regular PDF retained`);
})().catch(e=>{console.error(e);process.exitCode=1});

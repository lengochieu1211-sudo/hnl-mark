/** TEST65: real Lucide chevrons on Smart Scan collapsible sections. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let ts;try{ts=require('../studio-ui/node_modules/typescript')}catch{ts=require('typescript')}
const fn=path.join(__dirname,'../studio-ui/src/components/scanner/DocumentScannerScreen.tsx');
const source=fs.readFileSync(fn,'utf8');
const result=ts.transpileModule(source,{fileName:fn,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
assert.equal(result.diagnostics?.length||0,0,'Scanner TSX syntax must parse');
assert.doesNotMatch(source,/⌄/,'Avoid text-glyph caret');
for(const label of ['Nắn giấy bị gấp','Tách nhiều giấy tờ','Xoay / lật ảnh','Sắp xếp trang','Mẹo chỉnh góc','Hướng dẫn','Hướng dẫn chỉnh màu','Lưu ý an toàn dữ liệu']){
 assert.ok(source.includes('<DisclosureSummary title="'+label+'"'),'Shared disclosure required: '+label);
}
assert.equal((source.match(/<DisclosureSummary /g)||[]).length,8);
const shared=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components/common/DisclosureHeader.tsx'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components/common/disclosure.css'),'utf8');
assert.match(shared,/<ChevronDown size=\{16\}/);
assert.match(css,/details\[open\] > \.hnl-disclosure-trigger > \.hnl-disclosure-chevron/);
assert.match(css,/rotate\(180deg\)/);
assert.match(css,/::-webkit-details-marker \{ display: none; \}/);
for(const file of ['scanner/IdCardPrintSettings.tsx','scanner/ScanPrintControls.tsx','stamps/StampsAndSettingsScreen.tsx','editor/ImageEditorScreen.tsx']){
 const body=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components',file),'utf8');
 assert.ok(body.includes('<DisclosureSummary '),'Shared disclosure required: '+file);
}
const accord=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components/common/AccordionSection.tsx'),'utf8');
const exp=fs.readFileSync(path.join(__dirname,'../studio-ui/src/components/export/ExportActionSheet.tsx'),'utf8');
for(const body of [accord,exp]) {
 assert.ok(body.includes('data-hnl-disclosure-trigger="true"')&&body.includes('<DisclosureChevron'),'Shared controlled chevron required');
}
const gradle=fs.readFileSync(path.join(__dirname,'../android/app/build.gradle'),'utf8');
assert.ok(gradle.includes("applicationIdSuffix '.trial2598'")&&gradle.includes('HNLMark STUDIO 98'),'TEST93 APK isolated from TEST92');
console.log('PASS TEST65: consistent Lucide collapse icons and isolated debug APK');

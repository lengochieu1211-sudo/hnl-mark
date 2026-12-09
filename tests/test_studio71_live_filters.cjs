const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const c=read('studio-ui/src/components/camera/CameraApkScreen.tsx'),v=read('studio-ui/src/services/stampedVideoCapture.ts'),app=read('studio-ui/src/App.tsx');
assert.ok(c.includes('aria-label="Bộ lọc camera"')&&c.includes('PHOTO_FILTERS.map'));
assert.ok(c.includes('edits:{...DEFAULT_IMAGE_EDITS,...cameraFilterEdits}'));
assert.ok(c.includes('ctx.filter=`brightness(${exposureFactor})`;'));
assert.ok(c.includes('filter:`brightness(${exposureFactor}) ${cameraColorFilter}`'));
assert.ok(c.includes('aspectRatio,cameraColorFilter)'));
assert.ok(v.indexOf('ctx.filter=')<v.indexOf('ctx.drawImage(video'));
assert.ok(v.indexOf('ctx.restore();')<v.indexOf('drawConfiguredStamp(ctx'));
assert.ok(app.includes('await storeMedia(newPhoto)')&&app.includes('newPhoto.edits'));
assert.ok(c.includes('filterThumbnail')&&c.includes('canvas.toDataURL')&&c.includes('PHOTO_FILTERS.find')&&c.includes('overflow-x-auto'));
// Both paths must explicitly select the filter before drawing camera pixels.
const fast=v.slice(v.indexOf('if(direct){'),v.indexOf('else{',v.indexOf('if(direct){')));
assert.ok(fast.includes("ctx.filter='none';")&&fast.indexOf("ctx.filter='none';")<fast.indexOf('ctx.drawImage(video'));
const fallback=v.slice(v.indexOf('else{',v.indexOf('if(direct){')),v.indexOf("if(config.templateId!=='none')"));
assert.ok(fallback.includes('ctx.filter=frameFilter;')&&fallback.indexOf('ctx.filter=frameFilter;')<fallback.indexOf('ctx.drawImage(video'));
assert.ok(fallback.indexOf('ctx.restore();')>fallback.indexOf('ctx.drawImage(video'));
console.log('PASS TEST71 live photo/video color: original photo preserved, preset metadata and video frame filter before stamp');

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sparseStampTiles} from '../studio-ui/src/services/videoStampTiles.ts';
import {setCameraTorch} from '../studio-ui/src/services/cameraFlash.ts';
for(const [w,h] of [[1440,1080],[1080,1920],[1920,1080],[129,130]]){
 const data=new Uint8ClampedArray(w*h*4);
 for(const [x,y] of [[0,0],[w-1,h-1],[Math.floor(w/2),h-1],[w-1,1]])data[(y*w+x)*4+3]=1;
 const rects=sparseStampTiles(data,w,h,32);assert.ok(rects);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const n=rects.filter(r=>x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h).length;
  assert.ok(n<=1);if(data[(y*w+x)*4+3])assert.equal(n,1);
 }
}
assert.deepEqual(sparseStampTiles(new Uint8ClampedArray(128*128*4),128,128),[]);
assert.equal(sparseStampTiles(new Uint8ClampedArray(128*128*4).fill(255),128,128),null);
assert.equal(sparseStampTiles(new Uint8ClampedArray(4),3840,2160),null);
let stopped=false;
const track={readyState:'live',getCapabilities:()=>({torch:true}),applyConstraints:()=>new Promise(()=>{}),stop(){stopped=true;this.readyState='ended';},getSettings:()=>({torch:true})};
assert.equal(await setCameraTorch(track,true,5),false);assert.equal(stopped,true);
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cam=read('studio-ui/src/components/camera/CameraApkScreen.tsx'),cap=read('studio-ui/src/services/stampedVideoCapture.ts'),app=read('studio-ui/src/App.tsx');
assert.ok(cap.includes('if(paused)return;')&&cam.includes('?.setPaused(true)')&&cam.includes('?.setPaused(false)'));
assert.ok(cam.includes('?.updateView(zoomLevel,exposureFactor)')&&cap.includes('Math.min(5,currentZoom)'));
assert.ok(cam.includes('if(document.hidden||streamRef.current!==stream||!stream.active)'));
assert.ok(cam.includes('photoCaptureLock.current||startPendingRef.current||cameraControlsLocked'));
// Native tab switch must stay blocked during recording/finalization and other file operations.
const bridge=app.indexOf('setupAndroidBridge(files=>pickerRef.current(files),(tab)=>{');
assert.ok(bridge>=0,'native tab handler must exist');
const nativeTabGuard=app.slice(bridge).split('\n')[1]?.trim();
assert.ok(nativeTabGuard?.startsWith('if(')&&nativeTabGuard.endsWith(';return;}'),'native tab guard must be the first branch before navigation');
assert.ok(nativeTabGuard,'native tab guard must return before changing routes');
for(const flag of ['Recording','Exporting','ScanTask','Restoring'])assert.ok(nativeTabGuard.includes('__hnlStudio'+flag+'===true'),flag);
assert.ok(app.includes("__hnlStudioRecording===true){alert('Hãy dừng quay và lưu video trước khi thoát camera.');return true;}"));
assert.ok(cap.includes('else ctx.drawImage(layer,0,0)'));
console.log('PASS TEST83: sparse alpha coverage/no overlap/full fallback, torch timeout, pause and camera-control wiring');

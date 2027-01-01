import assert from 'node:assert/strict';
import {cameraCenterCrop,outputAspect,cropCapturedCanvas,cropWebCapturedCanvas,webPhotoOutputAspect} from '../studio-ui/src/services/cameraFrameGeometry.ts';
import {capturedPhotoTurn,orientedFrameSize} from '../studio-ui/src/services/capturedPhotoOrientation.ts';
import {compatiblePreviewGeometry,defaultWebPreviewMode,startCompatiblePreview} from '../studio-ui/src/services/webCompatiblePreview.ts';
import {resolveStampOrientation} from '../studio-ui/src/services/stampOrientation.ts';
let scenarios=0;
for(const [w,h] of [[1920,1080],[1080,1920],[800,800],[720,1280],[4032,3024]]){
 for(const mode of ['full','1:1','4:3','16:9']){
  const aspect=outputAspect(mode,w,h),crop=cameraCenterCrop(w,h,aspect);
  assert.ok(crop.x>=0&&crop.y>=0&&crop.x+crop.width<=w+1e-8&&crop.y+crop.height<=h+1e-8);
  assert.ok(Math.abs(crop.width/crop.height-aspect)<1e-8);
  assert.ok(Math.abs(crop.x*2+crop.width-w)<1e-8);
  assert.ok(Math.abs(crop.y*2+crop.height-h)<1e-8);
  scenarios++;
 }
}
for(const [physical,display,turn] of [[0,0,0],[90,0,90],[270,0,-90],[180,0,180],[180,180,0]]){
 const stamp=resolveStampOrientation(physical,display);
 const result=capturedPhotoTurn(720,1280,physical,stamp);
 assert.equal(result,turn,`Physical ${physical} display ${display}`);
 assert.ok(orientedFrameSize(720,1280,result).width>0);
 scenarios++;
}
const ctx=[];const saved=globalThis.document;
try{
 globalThis.document={createElement(name){assert.equal(name,'canvas');const canvas={width:0,height:0,getContext(){return {drawImage(...args){ctx.push(args);}}}};return canvas;}};
 for(const [w,h,mode] of [[1920,1080,'4:3'],[1080,1920,'16:9'],[1280,720,'1:1']]){
  const out=cropCapturedCanvas({width:w,height:h},mode);
  assert.ok(out.width>0&&out.height>0);
  assert.ok(Math.abs(out.width/out.height-outputAspect(mode,w,h))<.005);
  assert.equal(ctx.at(-1).length,9);
  scenarios++;
 }
 // Stale camera raster after switching device orientation on Safari.
 for(const [w,h,landscape,mode,visible,ew,eh] of [
   [480,640,true,'4:3',4/3,480,360],
   [640,480,false,'4:3',3/4,360,480],
   [480,640,true,'16:9',16/9,480,270],
   [640,480,false,'16:9',9/16,270,480],
   [480,640,true,'1:1',1,480,480],
   [480,640,true,'full',2,480,240],
   [640,480,false,'full',.5,240,480],
 ]){
   const out=cropWebCapturedCanvas({width:w,height:h},mode,landscape,visible);
   assert.equal(out.width,ew);assert.equal(out.height,eh);
   assert.ok(Math.abs(out.width/out.height-webPhotoOutputAspect(mode,landscape,visible))<.002);
   assert.equal(ctx.at(-1).length,9);scenarios++;
 }
}finally{globalThis.document=saved;}
console.log(`PASS TEST37: ${scenarios} camera crop/180 sensor+display cases; preview ratio must still be verified on real phone`);

for(const [ua,platform,touch,mode] of [['Mozilla iPhone','iPhone',5,'compatible'],['Mozilla iPad','iPad',5,'compatible'],['Safari','MacIntel',5,'compatible'],['Safari','MacIntel',0,'direct'],['Android','Linux',5,'direct']])assert.equal(defaultWebPreviewMode(ua,platform,touch),mode);
for(const [w,h,x,y,dpr,z] of [[1440,1920,393,524,3,1],[1920,1440,393,524,3,1],[4032,3024,844,390,3,1],[640,480,393,524,3,2],[480,640,800,600,2,1]]){
 const g=compatiblePreviewGeometry(w,h,x,y,dpr,z);
 assert.ok(g.width<=g.sw+.5&&g.height<=g.sh+.5&&Math.max(g.width,g.height)<=1920);
 assert.ok(Math.abs(g.width/g.height-x/y)<.01);
 assert.ok(Math.abs(g.sx*2+g.sw-w)<1e-7&&Math.abs(g.sy*2+g.sh-h)<1e-7);
}
assert.equal(compatiblePreviewGeometry(0,1920,393,524,3,1),null);
// Fake time and video frame progress test actual canvas loop control.
const savedWindow=globalThis.window,savedDoc=globalThis.document,savedPerf=globalThis.performance;
try{
 let now=0,next=null,draws=0,errors=0;
 globalThis.window={devicePixelRatio:3,setTimeout(cb){next=cb;return 1},clearTimeout(){next=null}};
 globalThis.document={hidden:false};globalThis.performance={now:()=>now};
 const video={readyState:2,paused:false,videoWidth:1440,videoHeight:1920,currentTime:1};
 const canvas={style:{},width:0,height:0,getContext(){return {setTransform(){},drawImage(){draws++;}}}};
 const stop=startCompatiblePreview(video,canvas,{getBoundingClientRect:()=>({width:393,height:524})},()=>({zoom:1,front:false}),()=>errors++);
 assert.equal(canvas.style.visibility,'visible');assert.equal(canvas.width,1179);assert.equal(canvas.height,1572);assert.equal(draws,1);
 now=100;next();assert.equal(draws,1);video.currentTime=2;now=200;next();assert.equal(draws,2);
 now=1200;next();assert.equal(canvas.style.visibility,'hidden');video.currentTime=3;now=1300;next();assert.equal(canvas.style.visibility,'visible');
 video.paused=true;next();assert.equal(canvas.style.visibility,'hidden');
 stop();assert.equal(next,null);assert.equal(errors,0);
 const failed={style:{},getContext(){return null}};startCompatiblePreview(video,failed,{getBoundingClientRect:()=>({width:1,height:1})},()=>({zoom:1,front:false}),()=>errors++);assert.equal(errors,1);assert.equal(failed.style.visibility,'hidden');
}finally{globalThis.window=savedWindow;globalThis.document=savedDoc;globalThis.performance=savedPerf;}
console.log('PASS web compatibility preview: mobile default, source-resolution framing, duplicate-frame skip, stale fallback, cleanup, context failure');

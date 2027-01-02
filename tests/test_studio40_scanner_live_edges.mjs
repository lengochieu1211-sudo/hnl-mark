import assert from 'node:assert/strict';
import {scannerLiveContainRect,scannerLiveSourceCrop,scannerLiveQuadDelta,scannerLiveBlendQuad,scannerLiveQuadsAgree,scannerLiveStabilizeQuad,scannerLiveFrameFresh,waitForScannerFrame}
 from '../studio-ui/src/services/scannerLiveEdges.ts';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`not close ${a} and ${b}`);
let scenarios=0;
for(const [viewportW,viewportH] of [[360,740],[720,360],[390,844],[300,300],[854,393]]){
 for(const [rawW,rawH] of [[1920,1080],[1080,1920],[2560,1920],[1920,2560]]){
  const c=scannerLiveContainRect(viewportW,viewportH,rawW,rawH);
  assert.ok(c);close(c.left+c.width/2,viewportW/2);close(c.top+c.height/2,viewportH/2);
  close(c.width/c.height,rawW/rawH);
  assert.ok(c.left>=0&&c.top>=0&&c.left+c.width<=viewportW+1e-8&&c.top+c.height<=viewportH+1e-8);
  for(const zoom of [1,1.5,2,4]){
   const crop=scannerLiveSourceCrop(rawW,rawH,zoom);
   close(crop.left+crop.width/2,rawW/2);close(crop.top+crop.height/2,rawH/2);
   close(crop.width,rawW/zoom);close(crop.height,rawH/zoom);
   // The screen position of a source point after CSS zoom equals the
   // position of that point in the cropped image drawn in object-contain rect.
   for(const t of [.25,.42,.5,.64,.75]){
    const sourceX=crop.left+crop.width*t;
    const screenViaCss=c.left+c.width/2+(sourceX/rawW-.5)*c.width*zoom;
    const screenViaCrop=c.left+c.width*t;
    close(screenViaCss,screenViaCrop);
   }
   scenarios++;
  }
 }
}
const q=[{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.9},{x:.1,y:.9}];
const tiny=q.map(p=>({x:p.x+.01,y:p.y-.01}));
assert.ok(scannerLiveQuadDelta(q,tiny)<.085);
assert.ok(scannerLiveQuadDelta(q,[{x:.3,y:.3},{x:.7,y:.3},{x:.7,y:.7},{x:.3,y:.7}])>.085);
const blend=scannerLiveBlendQuad(q,tiny,.5);close(blend[0].x,.105);close(blend[0].y,.095);
assert.equal(scannerLiveContainRect(0,100,1920,1080),null);
assert.throws(()=>scannerLiveSourceCrop(0,1080,2));
console.log(`PASS TEST40 Live Edge: ${scenarios} contain/crop/zoom geometry cases + stable quad confidence math`);

// A single broken corner can pass the old mean test; reject it explicitly.
const broken=q.map((p,i)=>i===0?{x:p.x+.16,y:p.y}:p);
assert.ok(scannerLiveQuadDelta(q,broken)<.085);
assert.equal(scannerLiveQuadsAgree(q,broken),false);
assert.equal(scannerLiveQuadsAgree(q,tiny),true);
const jitter=q.map(p=>({x:p.x+.001,y:p.y-.001}));
assert.equal(scannerLiveStabilizeQuad(q,jitter),q,'hold tiny frame jitter');
const modest=q.map(p=>({x:p.x+.02,y:p.y}));
const moved=q.map(p=>({x:p.x+.05,y:p.y}));
close(scannerLiveStabilizeQuad(q,modest)[0].x,.111);
close(scannerLiveStabilizeQuad(q,moved)[0].x,.14);
console.log('PASS anti-jitter: reject corner outlier, deadband, adaptive following');

assert.equal(scannerLiveFrameFresh(0,-1),true,'initial valid frame');
assert.equal(scannerLiveFrameFresh(1.25,1),true,'new frame');
for(const [t,previous] of [[1,1],[.8,1],[NaN,1],[Infinity,1],[-1,-2]])assert.equal(scannerLiveFrameFresh(t,previous),false,'duplicate, rewound or invalid frame');
assert.equal(scannerLiveFrameFresh(.8,-1),true,'rewind resets state before a fresh check');
console.log('PASS new frame gating');

// A playback clock can progress without any newly presented frame. Simulate
// independently controlled metadata and ensure supported callback timeout fails closed.
let callback, cancelled=0, seq=0;
const fake={currentTime:1,requestVideoFrameCallback(cb){callback=cb;return ++seq;},cancelVideoFrameCallback(){cancelled++;}};
const controller=new AbortController();
let pending=waitForScannerFrame(fake,0,-1,controller.signal,30);
callback(0,{mediaTime:1,presentedFrames:1});
assert.equal((await pending).kind,'presented');
fake.currentTime=100;
assert.equal(await waitForScannerFrame(fake,1,1,controller.signal,30),null,'advancing playback clock without callback must not create evidence');
pending=waitForScannerFrame(fake,1,1,controller.signal,30);
callback(0,{mediaTime:100,presentedFrames:1});
assert.equal(await pending,null,'repeated presentation count is not new');
pending=waitForScannerFrame(fake,1,1,controller.signal,30);
callback(0,{mediaTime:2,presentedFrames:2});
assert.equal((await pending).presentedFrames,2,'resume on actual frame');
const aborted=new AbortController();pending=waitForScannerFrame(fake,2,2,aborted.signal,30);aborted.abort();
assert.equal(await pending,null);assert.ok(cancelled>=5);
assert.equal((await waitForScannerFrame({currentTime:5},4,-1,controller.signal)).kind,'clock','unsupported engine retains explicit fallback');
assert.equal(await waitForScannerFrame({currentTime:5},5,-1,controller.signal),null);
console.log('PASS presented frame: frozen clock, duplicate, resume, cancel and explicit fallback');

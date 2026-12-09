import assert from 'node:assert/strict';
import {createVideoFramePacer,createCameraFramePacer,canSkipVideoBackground,videoCanvasFilter} from '../studio-ui/src/services/videoFramePacer.ts';
for(const hz of [60,90,120])for(const fps of [24,30]){
 const pace=createVideoFramePacer(fps);let drawn=0;
 for(let i=0;i<hz*10;i++)if(pace(i*1000/hz))drawn++;
 assert.equal(drawn,fps*10,`${hz}Hz -> ${fps}FPS`);
 console.log(`PASS ${hz}Hz / ${fps}FPS: ${drawn} frames in 10 seconds`);
}
const pace=createVideoFramePacer(30);
assert.equal(pace(0),true);assert.equal(pace(10),false);assert.equal(pace(500),true);assert.equal(pace(500),false);assert.equal(pace(501),false);assert.equal(pace(533.34),true);
assert.equal(videoCanvasFilter(1,'brightness(100%) contrast(100%) saturate(100%)'),'none');
assert.equal(videoCanvasFilter(1,'none'),'none');
assert.equal(videoCanvasFilter(.8,'none'),'brightness(0.8)');
assert.equal(videoCanvasFilter(1,'saturate(125%)'),'brightness(1) saturate(125%)');
console.log('PASS TEST76: fixed deadline pacing, no catch-up burst, neutral canvas filter bypass');

for(const source of [24,30,60])for(const target of [24,30]){
 const next=createCameraFramePacer(target);let drawn=0;
 for(let i=0;i<source*10;i++)if(next(i/source))drawn++;
 assert.ok(Math.abs(drawn-Math.min(source,target)*10)<=1,`${source} source -> ${target} output: ${drawn}`);
}
const sourcePace=createCameraFramePacer(30);
assert.equal(sourcePace(0),true);assert.equal(sourcePace(0),false);
assert.equal(sourcePace(1),true);assert.equal(sourcePace(1),false);
assert.equal(sourcePace(NaN),false);assert.equal(sourcePace(1.033),true);
assert.equal(sourcePace(0),true); // restarted media timeline
assert.equal(canSkipVideoBackground(1920,1080,1920,1080,0,1,'none'),true);
assert.equal(canSkipVideoBackground(3840,2160,3840,2160,0,1,'none'),true);
assert.equal(canSkipVideoBackground(1920,1080,1080,1920,90,1,'none'),false);
assert.equal(canSkipVideoBackground(1920,1080,1920,1080,0,2,'none'),false);
assert.equal(canSkipVideoBackground(1920,1080,1920,1080,0,1,'brightness(1.2)'),false);
assert.equal(canSkipVideoBackground(1920,1080,1440,1080,0,1,'none'),false);
console.log('PASS TEST79: camera timestamp pacing, duplicate suppression, safe background bypass');

const {neutralRearCrop}=await import('../studio-ui/src/services/videoFramePacer.ts');
assert.deepEqual(neutralRearCrop(1920,1080,1440,1080,1,0,'rear','none'),{x:240,y:0,w:1440,h:1080});
assert.deepEqual(neutralRearCrop(1920,1080,1440,1080,2,0,'rear','none'),{x:600,y:270,w:720,h:540});
assert.equal(neutralRearCrop(1920,1080,1080,1920,1,90,'rear','none'),null);
assert.equal(neutralRearCrop(1920,1080,1920,1080,1,0,'front','none'),null);
assert.equal(neutralRearCrop(1920,1080,1920,1080,1,0,'rear','brightness(1.1)'),null);
console.log('PASS TEST81 neutral center crop geometry');

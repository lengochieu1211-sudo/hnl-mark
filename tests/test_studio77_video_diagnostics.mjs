import assert from 'node:assert/strict';
import {canCacheTimemarkLayer,createVideoRenderStats} from '../studio-ui/src/services/videoRenderDiagnostics.ts';
const code='ABCDEF12345678',date='2026-11-29T08:50:00';
for(const [w,h] of [[1280,720],[1920,1080],[1080,1920]]){
 assert.equal(canCacheTimemarkLayer('timemark',w,h,code,true,date),true);
}
assert.equal(canCacheTimemarkLayer('timemark',3840,2160,code,true,date),false);
assert.equal(canCacheTimemarkLayer('none',1280,720,code,true,date),false);
assert.equal(canCacheTimemarkLayer('timemark',1280,720,'',true,date),false);
assert.equal(canCacheTimemarkLayer('timemark',1280,720,code,false,'invalid'),false);
assert.equal(canCacheTimemarkLayer('timemark',1280,720,code,false,date),true);
const stats=createVideoRenderStats(30);
assert.equal(stats.summary().compositionFps,null);
stats.frame(0,10);stats.stampRasterized();stats.frame(1000/30,20);stats.frame(100,40);
assert.deepEqual(stats.summary(),{targetFps:30,composedFrames:3,compositionFps:20,sampleMs:100,meanRenderMs:23.33,maxRenderMs:40,maxGapMs:66.67,overBudgetFrames:1,stampRasterizations:1});
stats.frame(90,10);stats.frame(NaN,10);
assert.equal(stats.summary().composedFrames,3);
console.log('PASS TEST77: bounded Timemark cache policy and render diagnostics');

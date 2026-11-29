import assert from 'node:assert/strict';
import {canCacheTimemarkLayer,createVideoRenderStats,videoInputSnapshot,videoPreviewDelta,recordingOutputEstimate} from '../studio-ui/src/services/videoRenderDiagnostics.ts';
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

const snap=videoInputSnapshot({width:1920,height:1080,frameRate:24,deviceId:'private-device'}, {totalVideoFrames:100,droppedVideoFrames:3});
assert.deepEqual(snap,{width:1920,height:1080,frameRate:24,previewTotal:100,previewDropped:3});
assert.deepEqual(videoPreviewDelta(snap,videoInputSnapshot(undefined,{totalVideoFrames:140,droppedVideoFrames:5})),{previewFrames:40,previewDroppedFrames:2});
assert.deepEqual(videoPreviewDelta(snap,videoInputSnapshot(undefined,{totalVideoFrames:1,droppedVideoFrames:0})),{previewFrames:null,previewDroppedFrames:null});
assert.deepEqual(videoPreviewDelta(snap,videoInputSnapshot()),{previewFrames:null,previewDroppedFrames:null});
assert.equal(recordingOutputEstimate(1000000,2000),4000000);
assert.equal(recordingOutputEstimate(1000000,0),null);
assert.equal(recordingOutputEstimate(-1,2000),null);
console.log('PASS TEST78: anonymized input snapshots, counter reset, aggregate output estimate');

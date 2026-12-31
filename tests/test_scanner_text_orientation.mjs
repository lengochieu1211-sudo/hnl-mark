import assert from 'node:assert/strict';
import {scoreTextDirection,chooseTextDirection} from '../studio-ui/src/services/scannerTextOrientationScore.ts';
import {scanQuadAfterOp,normalizeScanOps,scanOrientedSize} from '../studio-ui/src/services/scannerEdits.ts';
const turns=[0,90,180,270];
const text='CĂN CƯỚC CÔNG DÂN Họ và tên Ngày sinh Quốc tịch Nơi cư trú';
const bad='u 8 !! x 011';
for(const expected of turns){
 const result=chooseTextDirection(turns.map(t=>scoreTextDirection(t,t===expected?text:bad,t===expected?92:30)));
 assert.deepEqual(result,{turn:expected,reliable:true,reason:'recognized'});
}
const uncertain=(texts,confs)=>assert.deepEqual(chooseTextDirection(turns.map((t,i)=>scoreTextDirection(t,texts[i],confs[i]))),{turn:0,reliable:false,reason:'uncertain'});
uncertain(['','','',''],[0,0,0,0]);
uncertain(['0123456789','0123','1234','6789'],[98,98,98,98]);
uncertain([text,text,bad,bad],[91,90,40,30]);
uncertain([text,bad,bad,bad],[50,25,20,15]);
uncertain(['Mẫu thử','d','a',''],[95,30,20,0]);
assert.equal(chooseTextDirection(turns.slice(0,3).map(t=>scoreTextDirection(t,text,90))).reliable,false);
assert.equal(scoreTextDirection(0,'GIẤY PHÉP LÁI XE / Driving licence',95).labels,2);
assert.equal(scoreTextDirection(0,null,NaN).confidence,0);
const q=[{x:.08,y:.1},{x:.91,y:.09},{x:.89,y:.88},{x:.1,y:.92}];
let rotated=q;
for(let i=0;i<4;i++)rotated=scanQuadAfterOp(rotated,'cw');
assert.ok(rotated.every((p,i)=>Math.hypot(p.x-q[i].x,p.y-q[i].y)<1e-8));
assert.deepEqual(normalizeScanOps(['cw','cw','cw']),['ccw']);
assert.deepEqual(scanOrientedSize(1100,694,['ccw']),{width:694,height:1100});
console.log('PASS orientation decision: four turns, ambiguity, low confidence, digits, blank, multilingual labels, bounded geometry');

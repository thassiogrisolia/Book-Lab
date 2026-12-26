import test from 'node:test';
import assert from 'node:assert/strict';
import {rectifyPixels,reviewPair} from '../cover-lab.js';
const data=Uint8ClampedArray.from({length:64*64*4},(_,i)=>i%4===0?(i/4)%64:i%4===1?Math.floor(i/256):255);
const source={data,width:64,height:64};
const q=[{x:10,y:5},{x:52,y:8},{x:58,y:60},{x:3,y:58}];
test('perspective correction maps four corners independent of click order',()=>{
 const {pixels,width,height}=rectifyPixels(source,[q[2],q[1],q[3],q[0]]);
 [0,width-1,width*height-1,width*(height-1)].forEach((n,i)=>assert.deepEqual([...pixels.slice(4*n,4*n+2)],[q[i].x,q[i].y]));
});
test('reject invalid and external points',()=>{
 for(const p of [[],[...q.slice(1),q[2]],[...q.slice(1),{x:-1,y:0}]])assert.throws(()=>rectifyPixels(source,p));
});
const pair={bookId:'test',referenceId:'one',original:'raw',crop:'crop',art:'new',checked:{quality:true,text:true,art:true}};
test('no export of private sources',()=>{for(const art of ['raw','crop'])assert.throws(()=>reviewPair({...pair,art}));});
test('each independent review is required',()=>{
 for(const key of Object.keys(pair.checked))assert.equal(reviewPair({...pair,checked:{...pair.checked,[key]:false}}).patch,null);
 assert.equal(reviewPair(pair).patch.origin,'reconstructed');
});
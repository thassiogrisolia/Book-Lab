import test from 'node:test';
import assert from 'node:assert/strict';
import {orderCorners} from '../cover-image.js';
test('orders shuffled perspective corners',()=>{
 const tl={x:10,y:12},tr={x:90,y:20},br={x:80,y:140},bl={x:5,y:125};
 assert.deepEqual(orderCorners([br,tl,bl,tr]),[tl,tr,br,bl]);
});
test('rejects duplicate corners',()=>assert.equal(orderCorners([{x:0,y:0},{x:0,y:0},{x:10,y:10},{x:0,y:10}]),null));
test('rejects collinear corners',()=>assert.equal(orderCorners([0,1,2,3].map(x=>({x,y:x}))),null));
test('rejects invalid coordinates',()=>assert.equal(orderCorners([{x:NaN,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]),null));

import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeExposure,compareCoverFeatures} from '../cover-image.js';
const feature={hash:'0'.repeat(64),aspectRatio:.7,meanRGB:[20,40,60]};
test('exposure correction preserves original samples and alpha',()=>{
 const src=new Uint8ClampedArray([20,30,40,255]);const r=normalizeExposure(src);
 assert.deepEqual([...src],[20,30,40,255]);assert.equal(r.pixels[3],255);assert.equal(r.gain,1.15);
});
test('bright images receive bounded correction',()=>assert.equal(normalizeExposure([240,240,240,255]).gain,.85));
test('invalid exposure input is rejected',()=>assert.throws(()=>normalizeExposure([1,2,3])));
test('identical features do not establish equivalence alone',()=>{
 const r=compareCoverFeatures(feature,feature);assert.equal(r.structuralSimilarity,1);assert.equal(r.aspectSimilarity,1);assert.equal(r.colorDistance,0);assert.equal(r.equivalenceVerified,false);
});
test('different colors remain distinguishable',()=>{
 const r=compareCoverFeatures({...feature,meanRGB:[0,0,0]},{...feature,meanRGB:[255,255,255]});assert.ok(Math.abs(r.colorDistance-1)<1e-12);
});
test('invalid feature input cannot establish similarity',()=>assert.equal(compareCoverFeatures(feature,{...feature,aspectRatio:0}),null));

import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCoverValidation} from '../bie-cover-validation.mjs';
const report={version:2,distinctPhotos:3,duplicateSelections:1,rows:[
 {index:1,method:'Sugestão',error:.03},{index:2,method:'Sugestão',error:.09},{index:3,method:'review',error:null}
]};
test('separates coverage, agreement and abstention',()=>{
 const r=summarizeCoverValidation(report);
 assert.deepEqual(r.overall,{total:3,measured:2,withinTolerance:1,outsideTolerance:1,abstained:1,unmeasurable:0,measurementCoverage:2/3,geometricAgreement:.5});
 assert.equal(r.duplicateSelections,1);assert.equal(r.readyForManualReview,false);
});
test('condition groups are manual and may overlap',()=>{
 const r=summarizeCoverValidation(report,{annotations:[{index:1,tags:['reflection','shadow']},{index:2,tags:['occlusion']}]});
 assert.equal(r.annotated,2);assert.equal(r.conditions.reflection.withinTolerance,1);
 assert.equal(r.conditions.shadow.total,1);assert.equal(r.conditions.occlusion.outsideTolerance,1);
 assert.equal(r.conditions.clean.total,0);
});
test('legacy diagnostic cannot certify photo uniqueness',()=>{
 const r=summarizeCoverValidation({version:1,rows:report.rows},{target:1,annotations:[{index:1,tags:['clean']}]});
 assert.equal(r.distinctPhotos,null);assert.equal(r.readyForManualReview,false);
});
test('sufficient annotated distinct sample is ready only for manual review',()=>{
 const r=summarizeCoverValidation(report,{target:2,annotations:[{index:1,tags:['clean']},{index:2,tags:['occlusion']}]});
 assert.equal(r.readyForManualReview,true);assert.equal(r.automaticApproval,false);assert.equal(r.writeAllowed,false);
});
test('invalid or duplicate rows and conflicting manual labels are rejected',()=>{
 assert.throws(()=>summarizeCoverValidation({...report,rows:[report.rows[0],report.rows[0]],distinctPhotos:2}));
 assert.throws(()=>summarizeCoverValidation({...report,distinctPhotos:4}));
 assert.throws(()=>summarizeCoverValidation(report,{annotations:[{index:1,tags:['clean','reflection']}]}));
});
test('zero measured covers are not perfect accuracy',()=>{
 const r=summarizeCoverValidation({version:2,distinctPhotos:1,duplicateSelections:0,rows:[{index:1,method:'none',error:null}]});
 assert.equal(r.overall.geometricAgreement,null);assert.equal(r.overall.measurementCoverage,0);
});

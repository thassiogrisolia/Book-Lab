import test from 'node:test';
import assert from 'node:assert/strict';
import {assessField,assessAgreements} from '../bie-confidence.mjs';
const base={field:'publisher',value:'Example Press',identityCompatible:true,isbnCompatible:true,sourceFamilies:['google-books','open-library']};
test('compatible edition agreement is a strong candidate, never auto-approved',()=>{
 const r=assessField(base);assert.equal(r.score,60);assert.equal(r.state,'strong-candidate');assert.equal(r.automaticApproval,false);
});
test('conflicts are reported without overriding evidence score',()=>{
 const r=assessField({...base,physicalVerified:true,conflicts:['wrong edition']});assert.equal(r.state,'physical-evidence');assert.equal(r.score,100);assert.ok(r.reasons.includes('Conflict reported to Core'));
});
test('invalid ISBN is blocked even with physical evidence',()=>{
 assert.equal(assessField({...base,field:'isbn',value:'9780306406158',physicalVerified:true}).state,'blocked');
});
test('duplicate families do not increase confidence',()=>{
 assert.equal(assessField({...base,sourceFamilies:['google-books','GOOGLE-BOOKS']}).score,50);
});
test('printing and exemplar fields need physical evidence',()=>{
 for(const level of ['printing','exemplar'])assert.equal(assessField({...base,level}).state,'insufficient');
});
test('missing identity limits confidence',()=>{
 assert.equal(assessField({...base,identityCompatible:false}).score,30);
});
test('missing values remain insufficient',()=>{
 assert.equal(assessField({...base,value:''}).score,0);
});
test('identity conflicts are reported to Core',()=>{
 const r=assessAgreements({agreements:[{field:'publisher',value:'Example Press',sourceFamilies:base.sourceFamilies}],identityConflicts:[{title:'Other'}]});
 assert.equal(r[0].state,'strong-candidate');assert.ok(r[0].reasons.includes('Conflict reported to Core'));
});

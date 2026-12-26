import test from 'node:test';
import assert from 'node:assert/strict';
import {differenceHash,hashSimilarity,assessCoverEvidence} from '../cover-evidence.js';
test('dHash compares aligned grayscale samples',()=>{
 const a=differenceHash(Array.from({length:72},(_,i)=>i%9));
 const b=differenceHash(Array.from({length:72},(_,i)=>8-i%9));
 assert.equal(hashSimilarity(a,a),1);
 assert.equal(hashSimilarity(a,b),0);
});
test('invalid samples and hashes are rejected',()=>{
 assert.throws(()=>differenceHash([1,2]));
 assert.equal(hashSimilarity('bad','bad'),null);
});
test('bibliographic match is not visual confirmation',()=>{
 const r=assessCoverEvidence({bibliographicCompatible:true});
 assert.equal(r.state,'bibliographic-candidate');
 assert.equal(r.automaticApproval,false);
});
test('unverified reference cannot establish visual evidence',()=>{
 const h='0'.repeat(64);
 assert.equal(assessCoverEvidence({referenceHash:h,candidateHash:h}).similarity,null);
});
test('matching hash never authorizes a write',()=>{
 const h='0'.repeat(64);
 const r=assessCoverEvidence({physicalReferenceVerified:true,referenceHash:h,candidateHash:h});
 assert.equal(r.similarity,1);
 assert.equal(r.writeAllowed,false);
 assert.equal(r.automaticApproval,false);
});
test('bibliographic conflict survives matching hash',()=>{
 const h='0'.repeat(64);
 assert.equal(assessCoverEvidence({blocking:true,physicalReferenceVerified:true,referenceHash:h,candidateHash:h}).state,'bibliographic-conflict');
});

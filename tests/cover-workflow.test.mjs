import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCoverUpdate,benchmarkCovers} from '../cover-workflow.js';
const physical={bookId:'a',image:'photo',qualityVerified:true,associationVerified:true,fidelityVerified:true};
const candidate={bookId:'a',image:'digital',artworkId:'art-a',qualityVerified:true,equivalenceVerified:true,equivalenceEvidence:{verified:true,artworkId:'art-a',bookId:'a'},conflict:false,ambiguous:false};
const input={book:{id:'a'},physical,candidates:[candidate]};
test('verified digital candidate prepares a patch without writing',()=>{const r=prepareCoverUpdate(input);assert.equal(r.patch.origin,'digital-equivalent');assert.equal(r.writeAllowed,false);});
test('unverified equivalence requests reconstruction',()=>assert.equal(prepareCoverUpdate({...input,candidates:[{...candidate,equivalenceEvidence:null}]}).decision.state,'request-reconstruction'));
test('wrong physical association is rejected',()=>assert.equal(prepareCoverUpdate({...input,candidates:[],physical:{...physical,bookId:'b'}}).decision.state,'request-photo'));
test('confirmed cover is preserved',()=>assert.equal(prepareCoverUpdate({...input,book:{id:'a',media:{coverStatus:'confirmed'}}}).patch,null));
test('different artwork evidence cannot validate a candidate',()=>assert.equal(prepareCoverUpdate({...input,candidates:[{...candidate,artworkId:'art-b'}]}).decision.state,'request-reconstruction'));
test('benchmark counts unsafe digital selection',()=>{const r=benchmarkCovers([{id:'case',input,expected:{state:'select-digital',artworkId:'other'}}]);assert.equal(r.unsafeDigital,1);assert.equal(r.correct,0);});
test('benchmark handles empty cohort without invented accuracy',()=>assert.equal(benchmarkCovers([]).accuracy,null));

const reference={...physical,referenceId:'ref-a'};
const reconstruction={bookId:'a',referenceId:'ref-a',image:'redrawn',qualityVerified:true,fidelityVerified:true,textVerified:true,conflict:false};
const fallback={book:input.book,physical:reference,reconstruction};
test('verified reconstruction only after digital search fails',()=>{
 const result=prepareCoverUpdate(fallback);
 assert.equal(result.patch.origin,'reconstructed');
 assert.equal(result.patch.coverImage,'redrawn');
 assert.equal(result.writeAllowed,false);
 assert.equal(prepareCoverUpdate({...fallback,candidates:[candidate]}).patch.origin,'digital-equivalent');
});
test('reject mismatched, unverified or copied artwork',()=>{
 for(const change of [{bookId:'b'},{referenceId:'other'},{image:' photo '},{textVerified:false},{qualityVerified:false},{fidelityVerified:false},{conflict:true}]){
  const r=prepareCoverUpdate({...fallback,reconstruction:{...reconstruction,...change}});
  assert.equal(r.decision.state,'review-reconstruction');
  assert.equal(r.patch,null);
 }
});
test('reference stays private even if proposed as digital',()=>{
 const r=prepareCoverUpdate({...input,candidates:[{...candidate,image:'photo'}]});
 assert.equal(r.patch,null);
 assert.equal(r.decision.representation,null);
});
test('preserve manual and confirmed local covers',()=>{
 for(const media of [{digitalCover:{mode:'manual'}},{cleanCoverData:true}])
  assert.equal(prepareCoverUpdate({...fallback,book:{id:'a',media}}).decision.state,'preserve');
});

test('reject candidate or equivalence evidence from another catalogue record',()=>{
 for(const mismatch of [{bookId:'other'},{equivalenceEvidence:{...candidate.equivalenceEvidence,bookId:'other'}},{bookId:undefined}]){
  const r=prepareCoverUpdate({...input,candidates:[{...candidate,...mismatch}]});
  assert.equal(r.patch,null);assert.equal(r.decision.state,'request-reconstruction');
 }
});
test('approved production workflow cover is preserved even with a candidate',()=>{
 const r=prepareCoverUpdate({...input,book:{id:'a',workflow:{coverApproval:'Aprovado'}}});
 assert.equal(r.decision.state,'preserve');assert.equal(r.patch,null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRarity,recordRarityReview,buildExemplarProfile,canonicalEvidenceFamily} from '../bie-rarity.mjs';
const date='2026-12-26';
const e=(id,family,overrides={})=>({id,editionId:'edition-1',scope:'edition',kind:'bibliographic-study',source:family,sourceFamily:family,reference:'synthetic reference',observedAt:date,finding:'synthetic positive evidence',classSupport:'rare',verified:true,...overrides});
const assess=(evidence=[],overrides={})=>assessRarity({editionId:'edition-1',editionIdentityVerified:true,asOf:date,evidence,...overrides});
const good=[e('a','Institution A'),e('b','Institution B')];
test('no evidence does not imply rarity or commonness',()=>{
 const r=assess();assert.equal(r.classification,'not-assessed');assert.equal(r.proposedClass,null);
});
test('negative searches, commercial records and other scopes cannot establish rarity',()=>{
 const r=assess([e('a','A',{kind:'negative-search'}),e('b','B',{kind:'market-record'}),e('c','C',{scope:'exemplar'}),e('d','D',{editionId:'other'})]);
 assert.equal(r.qualifyingEvidence.length,0);assert.equal(r.proposedClass,null);
});
test('same source or gateway alias cannot count twice',()=>{
 assert.equal(canonicalEvidenceFamily('BrasilAPI - CBL'),'cbl');
 assert.equal(canonicalEvidenceFamily('Câmara Brasileira do Livro'),'cbl');
 assert.equal(canonicalEvidenceFamily('BrasilAPI'),null);
 const r=assess([e('a','BrasilAPI - CBL'),e('b','CBL')]);
 assert.equal(r.independentFamilies,1);assert.equal(r.proposedClass,null);
});
test('two compatible qualified families propose without writing or approving',()=>{
 const r=assess(good);assert.equal(r.proposedClass,'rare');assert.equal(r.classification,'not-assessed');
 assert.equal(r.writeAllowed,false);assert.equal(r.automaticApproval,false);assert.equal(r.decision.state,'propose');
});
test('unconfirmed edition cannot obtain a class proposal',()=>{
 assert.equal(assess(good,{editionIdentityVerified:false}).proposedClass,null);
});
test('divergent evidence blocks even a majority',()=>{
 const r=assess([...good,e('c','Institution C',{classSupport:'scarce'})]);
 assert.equal(r.conflicting,true);assert.equal(r.proposedClass,null);assert.equal(r.decision.state,'review-conflict');
});
test('exceptional requires three families and expert or research evidence',()=>{
 const a=e('a','A',{classSupport:'exceptional',kind:'institutional-catalog'}),b=e('b','B',{classSupport:'exceptional',kind:'edition-document'}),c=e('c','C',{classSupport:'exceptional',kind:'institutional-catalog'});
 assert.equal(assess([a,b]).proposedClass,null);
 assert.equal(assess([a,b,c]).proposedClass,null);
 assert.equal(assess([a,b,{...c,kind:'expert-assessment'}]).proposedClass,'exceptional');
});
test('future, incomplete and unverified evidence is excluded',()=>{
 const r=assess([e('a','A',{observedAt:'2027-01-01'}),e('b','B',{reference:''}),e('c','C',{verified:false}),e('d','D',{observedAt:'2026-02-30'})]);
 assert.equal(r.qualifyingEvidence.length,0);assert.equal(r.excludedEvidence.length,4);
});
test('approved edition classification is preserved with new evidence',()=>{
 const r=assess(good,{current:{editionId:'edition-1',classification:'uncommon',approved:true}});
 assert.equal(r.classification,'uncommon');assert.equal(r.decision.state,'preserve');assert.equal(r.proposedClass,null);
});
test('manual review requires motivation, date and independent references',()=>{
 const r=assess(good),input={classification:'rare',reviewedAt:date,justification:'Reviewed evidence',evidenceIds:['a','b']};
 const review=recordRarityReview(r,input);
 assert.equal(review.approved,true);assert.equal(review.writeAllowed,false);assert.equal(review.automaticApproval,false);
 assert.throws(()=>recordRarityReview(r,{...input,evidenceIds:['a']}));
 assert.throws(()=>recordRarityReview(r,{...input,justification:''}));
 assert.throws(()=>recordRarityReview(r,{...input,classification:'exceptional'}));
});
test('exemplar singularity and personal value do not affect edition rarity',()=>{
 const profile=buildExemplarProfile({exemplarId:'copy-1',sentimentalValue:'Gift',condition:'Good',singularities:[{id:'s',kind:'dedication',description:'Dedication',evidence:'Private reference',observedAt:date}]});
 assert.equal(profile.affectsEditionRarity,false);assert.equal(profile.singularities.length,1);
 assert.equal(assess([], {exemplarProfile:profile}).classification,'not-assessed');
});

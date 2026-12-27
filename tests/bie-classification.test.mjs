import test from 'node:test';
import assert from 'node:assert/strict';
import {assessClassification} from '../bie-classification.mjs';
const base={workId:'w',editionId:'e',workIdentityVerified:true,editionIdentityVerified:true,asOf:'2026-12-26'};
const ev=(id,patch={})=>({id,field:'cdd',scope:'edition',targetId:'e',value:'823.914',sourceFamily:'open-library',kind:'catalog',source:'Catalog',reference:'Ref '+id,finding:'Explicit notation',observedAt:'2026-12-26',verified:true,stance:'support',...patch});
const assess=(evidence,current={},patch={})=>assessClassification({...base,evidence,current,...patch});
const field=(r,id='cdd')=>r.fields.find(f=>f.field===id);
const pair=()=>[ev('1'),ev('2',{sourceFamily:'cbl'})];
test('Two independent families propose explicitly documented notation',()=>{
 const r=assess(pair());assert.deepEqual(field(r).proposed,['823.914']);assert.equal(r.writeAllowed,false);assert.equal(r.automaticApproval,false);
});
test('One source or multiple records from same family do not qualify',()=>{
 for(const rows of [[ev('1')],[ev('1'),ev('2',{source:'Other portal'})]])assert.equal(field(assess(rows)).state,'insufficient');
});
test('Gateway cannot be counted as an independent family',()=>{
 const r=assess([ev('1'),ev('2',{sourceFamily:'brasilapi'})]);assert.equal(field(r).state,'insufficient');assert.equal(r.excludedEvidence[0].reason,'unknown-source-family');
});
test('Verified physical document may support proposal; contextual evidence cannot',()=>{
 const physical=ev('1',{sourceFamily:'physical',kind:'physical-document'});
 assert.equal(field(assess([physical])).state,'propose');
 assert.equal(field(assess([{...physical,verified:false}])).state,'insufficient');
 assert.equal(field(assess([ev('1',{kind:'context'}),ev('2',{kind:'context',sourceFamily:'cbl'})])).state,'insufficient');
});
test('Conflicting single values require review even if one has physical evidence',()=>{
 const r=assess([...pair(),ev('3',{value:'895',sourceFamily:'physical',kind:'physical-document'})]);
 assert.equal(field(r).state,'review-conflict');assert.deepEqual(field(r).proposed,[]);
});
test('Existing manual values are preserved and conflict remains visible',()=>{
 const r=assess([...pair(),ev('3',{value:'895'})],{cdd:'100'});
 assert.deepEqual(field(r).current,['100']);assert.equal(field(r).state,'preserve');assert.equal(field(r).conflicting,true);assert.deepEqual(field(r).proposed,[]);
});
test('Different identity, scope, unconfirmed identity and future date are excluded',()=>{
 const rows=[ev('1',{targetId:'other'}),ev('2',{scope:'work'}),ev('3',{observedAt:'2026-12-27'})];
 assert.equal(assess(rows).excludedEvidence.length,3);
 assert.equal(assess(pair(),{},{editionIdentityVerified:false}).excludedEvidence.length,2);
});
test('CDD and CDU stay separate, punctuation is preserved',()=>{
 const rows=[...pair(),ev('3',{field:'cdu',value:'82:1',sourceFamily:'physical',kind:'physical-document'})];
 const r=assess(rows);assert.deepEqual(field(r,'cdu').proposed,['82:1']);assert.deepEqual(field(r).proposed,['823.914']);
});
test('Multiple subjects coexist without automatic conflation',()=>{
 const subject=(id,value,sourceFamily)=>ev(id,{field:'subjects',scope:'work',targetId:'w',value,sourceFamily});
 const r=assess([subject('1','Mitologia','open-library'),subject('2','Mitologia','cbl'),subject('3','Literatura','open-library'),subject('4','Literatura','cbl')]);
 assert.deepEqual(field(r,'subjects').proposed,['Mitologia','Literatura']);assert.equal(r.shelfSuggestions.length,2);
});
test('Explicit contradiction blocks the affected label',()=>{
 const x=(id,patch)=>ev(id,{field:'genres',scope:'work',targetId:'w',value:'Fantasia',...patch});
 const r=assess([x('1',{}),x('2',{sourceFamily:'cbl'}),x('3',{stance:'contradict'})]);
 assert.equal(field(r,'genres').state,'review-conflict');assert.deepEqual(r.shelfSuggestions,[]);
});
test('No inference from title or context; existing shelves remain suggestions only',()=>{
 const r=assess([], {collection:'Example Series',subjects:['A','B']},{title:'A fantasy book'});
 assert.equal(field(r).state,'insufficient');assert.deepEqual(r.shelfSuggestions.map(x=>x.value),['Example Series','A','B']);
});
test('Approved data cannot be overwritten and duplicate evidence IDs are rejected',()=>{
 assert.deepEqual(field(assess(pair(),{cdd:'000'})).proposed,[]);
 assert.throws(()=>assess([ev('1'),ev('1')]),/duplicate/);
});
test('No cross-level promotion or manufactured physical status',()=>{
 const r=assess([ev('1',{kind:'physical-document',sourceFamily:'open-library'}),ev('2',{sourceFamily:'physical',kind:'catalog'})]);
 assert.equal(r.excludedEvidence.length,2);assert.equal(field(r).state,'insufficient');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,BookStore} from '../data.js';
import {ocrCandidates} from '../inventory.js';
import {assessRarity,recordRarityReview} from '../bie-rarity.mjs';
import {assessClassification} from '../bie-classification.mjs';
import {exampleRelations} from '../bie-relations-fixtures.mjs';
import {readingStatus,readingSummary,readingGroup,planReading,planUnlinkReading,applyProductionPlan,searchProposals,classificationProposals,planMetadata,planRarity,rarityClass,inRaritatum,planUndo,relationGapSuggestions} from '../bie-production.mjs';
const day=new Date().toISOString().slice(0,10);
const fixture=(id='x',patch={})=>normalizeBook({id,work:{title:'Example',authors:['Author']},edition:{isbn13:'9780306406157'},ownership:{quantity:1,status:'No acervo'},media:{frontPhotoRef:1},workflow:{approval:'Aprovado'},...patch});
const apply=(b,p)=>applyProductionPlan(b,p,{timestamp:day+'T12:00:00.000Z'});
test('Reading starts unknown and does not equate titles or ISBNs',()=>{
 const books=[fixture('a'),fixture('b')];assert.equal(readingStatus(books[0]),'Não informado');assert.equal(readingSummary(books).works,2);
 const r=apply(books,planReading(books,['a'],'Lido'));assert.equal(readingStatus(r[0]),'Lido');assert.equal(readingStatus(r[1]),'Não informado');
});
test('Explicit work link changes all linked records without merging records or photos',()=>{
 const books=[fixture('a'),fixture('b'),fixture('c')];let r=apply(books,planReading(books,['a','b'],'Lido'));assert.equal(r.length,3);assert.equal(readingGroup(r[0]),readingGroup(r[1]));assert.equal(readingSummary(r).works,2);assert.deepEqual(r[0].media,books[0].media);
 r=apply(r,planReading(r,['b'],'Não lido'));assert.equal(readingStatus(r[0]),'Não lido');assert.equal(readingStatus(r[1]),'Não lido');assert.equal(readingStatus(r[2]),'Não informado');
 r=apply(r,planUnlinkReading(r,'b'));assert.notEqual(readingGroup(r[0]),readingGroup(r[1]));assert.equal(readingSummary(r).works,3);
});
test('Reading status and explicit links survive private backup restoration',async()=>{
 const books=[fixture('a'),fixture('b')],r=apply(books,planReading(books,['a','b'],'Lido'));
 const store=new BookStore({persistence:false});await store.import({books:r});const backup=store.exportJSON();const restored=new BookStore({persistence:false});await restored.import(backup);
 assert.equal(readingStatus(restored.books[0],restored.books),'Lido');assert.equal(readingSummary(restored.books).works,1);
});
test('Stale plans and attempts to touch archived records are rejected',()=>{
 const books=[fixture('a')],p=planReading(books,['a'],'Lido');books[0].work.title='Changed';assert.throws(()=>apply(books,p),/mudou/);
 assert.throws(()=>planReading([fixture('a',{workflow:{trashedAt:day}})],['a'],'Lido'),/inequívoca/);
});
const report=(field,value)=>({writeAllowed:false,automaticApproval:false,assessment:{identityConflicts:[]},agreements:[{field,value,sourceFamilies:['cbl','open-library']}],decisions:[{field,state:'propose',writeAllowed:false,automaticApproval:false}]});
test('Search fills only empty fields after explicit selection; never overrides existing publisher',()=>{
 const b=fixture();const rows=searchProposals(b,report('publisher','Press'));assert.equal(rows.length,1);
 const r=apply([b],planMetadata(b,rows));assert.equal(r[0].edition.publisher,'Press');assert.equal(r[0].workflow.approval,'Aprovado');assert.equal(searchProposals(r[0],report('publisher','Different')).length,0);
 assert.equal(b.edition.publisher,'');
 const undone=apply(r,planUndo(r[0]));assert.equal(undone[0].edition.publisher,'');
});
test('Search rejects identity conflict and insufficient proposal',()=>{
 const b=fixture(),r=report('publisher','Press');r.assessment.identityConflicts=[{}];assert.equal(searchProposals(b,r).length,0);r.assessment.identityConflicts=[];r.decisions[0].state='insufficient';assert.equal(searchProposals(b,r).length,0);
});
test('Reconciliation rejects unallowlisted field and stale value; revert cannot erase new edit',()=>{
 const b=fixture(),rows=searchProposals(b,report('publisher','Press'));assert.throws(()=>planMetadata(b,[{...rows[0],path:'ownership.quantity'}]));
 const r=apply([b],planMetadata(b,rows));r[0].edition.publisher='Manual';assert.throws(()=>planUndo(r[0]),/mudou/);
});
test('Classification is recalculated against actual field values and exact record ID',()=>{
 const b=fixture(),ev={id:'1',field:'genres',scope:'work',targetId:'x',value:'Fantasia',sourceFamily:'cbl',kind:'catalog',source:'Catálogo',reference:'Registro',finding:'Descrição explícita',observedAt:day,verified:true,stance:'support'};
 const r=assessClassification({workId:'x',workIdentityVerified:true,asOf:day,evidence:[ev,{...ev,id:'2',sourceFamily:'open-library'}]});
 const proposals=classificationProposals(b,r);assert.equal(proposals.length,1);
 const saved=apply([b],planMetadata(b,proposals))[0];assert.deepEqual(saved.work.genres,['Fantasia']);
 assert.throws(()=>classificationProposals(fixture('other'),r));assert.throws(()=>classificationProposals(b,{...r,simulation:true}));
});
function rarityPayload(id='x'){
 const e={id:'a',scope:'edition',editionId:id,kind:'institutional-catalog',source:'Catálogo A',sourceFamily:'Open Library',reference:'Ref A',observedAt:day,finding:'Escassez documentada',classSupport:'rare',verified:true};
 const evidence=[e,{...e,id:'b',sourceFamily:'CBL',source:'Catálogo B'}],assessment=assessRarity({editionId:id,editionIdentityVerified:true,evidence,asOf:day}),review=recordRarityReview(assessment,{classification:'rare',reviewedAt:day,justification:'Evidências revisadas',evidenceIds:['a','b']});
 return {assessment,evidence,review};
}
test('Rarity requires actual reviewed evidence and binds the exact edition',()=>{
 const b=fixture(),payload=rarityPayload();assert.equal(rarityClass(b),'not-assessed');
 const saved=apply([b],planRarity(b,payload))[0];assert.equal(rarityClass(saved),'rare');assert.equal(inRaritatum(saved),true);assert.throws(()=>planRarity(saved,payload));assert.throws(()=>planRarity(fixture('other'),payload));
 assert.equal(inRaritatum({...saved,edition:{...saved.edition,year:'2005'}}),false);
 assert.equal(rarityClass(apply([saved],planUndo(saved))[0]),'not-assessed');
});
test('Rarity rejects forged or insufficient review and simulated reports',()=>{
 const b=fixture(),p=rarityPayload();assert.throws(()=>planRarity(b,{...p,evidence:p.evidence.slice(0,1)}));assert.throws(()=>planRarity(b,{...p,simulation:true}));
});
test('Relations gaps only from verified declared inventory, existing exact collection and numeric slot',()=>{
 const books=[fixture('a',{work:{title:'Synthetic',collection:'Crônicas de Exemplo'}})],input={...exampleRelations(day),simulation:false};
 const r=relationGapSuggestions(books,input);assert.equal(r.suggestions.length,1);assert.match(r.suggestions[0].not_recorded_in_inventory[0],/^2 /);
 assert.equal(relationGapSuggestions(books,{...input,inventoryComplete:false}).suggestions.length,0);assert.throws(()=>relationGapSuggestions(books,{...input,simulation:true}));
 assert.equal(relationGapSuggestions([fixture()],input).suggestions.length,0);
});
test('OCR retains ambiguous original and offers valid numerical suggestion only',()=>{
 const result=ocrCandidates('ISBN: 978-O-3O6-4O6L5-7');assert.equal(result['edition.isbnReference'],'978-O-3O6-4O6L5-7');assert.equal(result['edition.isbn13'],'9780306406157');assert.equal(ocrCandidates('ISBN: 978-O-3O6-4O6L5-8')['edition.isbn13'],undefined);
});

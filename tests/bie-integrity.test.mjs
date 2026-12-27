import test from 'node:test';
import assert from 'node:assert/strict';
import {auditIntegrity,PRIORITIES} from '../bie-integrity.mjs';
import {integrityExample} from '../bie-integrity-fixtures.mjs';
import {lookupKey} from '../covers.js';
const date='2026-12-26';
const book=(patch={})=>({id:'x',work:{title:'Example',authors:['Author'],language:'Português',subjects:['Subject'],genres:['Genre']},edition:{publisher:'Press',year:'2020',pages:100,cdd:'000',cdu:'0',isbn13:'9780306406157'},ownership:{quantity:1,status:'No acervo',loan:{}},media:{frontPhotoRef:1},...patch});
const run=(books,reports=[],extra={})=>auditIntegrity(books,{asOf:date,reports,...extra});
const codes=r=>r.queue.map(q=>q.code);
test('Complete sample generates no alert and never authorizes changes',()=>{
 const r=run([book()]);assert.equal(r.queue.length,0);assert.equal(r.writeAllowed,false);assert.equal(r.automaticApproval,false);assert.equal(r.mergeAllowed,false);
});
test('Backup JSON wrapper, empty catalogue and legacy aliases accepted',()=>{
 assert.equal(run({books:[book()]}).summary.reviewedRecords,1);
 assert.equal(run([]).summary.reviewedRecords,0);
 assert.ok(!codes(run([{codigo:'old',titulo:'Old',autor_ou_credito:'Author',isbn10:'0306406152',quantidade:1,status_posse:'No acervo'}])).includes('missing-title'));
});
test('Duplicate identity and inconsistent ISBNs have critical priority',()=>{
 const b=book();b.edition.isbn10='0131103628';
 const r=run([b,book()]);assert.ok(r.queue.some(q=>q.code==='duplicate-record-id'&&q.priority==='critical'));assert.ok(r.queue.some(q=>q.code==='conflicting-isbns'&&q.priority==='critical'));
});
test('Equivalent ISBN10 and ISBN13 are one edition identifier',()=>{
 const b=book();b.edition.isbn10='0-306-40615-2';assert.ok(!codes(run([b])).includes('conflicting-isbns'));
});
test('Invalid explicit ISBN is flagged but reference is not rewritten',()=>{
 const b=book();b.edition.isbn13='9780306406158';b.edition.isbnReference='978O306406157';const prior=JSON.stringify(b);
 const r=run([b]);assert.ok(codes(r).includes('invalid-isbn13'));assert.ok(codes(r).includes('invalid-isbnReference'));assert.equal(JSON.stringify(b),prior);
});
test('Missing identifier is low priority; ISSN avoids missing identifier alert',()=>{
 const b=book();delete b.edition.isbn13;assert.ok(run([b]).queue.some(q=>q.code==='no-identifier'&&q.priority==='low'));
 b.edition.issn='1234-5678';assert.ok(!codes(run([b])).includes('no-identifier'));
});
test('Same ISBN is not proof of duplicates or authority to merge',()=>{
 const r=run([book(),book({id:'y'})]);assert.ok(r.queue.some(q=>q.code==='repeated-isbn'&&q.priority==='medium'));assert.equal(r.mergeAllowed,false);
});
test('Approved cover missing reference and incompatible stored ISBN metadata flagged',()=>{
 const a=book({media:{coverStatus:'Edição exata confirmada'}}),b=book({id:'y',media:{digitalCover:{url:'https://example.com/c.jpg',isbns:['9780131103627']}}});
 const r=run([a,b]);assert.ok(codes(r).includes('approved-cover-without-reference'));assert.ok(codes(r).includes('cover-isbn-mismatch'));
});
test('Matching ISBN and unchanged lookup do not falsely flag cover',()=>{
 const b=book();b.media={digitalCover:{url:'https://example.com/c.jpg',isbns:['0306406152'],lookupKey:lookupKey(b)}};assert.ok(!codes(run([b])).includes('cover-isbn-mismatch'));assert.ok(!codes(run([b])).includes('cover-lookup-changed'));
 b.work.title='Changed';assert.ok(codes(run([b])).includes('cover-lookup-changed'));
});
test('Loan status and multi-copy review, invalid quantity detected without exposing borrower',()=>{
 const b=book({ownership:{quantity:2,status:'Emprestado',loan:{status:'No acervo',borrower:'PRIVATE PERSON',notes:'PRIVATE NOTE'}}});
 const r=run([b]);assert.ok(codes(r).includes('loan-status-conflict'));assert.ok(codes(r).includes('multi-copy-status'));assert.ok(!JSON.stringify(r).includes('PRIVATE'));
 b.ownership.quantity=-1;assert.ok(codes(run([b])).includes('invalid-quantity'));
});
test('Trash omitted by default and explicitly included when requested',()=>{
 const b=book({workflow:{trashedAt:'2026-12-26T12:00:00Z'}});assert.equal(run([b]).summary.skippedTrash,1);assert.equal(run([b],[],{includeTrash:true}).summary.reviewedRecords,1);
});
test('Manual classification fields are never modified and missing fields are low priority',()=>{
 const b=book();delete b.edition.cdd;const r=run([b]);assert.ok(r.queue.some(q=>q.code==='missing-cdd'&&q.priority==='low'));assert.equal(b.edition.cdd,undefined);
});
test('Provenance conflicts exclude resolved keys and report no sensitive details',()=>{
 const a={field:'title',original:'PRIVATE DETAIL',newValue:'Different',options:[],note:'PRIVATE NOTE'},b=book({provenance:{conflicts:[a]},workflow:{resolvedConflictKeys:[JSON.stringify([a.field,a.original,a.newValue,a.options,a.note])]}});
 assert.ok(!codes(run([b])).includes('unresolved-catalogue-conflicts'));b.workflow.resolvedConflictKeys=[];const r=run([b]);assert.ok(codes(r).includes('unresolved-catalogue-conflicts'));assert.ok(!JSON.stringify(r).includes('PRIVATE'));
});
test('Modules consolidate explicit flags without treating absent reports as approvals',()=>{
 const reports=[{kind:'search',recordId:'x',report:{assessment:{identityConflicts:[{}],conflicts:[{},{}],errors:['PRIVATE']}}},{kind:'classification',recordId:'x',report:{fields:[{conflicting:true}]}},{kind:'relations',report:{issues:[{}],decisions:[],collections:[],duplicateHints:[{}]}},{kind:'rarity',report:{decision:{},conflicting:true}},{kind:'cover',report:{decision:{state:'request-photo'}}},{kind:'cover-validation',report:{overall:{outsideTolerance:3},readyForManualReview:false}},{kind:'dataset',report:{errors:{bad:2},warnings:{other:1},readyForBenchmark:false}}];
 const r=run([book()],reports);assert.equal(Object.keys(r.summary.moduleReports).length,7);assert.equal(r.queue.find(q=>q.code==='search-field-conflicts').detailCount,2);assert.ok(!JSON.stringify(r).includes('PRIVATE'));
});
test('Unknown modules, malformed shapes and ambiguous links are reported',()=>{
 const r=run([book(),book()],[{kind:'other',report:{}},{kind:'search',recordId:'x',report:{}}]);for(const code of ['invalid-module-report','unlinked-module-report','unrecognized-report-shape'])assert.ok(codes(r).includes(code));
});
test('Queue sorted by priority and metrics count findings, not invented quality score',()=>{
 const d=integrityExample();const r=run(d.books,d.reports);assert.equal(r.summary.findings,r.queue.length);assert.equal(Object.values(r.summary.counts).reduce((a,b)=>a+b,0),r.queue.length);assert.ok(r.queue.every((q,i)=>i===0||PRIORITIES.indexOf(r.queue[i-1].priority)<=PRIORITIES.indexOf(q.priority)));assert.ok(!('qualityScore' in r.summary));
});
test('Reject malformed input and retain explicit errors for broken rows',()=>{
 assert.throws(()=>run({other:[]}),/Invalid/);assert.ok(codes(run([null])).includes('invalid-record'));assert.ok(codes(run([book({id:''})])).includes('invalid-id'));
});
test('Fictitious report cannot contaminate real catalogue audit',()=>{
 const reports=[{kind:'classification',recordId:'x',report:{simulation:true,fields:[{conflicting:true}]}}];
 const real=run([book()],reports);assert.ok(codes(real).includes('simulation-report'));assert.ok(!codes(real).includes('classification-conflicts'));
 const demo=run([book()],reports,{simulation:true});assert.ok(codes(demo).includes('classification-conflicts'));assert.equal(demo.simulation,true);
});

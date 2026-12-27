import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRelations} from '../bie-relations.mjs';
import {exampleRelations} from '../bie-relations-fixtures.mjs';
const date='2026-12-26';
const example=()=>exampleRelations(date);
const assess=patch=>assessRelations({...example(),...patch});
const decision=(r,type)=>r.decisions.find(d=>d.type===type);
test('Example proposes documented sequence and distinct copies, never writes or merges',()=>{
 const r=assess();assert.equal(decision(r,'follows').state,'propose');assert.equal(decision(r,'distinct-copy').state,'propose');assert.equal(r.writeAllowed,false);assert.equal(r.mergeAllowed,false);assert.equal(r.automaticApproval,false);
});
test('Exact ISBN triggers review only',()=>{
 const r=assess();assert.equal(r.duplicateHints.length,1);assert.equal(r.duplicateHints[0].state,'review-duplicate');assert.equal(r.duplicateHints[0].writeAllowed,false);
});
test('Similar title alone cannot generate relations',()=>{
 const d=example();d.nodes.find(n=>n.id==='w2').label=d.nodes[0].label;const r=assessRelations({...d,evidence:[]});assert.deepEqual(r.decisions,[]);
});
test('One source family or two records from same family are insufficient',()=>{
 const e=example().evidence[0];for(const evidence of [[e],[e,{...e,id:'e2'}]])assert.equal(decision(assess({evidence}),'follows').state,'insufficient');
});
test('Explicit negative evidence blocks a relation',()=>{
 const evidence=example().evidence;const r=assess({evidence:[...evidence,{...evidence[0],id:'no',stance:'contradict'}]});assert.equal(decision(r,'follows').state,'review-conflict');
});
test('Typed links cannot connect incompatible node levels',()=>{
 const e=example().evidence[0];const r=assess({evidence:[{...e,to:'e1'}]});assert.equal(r.excludedEvidence[0].reason,'invalid-endpoints-or-type');
});
test('Unverified identity disqualifies evidence',()=>{
 const nodes=example().nodes.map(n=>n.id==='w2'?{...n,verified:false}:n);assert.equal(assess({nodes}).excludedEvidence.length,2);
});
test('Cycle in reading sequence blocks both proposed edges',()=>{
 const evidence=example().evidence.slice(0,2);const r=assess({evidence:[...evidence,...evidence.map(e=>({...e,id:e.id+'r',from:e.to,to:e.from}))]});assert.ok(r.decisions.every(d=>d.reason==='cycle'&&d.state==='review-conflict'));
});
test('Conflicting parent cannot replace recorded edition identity',()=>{
 const e=example().evidence.slice(0,2).map(e=>({...e,type:'edition-of',from:'e1',to:'w2'}));const r=assess({evidence:e});assert.equal(decision(r,'edition-of').reason,'multiple-parents');assert.ok(r.preserved.some(x=>x.from==='e1'&&x.to==='w1'));
});
test('Collection manifest finds owned and lent copies; absent documented slot only',()=>{
 const slots=assess().collections[0].slots;assert.equal(slots[0].state,'present');assert.equal(slots[0].copies.length,2);assert.ok(slots[0].copies.some(c=>c.status==='on-loan'));assert.equal(slots[1].state,'not-in-declared-inventory');assert.equal(slots.length,2);
});
test('Incomplete inventory or unverified manifest cannot infer absence',()=>{
 assert.equal(assess({inventoryComplete:false}).collections[0].slots[1].state,'unconfirmed');const manifests=example().manifests.map(m=>({...m,verified:false}));assert.equal(assess({manifests}).collections[0].slots[1].state,'unconfirmed');
});
test('Unresolved exemplar prevents absence and distinct-copy proposal',()=>{
 const existing=example().existing.filter(e=>e.from!=='x2');const r=assess({existing});assert.equal(r.collections[0].slots[1].state,'unconfirmed');assert.equal(decision(r,'distinct-copy').state,'insufficient');assert.deepEqual(r.unresolvedExemplars,['x2']);
});
test('Proposed membership never creates confirmed collection presence',()=>{
 const existing=example().existing.filter(e=>e.from!=='w2');const evidence=example().evidence.slice(0,2).map(e=>({...e,type:'member-of',from:'w2',to:'c'}));const r=assess({existing,evidence});assert.equal(decision(r,'member-of').state,'propose');assert.equal(r.collections[0].slots[1].state,'unconfirmed');
});
test('Known distinct exemplars need explicit physical proof, not just shared ISBN',()=>{
 const e=example().evidence[2];const r=assess({evidence:[{...e,sourceFamily:'open-library',kind:'catalog'},{...e,id:'2',sourceFamily:'cbl',kind:'catalog'}]});assert.equal(decision(r,'distinct-copy').state,'insufficient');
});
test('Expression and printing links resolve owned exemplar to original work',()=>{
 const d=example();d.nodes.push({id:'exp',type:'expression',label:'Tradução',verified:true},{id:'p',type:'printing',label:'Impressão A',verified:true});
 d.existing=d.existing.filter(e=>e.from!=='e1'&&e.from!=='x1');
 for(const [type,from,to] of [['expression-of','exp','w1'],['edition-of','e1','exp'],['printing-of','p','e1'],['exemplar-of','x1','p']])d.existing.push({type,from,to,verified:true,reference:'demo'});
 assert.equal(assessRelations(d).collections[0].slots[0].copies.length,2);
});
test('Duplicate IDs are rejected and invalid stored links reported',()=>{
 const d=example();assert.throws(()=>assess({nodes:[...d.nodes,d.nodes[0]]}),/duplicate/);
 assert.ok(assess({existing:[...d.existing,{type:'edition-of',from:'x1',to:'w1'}]}).issues.some(i=>i.reason==='invalid-existing-edge'));
});
test('Contradicting a confirmed membership leaves the slot unconfirmed',()=>{
 const e={...example().evidence[0],type:'member-of',from:'w2',to:'c',stance:'contradict'};
 const r=assess({evidence:[e]});assert.equal(r.collections[0].slots[1].state,'unconfirmed');assert.equal(decision(r,'member-of').state,'preserve');assert.equal(decision(r,'member-of').conflicting,true);
});
test('Unverified recorded competing parent is preserved and blocks proposal',()=>{
 const d=example();d.existing.push({type:'edition-of',from:'e1',to:'w2',verified:false});
 const r=assessRelations(d);assert.ok(r.issues.some(x=>x.reason==='existing-parent-conflict'));assert.equal(r.collections[0].slots[1].state,'unconfirmed');
});
test('Opposed copy relationship proposals require review',()=>{
 const d=example();d.evidence.push({...d.evidence[2],id:'ev4',type:'possible-duplicate'});
 const r=assessRelations(d);assert.equal(decision(r,'distinct-copy').state,'review-conflict');assert.equal(decision(r,'possible-duplicate').state,'review-conflict');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {auditDataset,createGoldDraft,splitEvaluation} from '../bie-dataset.mjs';
const v=value=>({status:'verified',value,evidence:{source:'synthetic',reference:'fixture'}});
const sample=[
 {id:'a',title:'Example',author:'Alice',isbn:'9780306406157',privateNote:'secret'},
 {id:'b',title:'Example',author:'Alice',isbn:'9780131103627'},
 {id:'c',title:'Different title',author:'Alice',isbn:'9780306406157'},
 {id:'d',title:'Another book',author:'Bob',isbn:'9780547928227',group:'series-1'},
 {id:'e',title:'Different work',author:'Bob',group:'series-1'}
];
const gold={references:sample.map(r=>({id:r.id,fields:{title:v(r.title)}}))};
test('Gold drafts do not promote search values or evidence',()=>{
 const d=createGoldDraft(sample);
 assert.equal(d.references.length,5);
 assert.deepEqual(d.references[0].fields.title,{status:'pending',value:null,evidence:null});
 assert.ok(!JSON.stringify(d).includes('Example'));
 assert.throws(()=>createGoldDraft([sample[0],sample[0]]));
});
test('Audit separates verified counts, matches and input privacy warnings',()=>{
 const r=auditDataset(sample,gold);
 assert.equal(r.readyForBenchmark,true);assert.equal(r.verifiedFields,5);
 assert.equal(r.warnings['extra-input-properties-ignored'],1);
 assert.equal(r.fields.title,5);assert.ok(!JSON.stringify(r).includes('secret'));
});
test('Gold verification needs evidence and valid ISBN; input OCR candidates may be invalid',()=>{
 const inputs=[{id:'a',title:'Example',isbn:'978O306406157'}];
 const r=auditDataset(inputs,{references:[{id:'a',fields:{title:{status:'verified',value:'Example'},isbn:v('123')}}]});
 assert.equal(r.readyForBenchmark,false);
 assert.equal(r.errors['invalid-verified-value'],1);
 assert.equal(r.errors['missing-verified-evidence'],1);
 assert.equal(r.warnings['unconfirmed-input-isbn'],1);
});
test('Legacy textual evidence is preserved and flagged',()=>{
 const r=auditDataset([sample[0]],{references:[{id:'a',fields:{title:{status:'verified',value:'Example',evidence:'printed evidence'}}}]});
 assert.equal(r.readyForBenchmark,true);assert.equal(r.warnings['legacy-text-evidence'],1);
});
test('Reject duplicate identifiers, unmatched-only datasets and empty gold',()=>{
 assert.equal(auditDataset([sample[0],sample[0]],gold).readyForBenchmark,false);
 assert.equal(auditDataset([{id:'z',title:'Z'}],gold).readyForBenchmark,false);
 assert.equal(auditDataset(sample,createGoldDraft(sample)).readyForBenchmark,false);
 assert.throws(()=>splitEvaluation([],gold));
});
test('Connected titles, ISBNs and manual groups never cross the split',()=>{
 const r=splitEvaluation(sample,gold);
 assert.equal(r.summary.independentGroups,2);assert.equal(r.summary.readyForHoldout,true);
 const sides=[r.calibration.inputs,r.holdout.inputs].map(rows=>rows.map(x=>x.id));
 assert.ok(sides.some(ids=>['a','b','c'].every(id=>ids.includes(id))));
 assert.ok(sides.some(ids=>['d','e'].every(id=>ids.includes(id))));
 assert.ok([...r.calibration.inputs,...r.holdout.inputs].every(row=>!Object.hasOwn(row,'privateNote')&&!Object.hasOwn(row,'group')));
});
test('Split is deterministic across input order and does not duplicate IDs',()=>{
 const a=splitEvaluation(sample,gold,{seed:'same'}),b=splitEvaluation([...sample].reverse(),gold,{seed:'same'});
 assert.deepEqual(a,b);
 const ids=[...a.calibration.inputs,...a.holdout.inputs].map(r=>r.id);
 assert.equal(new Set(ids).size,sample.length);
});
test('One independent group cannot establish holdout validation',()=>{
 const rows=sample.slice(0,3);
 const r=splitEvaluation(rows,{references:gold.references.slice(0,3)});
 assert.equal(r.summary.readyForHoldout,false);assert.equal(r.holdout.inputs.length,0);
});

test('Unverified bridge cases and verified Gold identity connect eligible groups',()=>{
 const rows=[{id:'a',title:'Same input',isbn:'9780306406157'},{id:'b',title:'Same input',isbn:'9780131103627'},{id:'c',title:'Other input',isbn:'9780131103627'},{id:'d',title:'Variant input'},{id:'e',title:'Unrelated'}];
 const gold={references:[{id:'a',fields:{title:v('Verified common title')}},{id:'c',fields:{title:v('Other title')}},{id:'d',fields:{title:v('Verified common title')}},{id:'e',fields:{title:v('Unrelated')}}]};
 const r=splitEvaluation(rows,gold);
 const sides=[r.calibration.inputs,r.holdout.inputs].map(x=>x.map(r=>r.id));
 assert.ok(sides.some(ids=>['a','c','d'].every(id=>ids.includes(id))));
 assert.equal(r.summary.excluded,1);
 assert.ok(!JSON.stringify(r.calibration.inputs).includes('Verified common title'));
 assert.ok(!JSON.stringify(r.holdout.inputs).includes('Verified common title'));
});

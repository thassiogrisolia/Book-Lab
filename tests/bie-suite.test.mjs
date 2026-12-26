import test from 'node:test';
import assert from 'node:assert/strict';
import {planSuite,runSuite} from '../bie-suite.mjs';
import {evaluateBenchmark} from '../bie-benchmark.mjs';
const inputs=[{id:'a',title:'Example',author:'Alice',isbn:'9780306406157'},{id:'b',title:'Second',author:'',isbn:''},{id:'extra',title:'Unmatched'}];
const refs=['a','b','missing'].map(id=>({id,fields:{title:{value:'Example',status:'verified',evidence:'synthetic'}}}));
test('suite separates eligible cohorts and unmatched records',()=>{
 const p=planSuite(inputs,refs);
 assert.deepEqual(p.modes.map(m=>m.inputs.length),[2,1,2,1]);
 assert.deepEqual(p.unmatchedInputs,['extra']);
 assert.deepEqual(p.unmatchedReferences,['missing']);
});
test('suite masks excluded input fields',()=>{
 const p=planSuite(inputs,refs);
 assert.equal(p.modes[1].inputs[0].isbn,'');
 assert.equal(p.modes[2].inputs[0].author,'');
 assert.equal(p.modes[3].inputs[0].title,'');
 assert.equal(p.modes[3].inputs[0].author,'');
});
test('suite rejects duplicate identifiers',()=>assert.throws(()=>planSuite([inputs[0],inputs[0]],refs)));
test('suite compares identical common cohorts and forwards progress',async()=>{
 const modes=[];
 const runner=async (rows,gold,options)=>{
  const predictions=rows.map(r=>({id:r.id,fields:{title:'Example'}}));
  await options.onProgress({completed:rows.length});
  return {predictions,benchmark:evaluateBenchmark(gold,predictions),summary:{processed:rows.length}};
 };
 const r=await runSuite(inputs,refs,{runner,onProgress:async name=>{modes.push(name);}});
 assert.equal(r.commonCohortSize,1);
 assert.deepEqual(modes,['full','identity','title-only','isbn']);
 assert.ok(r.modes.every(m=>m.commonCohort.correct===1));
});

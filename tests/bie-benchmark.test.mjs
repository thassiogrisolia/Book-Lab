import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateBenchmark} from '../bie-benchmark.mjs';
const verified=value=>({value,status:'verified',evidence:'synthetic fixture'});
test('separates correctness and coverage',()=>{
 const refs=[{id:'a',fields:{title:verified('Example')}},{id:'b',fields:{title:verified('Other')}},{id:'c',fields:{title:verified('Third')}}];
 const r=evaluateBenchmark(refs,[{id:'a',fields:{title:'example'}},{id:'b',fields:{title:'Wrong'}}]);
 assert.deepEqual(r.fields.title,{correct:1,incorrect:1,inconclusive:1,precision:.5,coverage:2/3});
});
test('excludes unverified evidence',()=>{
 const r=evaluateBenchmark([{id:'a',fields:{title:{value:'Example',status:'candidate'},isbn:{value:'123',status:'verified'}}}],[]);
 assert.deepEqual(r.fields,{});
});
test('rejects duplicate reference and prediction identifiers',()=>{
 assert.throws(()=>evaluateBenchmark([{id:'a'},{id:'a'}],[]));
 assert.throws(()=>evaluateBenchmark([],[{id:'a'},{id:'a'}]));
});
test('normalizes ISBN punctuation without guessing characters',()=>{
 const r=evaluateBenchmark([{id:'a',fields:{isbn:verified('978-0-306-40615-7')}}],[{id:'a',fields:{isbn:'9780306406157'}}]);
 assert.equal(r.fields.isbn.correct,1);
});
test('no predictions means zero coverage and undefined precision',()=>{
 const r=evaluateBenchmark([{id:'a',fields:{title:verified('Example')}}],[]);
 assert.equal(r.fields.title.precision,null);
 assert.equal(r.fields.title.coverage,0);
});

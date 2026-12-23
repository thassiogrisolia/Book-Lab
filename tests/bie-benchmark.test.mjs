import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateBenchmark,canonicalISBN} from '../bie-benchmark.mjs';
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

test('validates ISBN checksums and equivalent formats',()=>{
 assert.equal(canonicalISBN('85-336-1340-7'),'9788533613409');
 assert.equal(canonicalISBN('0-8044-2957-X'),'9780804429573');
 for(const x of ['9788533613408','85-336-1340-8','978-85-98078-44-I','123','4006381333931']) assert.equal(canonicalISBN(x),null);
});
test('equivalent ISBN fields and shared ISBN across distinct copies',()=>{
 const refs=['a','b'].map(id=>({id,fields:{isbn:verified('85-336-1340-7')}}));
 const r=evaluateBenchmark(refs,['a','b'].map(id=>({id,fields:{isbn13:'9788533613409'}})));
 assert.equal(r.fields.isbn.correct,2);
});
test('invalid reference excluded and invalid prediction incorrect',()=>{
 const r=evaluateBenchmark([{id:'a',fields:{isbn:verified('123')}},{id:'b',fields:{isbn:verified('85-336-1340-7')}}],[{id:'b',fields:{isbn:'123'}}]);
 assert.equal(r.excluded.length,1);assert.equal(r.invalidPredictions.length,1);assert.equal(r.fields.isbn.incorrect,1);
});
test('arrays compare without order or duplicates',()=>{
 const r=evaluateBenchmark([{id:'a',fields:{authors:verified(['Alice','Bob'])}}],[{id:'a',fields:{authors:['bob','Alice','Bob']}}]);
 assert.equal(r.fields.authors.correct,1);
});
test('reports unmatched predictions and rejects malformed rows',()=>{
 assert.deepEqual(evaluateBenchmark([],[{id:'x'}]).unmatchedPredictionIds,['x']);
 assert.throws(()=>evaluateBenchmark([{id:'a',fields:[]}],[]));
});
test('safe handling of special field names',()=>{
 const fields=Object.fromEntries([['__proto__',verified('a')]]);
 const r=evaluateBenchmark([{id:'a',fields}],[]);
 assert.equal(r.fields['__proto__'].inconclusive,1);
});

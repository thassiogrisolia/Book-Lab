import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from '../bie-diagnostic.mjs';
import {run} from '../bie-runner.mjs';
import {crossValidateBibliography,isbnSuggestions} from '../bibliography.js';
const record={id:'synthetic',title:'Example',author:'Alice Example',isbn:'9780306406157'};
const row=(source,extra={})=>({source,title:record.title,authors:[record.author],isbns:[record.isbn],publisher:'Example Press',...extra});
const result=rows=>({rows,errors:[]});
test('gateway duplicates do not establish independent agreement',()=>{
 const r=crossValidateBibliography(record,result([row('Google Books'),row('BrasilAPI - google-books')]));
 assert.equal(r.agreements.length,0);
});
test('wrong identity with matching ISBN is quarantined',()=>{
 const r=crossValidateBibliography(record,result([row('Google Books'),row('Open Library',{title:'Other volume'})]));
 assert.equal(r.identityConflicts.length,1);
 assert.equal(r.agreements.length,0);
});
test('distinct compatible source families establish agreement',()=>{
 const r=crossValidateBibliography(record,result([row('Google Books'),row('Open Library')]));
 assert.ok(r.agreements.some(a=>a.field==='publisher'));
});
test('ISBN typo remains unconfirmed',()=>{
 const r=isbnSuggestions('978-85-98078-44-I');
 assert.equal(r[0].candidate,'9788598078441');
 assert.equal(r[0].confirmed,false);
});
test('diagnostic classifies HTTP and DNS failures without internet',async()=>{
 let i=0;
 const fetcher=async()=>{const n=i++;if(n===2)throw Object.assign(new Error('DNS'),{cause:{code:'ENOTFOUND'}});return new Response('{}',{status:[429,403,200,200][n]});};
 const r=await diagnose(fetcher,{delayMs:0});
 assert.deepEqual(r.results.map(x=>x.category),['rate-limit','forbidden','dns','empty-or-unexpected']);
});
test('runner does not leak gold and resumes without repeated research',async()=>{
 const refs=[{id:record.id,fields:{publisher:{value:'Example Press',status:'verified',evidence:'synthetic'}}}];
 let checkpoint,calls=0;
 const research=async input=>{calls++;assert.deepEqual(Object.keys(input).sort(),['author','isbn','title']);return result([row('Google Books'),row('Open Library')]);};
 const first=await run([record],refs,{research,onProgress:s=>{checkpoint=s;}});
 assert.equal(first.benchmark.fields.publisher.correct,1);
 const second=await run([record],refs,{research,checkpoint});
 assert.equal(calls,1);
 assert.deepEqual(first.predictions,second.predictions);
 await assert.rejects(run([record],refs,{research,checkpoint,mode:'title'}));
});

test('runner blocks otherwise strong agreements when identity conflict exists',async()=>{
 const refs=[{id:record.id,fields:{publisher:{value:'Example Press',status:'verified',evidence:'synthetic'}}}];
 const diagnostic={results:[]};
 const r=await run([record],refs,{diagnostic,research:async()=>result([row('Google Books'),row('Open Library'),row('BrasilAPI - cbl',{title:'Other volume'})])});
 assert.deepEqual(r.predictions[0].fields,{});
 assert.ok(r.summary.blockedFields>0);
 assert.equal(r.benchmark.fields.publisher.inconclusive,1);
 assert.deepEqual(r.diagnostic,diagnostic);
});
test('failed checkpoint can be retried explicitly',async()=>{
 let checkpoint;
 const refs=[{id:record.id,fields:{publisher:{value:'Example Press',status:'verified',evidence:'synthetic'}}}];
 await run([record],refs,{research:async()=>{throw Error('simulated failure');},onProgress:s=>{checkpoint=s;}});
 const r=await run([record],refs,{checkpoint,retryFailed:true,research:async()=>result([row('Google Books'),row('Open Library')])});
 assert.equal(r.summary.failed,0);
 assert.equal(r.benchmark.fields.publisher.correct,1);
 assert.equal(r.predictions.length,1);
});

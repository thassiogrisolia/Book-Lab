import test from 'node:test';
import assert from 'node:assert/strict';
import {qualityMetrics,latencyMetrics,summarizePerformance,comparePerformance} from '../bie-performance.mjs';

const counts={correct:2,incorrect:1,inconclusive:1};
const cohort='a'.repeat(64);
const report=(value=counts,hash=cohort)=>({
 mode:'full',corePolicy:'2.3-draft',cohortFingerprint:hash,
 benchmark:{overall:value,fields:{title:value}},
 details:[{id:'private-id',ms:100,assessment:{partialEditionEvidence:[{title:'secret book'}]}},
   {id:'private-id2',ms:300,error:'Error'},{id:'private-id3',ms:900,assessment:{errors:['private text'],conflicts:[{}],identityConflicts:[{}]},decisions:[{state:'review-conflict'}]}],
 diagnostic:{results:[{source:'Open Library ISBN',status:200,outcome:'usable',ms:20},{source:'Google Books',status:429,outcome:'http-error',ms:30}]}
});
test('precision and coverage have distinct denominators',()=>{
 assert.deepEqual(qualityMetrics(counts),{...counts,attempted:3,verified:4,precision:2/3,coverage:3/4});
});
test('zero attempts are not 100 percent precision',()=>{
 const q=qualityMetrics({correct:0,incorrect:0,inconclusive:2});
 assert.equal(q.precision,null);assert.equal(q.coverage,0);
 assert.equal(qualityMetrics({correct:0,incorrect:0,inconclusive:0}).coverage,null);
});
test('latency excludes invalid samples and computes median and P95',()=>{
 assert.deepEqual(latencyMetrics([100,300,900,null,-10]),{sampleCount:3,meanMs:433.3,medianMs:300,p95Ms:900});
 assert.equal(latencyMetrics([]).p95Ms,null);
});
test('source diagnostics and conflict metrics are distinct from benchmark quality',()=>{
 const r=summarizePerformance(report());
 assert.equal(r.sources.availability,.5);assert.equal(r.cases.withIdentityConflicts,1);
 assert.equal(r.cases.withFieldConflicts,1);assert.equal(r.cases.blockedFields,1);
 assert.equal(r.cases.withPartialEvidence,1);assert.equal(r.cases.failed,1);
 assert.equal(r.successfulLatency.sampleCount,2);
});
test('aggregates omit private case IDs, titles and source errors',()=>{
 const json=JSON.stringify(summarizePerformance(report()));
 for(const privateValue of ['private-id','secret book','private text',cohort])assert.ok(!json.includes(privateValue));
});
test('comparison requires identical evaluation cohort and mode',()=>{
 const improved={correct:3,incorrect:0,inconclusive:1};
 const c=comparePerformance(report(),report(improved));
 assert.equal(c.comparable,true);assert.equal(c.coverageDelta,0);
 assert.ok(Math.abs(c.precisionDelta-1/3)<1e-10);
 assert.equal(comparePerformance(report(),report(improved,'b'.repeat(64))).comparable,false);
 assert.equal(comparePerformance(report(),{...report(improved),mode:'isbn'}).comparable,false);
 assert.equal(comparePerformance(report(),{...report(improved),cohortFingerprint:undefined}).comparable,false);
});
test('reject inconsistent totals and negative counts',()=>{
 assert.throws(()=>qualityMetrics({correct:-1,incorrect:0,inconclusive:1}));
 assert.throws(()=>summarizePerformance({...report(),benchmark:{overall:counts,fields:{}}}));
});

import {run} from '../bie-runner.mjs';
test('Runner records a stable cohort fingerprint independent of execution time',async()=>{
 const inputs=[{id:'a',title:'Example',author:'Alice',isbn:'9780306406157'}];
 const gold=[{id:'a',fields:{title:{value:'Example',status:'verified',evidence:'synthetic'}}}];
 const research=async()=>({rows:[],errors:[]});
 const a=await run(inputs,gold,{research}), b=await run(inputs,gold,{research});
 const c=await run(inputs,[{id:'a',fields:{title:{value:'Other',status:'verified',evidence:'synthetic'}}}],{research});
 assert.equal(a.cohortFingerprint,b.cohortFingerprint);
 assert.notEqual(a.cohortFingerprint,c.cohortFingerprint);
 assert.equal(comparePerformance(a,b).comparable,true);
 assert.equal(comparePerformance(a,c).comparable,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {LAB_MODULES,LAB_ASSETS,resolveLabAsset} from '../bie-lab-registry.mjs';
import {SAMPLE_RECORD,simulateBibliography} from '../bie-search-fixtures.mjs';
import {reviewBibliography} from '../bie-search.mjs';
test('Lab registry has unique and existing module links and assets',async()=>{
    assert.equal(LAB_MODULES.length,6);
    assert.equal(new Set(LAB_MODULES.map(x=>x.id)).size,6);
    assert.equal(new Set(LAB_MODULES.map(x=>x.href)).size,6);
    for(const asset of LAB_ASSETS)await access(new URL('../'+asset,import.meta.url));
    for(const mod of LAB_MODULES){
        assert.ok(LAB_ASSETS.includes(mod.href));
        const content=await readFile(new URL('../'+mod.href,import.meta.url),'utf8');
        assert.ok(content.includes('href="./bie-lab.html"'));
    }
});
test('Lab serves an explicit list and rejects other files',()=>{
    assert.equal(resolveLabAsset('/'),'bie-lab.html');
    assert.equal(resolveLabAsset('/bie-panel.js'),'bie-panel.js');
    for(const path of ['/index.html','/app.js','/../bie-panel.js','/%2e%2e/data.js','/.git/config','//bie-lab.html','/firebase-config.js','/bie-lab-local.mjs'])assert.equal(resolveLabAsset(path),null);
});
const assess=scenario=>reviewBibliography(SAMPLE_RECORD,{research:()=>simulateBibliography(scenario)});
test('Search fixture match yields proposals without writes',async()=>{
    const r=await assess('match');
    assert.ok(r.decisions.some(d=>d.state==='propose'&&d.field==='publisher'));
    assert.equal(r.writeAllowed,false);
});
test('Search fixture divergence preserves contradictory field',async()=>{
    const r=await assess('divergence');
    assert.ok(r.assessment.conflicts.some(c=>c.field==='publisher'));
});
test('Search fixture partial evidence is not a proposal',async()=>{
    const r=await assess('partial');
    assert.equal(r.assessment.partialEditionEvidence.length,1);
    assert.equal(r.decisions.filter(d=>d.state==='propose').length,0);
});
test('Search fixture has identity conflict and empty scenarios',async()=>{
    assert.ok((await assess('identity')).assessment.identityConflicts.length>0);
    assert.equal((await assess('empty')).assessment.candidates.length,0);
    assert.equal((await assess('error')).assessment.errors.length,1);
});
test('Fixture respects cancellation',async()=>{
    const c=new AbortController();c.abort();
    await assert.rejects(simulateBibliography('match',{signal:c.signal}),{name:'AbortError'});
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {crossValidateBibliography} from '../bibliography.js';

const isbn='9780306406157';

function assess(title,other){
    const row=(source,title)=>({
        source,title,authors:['Example Author'],
        isbns:[isbn],publisher:'Example Press'
    });

    return crossValidateBibliography({
        title,author:'Example Author',isbn
    },{
        rows:[row('Google Books',title),row('Open Library',other)],
        errors:[]
    });
}

test('Different Japanese titles remain distinct',()=>{
    const r=assess('\u9b3c\u6ec5\u306e\u5203','\u546a\u8853\u5efb\u6226');
    assert.equal(r.identityConflicts.length,1);
    assert.equal(r.agreements.length,0);
});

test('Identical Japanese titles remain identifiable',()=>{
    const r=assess('\u9b3c\u6ec5\u306e\u5203','\u9b3c\u6ec5\u306e\u5203');
    assert.ok(r.agreements.some(a=>a.field==='title'));
});

test('Japanese voiced characters remain distinct',()=>{
    const r=assess('\u30ac','\u30ab');
    assert.equal(r.identityConflicts.length,1);
});

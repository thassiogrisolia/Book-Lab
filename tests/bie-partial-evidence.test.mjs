
import test from 'node:test';
import assert from 'node:assert/strict';
import {crossValidateBibliography} from '../bibliography.js';

const record={title:'Example Book',author:'Example Author',isbn:'9780306406157'};

const candidate={
    source:'BrasilAPI - cbl',
    title:record.title,
    authors:[],
    isbns:[record.isbn],
    publisher:'Example Press'
};

function assess(row){
    return crossValidateBibliography(record,{rows:[row],errors:[]});
}

test('Missing authors produce partial evidence only',()=>{
    const r=assess(candidate);
    assert.equal(r.partialEditionEvidence.length,1);
    assert.equal(r.partialEditionEvidence[0].writeAllowed,false);
    assert.equal(r.agreements.length,0);
});

test('Wrong title is not partial matching evidence',()=>{
    assert.equal(assess({...candidate,title:'Other Book'}).partialEditionEvidence.length,0);
});

test('Different ISBN is not partial matching evidence',()=>{
    assert.equal(assess({...candidate,isbns:['9780131103627']}).partialEditionEvidence.length,0);
});

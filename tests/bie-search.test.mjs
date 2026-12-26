
import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewBibliography} from '../bie-search.mjs';

const record = {
    title:'Example',
    author:'Alice Example',
    isbn:'9780306406157',
    privateData:'never sent'
};

const row = source => ({
    source,
    title:record.title,
    authors:[record.author],
    isbns:[record.isbn],
    publisher:'Example Press'
});

test('Search delegates compatible sources to Core',async()=>{
    const r=await reviewBibliography(record,{
        research:async()=>({rows:[row('Google Books'),row('Open Library')],errors:[]})
    });
    assert.ok(r.decisions.some(d=>d.field==='publisher'&&d.state==='propose'));
    assert.equal(r.writeAllowed,false);
    assert.equal(r.automaticApproval,false);
});

test('Search does not send unrelated private fields',async()=>{
    await reviewBibliography(record,{
        research:async input=>{
            assert.deepEqual(Object.keys(input).sort(),['author','isbn','title']);
            return {rows:[],errors:[]};
        }
    });
});

test('Search respects cancellation',async()=>{
    const controller=new AbortController();
    controller.abort();
    await assert.rejects(reviewBibliography(record,{
        signal:controller.signal,
        research:async()=>{throw Error('Must not run');}
    }),{name:'AbortError'});
});

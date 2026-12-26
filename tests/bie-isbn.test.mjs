
import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalISBN} from '../bie-isbn.mjs';
import {canonicalISBN as legacyISBN} from '../bie-benchmark.mjs';

test('ISBN-10 converts to ISBN-13', () => {
    assert.equal(canonicalISBN('0-306-40615-2'),'9780306406157');
});

test('Invalid ISBNs remain rejected', () => {
    for (const value of ['9780306406158','978O306406157','123',null]) {
        assert.equal(canonicalISBN(value),null);
    }
});

test('Benchmark shares the validator', () => {
    assert.equal(legacyISBN,canonicalISBN);
    assert.equal(canonicalISBN('9791234567896'),'9791234567896');
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {decideBibliography} from '../bie-core.mjs';

const candidate = {
    field:'publisher',
    value:'Example Press',
    sourceFamilies:['cbl','open-library']
};

test('Core centralizes decisions without authorizing writes', () => {
    const r = decideBibliography({agreements:[candidate]});
    assert.equal(r.decisions[0].state,'propose');
    assert.equal(r.decisions[0].writeAllowed,false);
    assert.equal(r.decisions[0].automaticApproval,false);
});

test('Identity conflicts block edition decisions', () => {
    const r = decideBibliography({
        agreements:[candidate],
        identityConflicts:[{}]
    });
    assert.equal(r.decisions[0].state,'review-conflict');
});

test('Confidence remains associated with each candidate', () => {
    const r = decideBibliography({
        agreements:[{...candidate,sourceFamilies:['cbl']},candidate]
    });
    assert.deepEqual(
        r.decisions.map(d=>d.state),
        ['insufficient','propose']
    );
});

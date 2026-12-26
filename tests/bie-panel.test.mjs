
import test from 'node:test';
import assert from 'node:assert/strict';
import {proposalRows} from '../bie-panel.js';

test('Panel preserves each candidate decision',()=>{
    const rows=proposalRows({
        agreements:[{value:'A'},{value:'B'}],
        confidence:[{score:50},{score:60}],
        decisions:[{state:'insufficient'},{state:'propose'}]
    });
    assert.equal(rows[1].agreement.value,'B');
    assert.equal(rows[1].decision.state,'propose');
});

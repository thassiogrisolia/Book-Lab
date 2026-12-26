
import {researchExpanded,crossValidateBibliography} from './bibliography.js';
import {decideBibliography} from './bie-core.mjs';

export async function reviewBibliography(record, {
    reference = {},
    research = researchExpanded,
    signal
} = {}) {
    signal?.throwIfAborted();

    const query = {
        title:String(record.title || ''),
        author:String(record.author || ''),
        isbn:String(record.isbn || '')
    };

    const ref = {
        title:String(reference.title || ''),
        author:String(reference.author || '')
    };

    const result = await research(query,ref,{signal});
    signal?.throwIfAborted();

    const assessment = crossValidateBibliography(query,result,ref);

    return {
        assessment,
        ...decideBibliography(assessment),
        writeAllowed:false,
        automaticApproval:false
    };
}

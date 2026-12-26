import {compareCoverFeatures} from './cover-image.js';
import {decideCover} from './bie-core.mjs';
// Visual metrics are diagnostic, not calibrated equivalence probabilities.
export function evaluateVariants(reference,candidates,{bookId}={}){
 if(!Array.isArray(candidates))throw Error('Invalid candidates');
 return candidates.map(c=>({...c,visualMetrics:compareCoverFeatures(reference,c.features),equivalenceVerified:c.equivalenceVerified===true&&c.equivalenceEvidence?.verified===true&&c.equivalenceEvidence?.artworkId===c.artworkId&&typeof bookId==='string'&&!!bookId&&c.bookId===bookId&&c.equivalenceEvidence?.bookId===bookId}));
}
// Adapter for the catalogue: returns a proposed media patch without persistence.
export function prepareCoverUpdate({book,physical,reconstruction,candidates=[],referenceFeatures}={}){
 if(!book?.id)throw Error('Missing catalogue identity');
 const approved=['aprovado','approved'].includes(String(book.workflow?.coverApproval||'').trim().toLowerCase());
 const current={approved:approved||book.media?.digitalCover?.mode==='manual'||book.media?.cleanCoverData===true||book.media?.coverStatus==='confirmed'||book.provenance?.visual?.state==='confirmed'};
 const digital=evaluateVariants(referenceFeatures,candidates,{bookId:book.id});
 const associated=physical?.bookId===book.id?physical:null;
 const decision=decideCover({current,physical:associated,digital,reconstruction});
 const selected=decision.representation;
 const patch=['select-digital','select-reconstruction'].includes(decision.state)?{bookId:book.id,coverImage:selected.image,origin:decision.state==='select-digital'?'digital-equivalent':'reconstructed',source:decision.state==='select-digital'?selected.source||null:null}:null;
 return {decision,patch,writeAllowed:false};
}
export function benchmarkCovers(cases){
 if(!Array.isArray(cases))throw Error('Invalid benchmark cases');
 const seen=new Set();
 const rows=cases.map(c=>{
  if(!c?.id||seen.has(c.id)||!c.expected?.state)throw Error('Invalid benchmark case');
  seen.add(c.id);
  const result=prepareCoverUpdate(c.input);
  const correctState=result.decision.state===c.expected.state;
  const correctArtwork=c.expected.artworkId==null?null:result.decision.representation?.artworkId===c.expected.artworkId;
  return {id:c.id,state:result.decision.state,correct:correctState&&correctArtwork!==false,correctArtwork,unsafeDigital:result.decision.state==='select-digital'&&(c.expected.state!=='select-digital'||correctArtwork===false)};
 });
 return {total:rows.length,correct:rows.filter(r=>r.correct).length,unsafeDigital:rows.filter(r=>r.unsafeDigital).length,accuracy:rows.length?rows.filter(r=>r.correct).length/rows.length:null,rows};
}

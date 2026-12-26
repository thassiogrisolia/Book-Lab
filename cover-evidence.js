// Pure visual evidence helpers: inputs are already decoded, aligned grayscale samples.
export function differenceHash(samples){
  if(!samples||samples.length!==72||Array.from(samples).some(v=>!Number.isFinite(v)||v<0||v>255))throw new Error('Expected 9 x 8 grayscale samples');
  let bits='';
  for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits+=samples[y*9+x]>samples[y*9+x+1]?'1':'0';
  return bits;
}
export function hashSimilarity(a,b){
  if(typeof a!=='string'||typeof b!=='string'||!/^[01]{64}$/.test(a)||!/^[01]{64}$/.test(b))return null;
  return 1-[...a].filter((v,i)=>v!==b[i]).length/64;
}
export function assessCoverEvidence({bibliographicCompatible=false,blocking=false,physicalReferenceVerified=false,referenceHash,candidateHash,humanConfirmed=false}={}){
  const similarity=physicalReferenceVerified?hashSimilarity(referenceHash,candidateHash):null;
  const state=blocking?'bibliographic-conflict':humanConfirmed?'human-confirmed':similarity!==null?'visual-comparison-available':bibliographicCompatible?'bibliographic-candidate':'unverified';
  return {state,similarity,method:similarity===null?null:'dhash-64',automaticApproval:false,writeAllowed:false};
}

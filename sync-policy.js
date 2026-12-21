/* Book Lab: automatic synchronization policy (pure, independently testable). */
export const SYNC_DEBOUNCE_MS=20000;
export const MIN_SEND_INTERVAL_MS=90000;
export const LARGE_SEND_INTERVAL_MS=180000;
export function syncDecision({localRevision=null,dirty=false,hasBooks=false,remoteKnown=false,remoteRevision=null}={}){
  if(!remoteKnown)return 'check';
  if(remoteRevision!==localRevision){
    if(dirty||remoteRevision===null||(localRevision!==null&&remoteRevision<localRevision))return 'conflict';
    return 'pull';
  }
  if(dirty&&hasBooks)return 'push';
  return 'idle';
}
export function sendDelay({now=Date.now(),lastEdit=0,lastPush=0,remoteUpdatedAt=null,packedLength=0}={}){
  const parsedTime=Date.parse(remoteUpdatedAt||'')||0;
  const remoteTime=parsedTime<=now+60000?parsedTime:0;
  const interval=packedLength>=8*1024*1024?LARGE_SEND_INTERVAL_MS:MIN_SEND_INTERVAL_MS;
  const last=Math.max(lastPush||0,remoteTime);
  return Math.max(0,(lastEdit||0)+SYNC_DEBOUNCE_MS-now,last?last+interval-now:0);
}
export function retryDelay(count){return Math.min(300000,15000*2**Math.max(0,Math.min(5,Number(count||1)-1)));}
export function permanentSyncError(error){
  const code=String(error?.code||'');
  return /(?:resource-exhausted|permission-denied|size-limit|invalid-snapshot|invalid-manifest|integrity|snapshot-count|compression-unavailable|crypto-unavailable|empty-catalog|not-authenticated|not-authorized)/i.test(code);
}

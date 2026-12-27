import {buildBiePanel} from './bie-panel.js?v=0.8.0';
import {buildBieWorkspace} from './bie-workspace.js?v=0.8.0';
import {readingStatus,rarityClass,inRaritatum,RARITY_LABELS,READING_STATES,applyProductionPlan} from './bie-production.mjs?v=0.8.0';
import { BookStore, filterBooks, getStats, getCollections, downloadText, isApproved, getConfirmedCover, normalizeISBN, normalizeBook, planConfirmedCorrections } from './data.js?v=0.8.0';
import {readHistoricalWorkbook,reconcilePlan,fieldComparison,applyHistorical} from './historical.js?v=0.7.0';
import {buildCapturePanel,scanPending,evidenceSize} from './inventory.js?v=0.8.0';
import {coverURL,knownISBN,lookupKey,priorCover,rankCovers,batchLookup,exactBatchLookup,singleLookup,resolveAutomatic,selectedCover,recognizeCover,recognizedISBN,setGoogleBooksKey,COVER_ENGINE,containsEmail,bibliographicText,auditCoverSearch} from './covers.js?v=0.7.0';
import { buildLibraryRoom, bookShape, planUniverseGallery, spineWidth, spineShape, spineTone, galleryCollection, gallerySegmentKey, galleryCabinetIdentity, galleryCabinetTitle, galleryRowLabel, indexGalleryRepeats } from './shelves.js?v=0.7.8';
import {createCoverFrame,savedCrop,cropSource,normalizedCrop,portraitCrop,clearCoverFrameCache} from './cover-frame.js?v=0.6.4';
import {reviewQueue,reviewConfidence,reviewCoverEdit,reviewMismatch,recentCoverSelections,planCoverUndos} from './cover-review.js?v=0.7.11';
import {syncDecision,sendDelay,retryDelay,permanentSyncError} from './sync-policy.js?v=0.6.3';

let editorBiePanel=null,bieWorkspace=null,bieInitialId='';
const $ = id => document.getElementById(id);
const el = (tag, cls, value) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined && value !== null) node.textContent = String(value);
  return node;
};
const clean = value => value === null || value === undefined ? '' : String(value).trim();
const norm = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const pick = (...values) => values.find(value => value !== undefined && value !== null && clean(value) !== '') ?? '';
const list = value => Array.isArray(value) ? value.filter(Boolean).map(clean) : clean(value) ? [clean(value)] : [];
const unique = values => [...new Set(values.filter(value => clean(value) !== ''))];
const clone = value => JSON.parse(JSON.stringify(value));
const pathGet = (value, path) => path.split('.').reduce((object, key) => object?.[key], value);
function pathSet(object, path, value) {
  const keys = path.split('.');
  for (const key of keys.slice(0, -1)) {
    if (!object[key] || typeof object[key] !== 'object' || Array.isArray(object[key])) object[key] = {};
    object = object[key];
  }
  object[keys.at(-1)] = value;
}
const bookId = b => clean(pick(b.id,b.codigo));
const title = b => pick(b?.work?.title,b?.titulo,'Título a confirmar');
const translatedTitle = b => clean(b?.work?.titleTranslation||b?.titulo_traduzido);
const authors = b => list(pick(b?.work?.authors,b?.autor_ou_credito)).join('; ');
const group = b => pick(b?.work?.group,b?.grupo,b?.group,'Sem grupo');
const local = b => pick(b?.ownership?.local,b?.local,'Sem localização');
const approval = b => pick(b?.workflow?.approval,b?.aprovacao,'Pendente');
const state = b => pick(b?.workflow?.editionStatus,b?.situacao,'Edição a conferir');
const loan = b => norm(pick(b?.ownership?.status,b?.ownership?.loan?.status,b?.situacao)).includes('emprest');
const publisher = b => pick(b?.edition?.publisher,b?.editora);
const collection = b => pick(b?.work?.collection,b?.collection,b?.colecao);
const universe = b => pick(b?.work?.universe,b?.universo);
const themes = b => unique([...list(b?.work?.subjects),...list(b?.work?.genres)]);
const approved = value => ['aprovado','aprovada','confirmado','confirmada','homologado','homologada'].includes(norm(value));
export const conflictKey = item => JSON.stringify([item?.field,item?.original,item?.newValue,item?.options,item?.note]);
export const unresolvedConflicts = b => (Array.isArray(b?.provenance?.conflicts)?b.provenance.conflicts:[]).filter(item=>!list(b?.workflow?.resolvedConflictKeys).includes(conflictKey(item)));
const researchDone = b => ['pesquisa complementar registrada','pesquisa concluida','pesquisa complementar concluida'].includes(norm(b?.workflow?.researchStatus));
const physicalChecked = b => norm(b?.ownership?.inventoryStatus)==='conferido fisicamente';
const locationPending = b => ['','a confirmar','sem localizacao','sem localizacao confirmada','ex','ad'].includes(norm(local(b)))||(!physicalChecked(b)&&(!/^(P\d{2}|C\d{2})$/i.test(clean(local(b)))||norm(b?.ownership?.inventoryStatus).includes('localizacao fisica pendente')));
const duplicatesPending = b => !!clean(b?.ownership?.duplicateGroup)&&!['exemplares distintos confirmados','conciliacao concluida','sem duplicidade confirmada'].includes(norm(b?.ownership?.duplicateStatus));
const coverPending = b => !coverImage(b)||(!b?.media?.digitalCover?.mode&&!approved(b?.workflow?.coverApproval||b?.media?.coverReview));
export function reviewReasons(b){
  const reasons=[];
  if(!isApproved(b))reasons.push('Aprovação da ficha');
  if(list(b?.workflow?.missingFields).length)reasons.push('Campos incompletos');
  if(coverPending(b))reasons.push('Curadoria de capa');
  if(!researchDone(b))reasons.push('Pesquisa bibliográfica');
  if(unresolvedConflicts(b).length)reasons.push('Divergências');
  if(locationPending(b))reasons.push('Localização');
  if(!physicalChecked(b))reasons.push('Conferência física');
  if(duplicatesPending(b))reasons.push('Possíveis duplicidades');
  if(scanPending(b))reasons.push('Digitalização bibliográfica');
  return reasons;
}
const REVIEW_KINDS=['Aprovação da ficha','Campos incompletos','Curadoria de capa','Pesquisa bibliográfica','Divergências','Localização','Conferência física','Possíveis duplicidades','Digitalização bibliográfica'];

// Never load the legacy/unscoped browser catalog. Each authenticated UID gets its own store.
let store = new BookStore({persistence:false});
let cloud = null, authUser = null, authEpoch = 0, remoteManifest = null, syncBusy = false, busyLabel = 'Processando…';
let activeView = 'room', currentBook = null, creating = false, dirty = false;
let historySession=null,capturePanel=null,coverReviewSession=null;
let roomName='', roomRepeatKey='', roomPerspective=true, selectedSpine=null, roomFlight=null;
let toastTimer,coverScan=null,editorCoverSearch=null;
let autoTimer=null,manifestStop=null,checkInFlight=false,forceManifestCheck=false,retryAt=0,failures=0,lastLocalChange=0,lastPush=0,autoBlocked='';
const brokenCoverUrls=new Set();
const baseFilters = new Map([
  ['filter-location','local'], ['filter-status','approval'], ['filter-group','group'],
  ['filter-author','author'], ['filter-collection','collection'], ['filter-cover','coverStatus'],
  ['filter-loan','loanStatus'], ['filter-edition','editionStatus'],
  ['filter-universe','universe'], ['filter-theme','theme'], ['filter-subject','subject'], ['filter-review-kind','reviewKind'], ['filter-reading','reading'], ['filter-rarity','rarity'],
]);

function toast(message, type='info') {
  const inEditor=!!$('book-dialog')?.open;
  const node = inEditor ? $('editor-feedback') : $('toast');
  if (!node) return;
  const other=inEditor?$('toast'):$('editor-feedback');
  if(other)other.hidden=true;
  node.textContent = message;
  node.hidden = false;
  node.classList.toggle('is-error',type==='error');
  node.setAttribute('role',type === 'error' ? 'alert' : 'status');
  clearTimeout(toastTimer);
  // Modal dialogs are in the top layer. Keep validation/persistence errors visible inside them.
  if(!inEditor||type!=='error')toastTimer = setTimeout(() => { node.hidden = true; }, type === 'error' ? 12000 : 6500);
}

function setAuthStatus(message,error='') {
  if($('auth-status'))$('auth-status').textContent=message;
  if($('auth-error')){$('auth-error').textContent=error;$('auth-error').hidden=!error;}
}
function setSignedOut({message='Entre com sua conta Google para acessar o acervo.',error=''}={}) {
  if($('app'))$('app').hidden=true;
  if(document.querySelector('.skip-link'))document.querySelector('.skip-link').hidden=true;
  if($('auth-gate'))$('auth-gate').hidden=false;
  if($('btn-logout'))$('btn-logout').hidden=true;
  for(const id of ['btn-sync-pull','btn-sync-push'])if($(id)){$(id).hidden=true;$(id).disabled=true;}
  if($('account-name'))$('account-name').textContent='';
  setAuthStatus(message,error);
}
function setSignedIn(user) {
  if($('app'))$('app').hidden=false;
  if(document.querySelector('.skip-link'))document.querySelector('.skip-link').hidden=false;
  if($('auth-gate'))$('auth-gate').hidden=true;
  if($('btn-logout'))$('btn-logout').hidden=false;
  if($('account-name'))$('account-name').textContent=user.displayName||user.email||'Conta Google';
  for(const id of ['btn-sync-pull','btn-sync-push'])if($(id)){$(id).hidden=false;$(id).disabled=false;}
}
function clearPrivateUI() {
  editorBiePanel?.cancel();editorBiePanel=null;bieWorkspace?.dispose();bieWorkspace=null;bieInitialId='';$('bie-workspace')?.replaceChildren();
  coverReviewSession=null;$('cover-recovery-content')?.replaceChildren();$('cover-review-target')?.replaceChildren();$('cover-review-content')?.replaceChildren();if($('cover-review-feedback'))$('cover-review-feedback').textContent='';
  coverScan?.abort();coverScan=null;editorCoverSearch?.abort();editorCoverSearch=null;brokenCoverUrls.clear();clearCoverFrameCache();
  if($('cover-progress'))$('cover-progress').textContent='';if($('btn-cover-stop'))$('btn-cover-stop').hidden=true;
  capturePanel?.cancel();capturePanel=null;historySession=null;$('history-results')?.replaceChildren();if($('history-file'))$('history-file').value='';
  dirty=false; currentBook=null;clearConfirmedCorrectionDialog();
  for(const dialog of document.querySelectorAll('dialog[open]')){if(dialog.close)dialog.close();else dialog.removeAttribute('open');}
  for(const id of ['books-grid','shelves-grid','pending-grid','book-editor','collections-grid','room-scene','room-collection','room-repeats','room-detail-content','trash-list','review-queues'])$(id)?.replaceChildren();
  if($('room-summary'))$('room-summary').textContent='';
  closeRoomDetail();
  if($('inventory-summary'))$('inventory-summary').textContent='';if($('cover-summary'))$('cover-summary').textContent='';
  if($('room-grouping'))$('room-grouping').value='curated';
  if($('room-gaps'))$('room-gaps').checked=true;
  if($('room-optional'))$('room-optional').checked=false;
  roomName='';roomRepeatKey='';roomPerspective=true;
  $('collection-gap-list')?.remove();
  $('collections-grid')?.replaceChildren();
  for(const id of baseFilters.keys()){const select=$(id);if(select)select.replaceChildren(new Option('Todos',''));}
  if($('search-input'))$('search-input').value='';
  if($('dialog-title'))$('dialog-title').textContent='Ficha';
  if($('visible-count'))$('visible-count').textContent='0';
  if($('trash-count'))$('trash-count').textContent='0';
  for(const id of ['stats-total','stats-confirmed','stats-covers','stats-pending'])if($(id))$(id).textContent='0';
  if($('toast')){$('toast').hidden=true;$('toast').textContent='';}
  activeView='room';
}
const revisionOf = manifest => manifest?.revision ?? manifest?.cloudRevision ?? null;
const syncState = () => store.meta?.localSync || {revision:null,dirty:!!store.books.length};
const online=()=>typeof navigator==='undefined'||navigator.onLine!==false;
function decision(){const local=syncState();return syncDecision({localRevision:local.revision??null,dirty:!!local.dirty,hasBooks:!!store.books.length,remoteKnown:remoteManifest!==undefined,remoteRevision:revisionOf(remoteManifest)});}
function markCloudDirty(){lastLocalChange=Date.now();store.meta={...store.meta,localSync:{...syncState(),revision:syncState().revision??null,dirty:true}};}
function clearAutoTimer(){if(autoTimer!==null)clearTimeout(autoTimer);autoTimer=null;}
function stopAutoSync(){clearAutoTimer();manifestStop?.();manifestStop=null;checkInFlight=false;forceManifestCheck=false;retryAt=0;failures=0;lastLocalChange=0;lastPush=0;autoBlocked='';}
function setSyncBusy(busy,label='Processando…'){
  syncBusy=busy;busyLabel=label;if(busy)clearAutoTimer();
  for(const id of ['btn-sync-pull','btn-sync-push','btn-import','btn-add-book','btn-logout','btn-save-book','btn-delete-book','btn-cover-scan','btn-cover-review','btn-cover-recovery','import-file','btn-history','btn-confirmed-corrections','history-file','btn-scan-next','btn-save-next'])if($(id))$(id).disabled=busy||!authUser;
  for(const button of document.querySelectorAll('#trash-list button'))button.disabled=busy||!authUser;
  updateCoverReviewButton();updateSyncLabel();if(!busy)scheduleAutoSync();
}
function updateSyncLabel(){
  const node=$('sync-status');if(!node)return;
  if(!authUser){node.textContent='Login necessário';return;}
  if(syncBusy){node.textContent=busyLabel;return;}
  if(!online()){node.textContent='Sem conexão — dados locais preservados';return;}
  const local=syncState(),action=decision();
  if(action==='conflict'){node.textContent='Divergência — versões preservadas; exporte e revise';return;}
  if(autoBlocked){node.textContent='Sincronização automática pausada — '+autoBlocked;return;}
  if(action==='check'){node.textContent='Nuvem indisponível — reconexão automática';return;}
  if(action==='pull'){node.textContent='Atualização na nuvem — '+(currentBook?'aguardando fechar a ficha':'recebimento automático');return;}
  if(local.dirty){node.textContent='Alterações locais — envio automático '+(currentBook?'após fechar a ficha':coverReviewSession?'após fechar a revisão':'em breve');return;}
  node.textContent=revisionOf(remoteManifest)===null?'Nuvem privada — sem catálogo salvo':'Sincronizado com a nuvem privada · automático';
}
function sessionStill(epoch,uid){return authEpoch===epoch&&authUser?.uid===uid;}
function automaticAllowed(){return !!authUser&&!syncBusy&&!currentBook&&!coverReviewSession&&!checkInFlight&&online()&&!autoBlocked;}
function delayForSend(){return sendDelay({now:Date.now(),lastEdit:lastLocalChange,lastPush,remoteUpdatedAt:remoteManifest?.updatedAt,packedLength:remoteManifest?.packedLength||0});}
function scheduleAutoSync({check=false}={}){
  if(check)forceManifestCheck=true;
  clearAutoTimer();
  if(autoBlocked==='o navegador não gravou as alterações'&&syncState().dirty&&!String(store.storageStatus).startsWith('Memória'))autoBlocked='';
  if(!automaticAllowed()){updateSyncLabel();return;}
  // Never publish an in-memory mutation after a local persistence failure.
  if(syncState().dirty&&store.books.length&&String(store.storageStatus).startsWith('Memória')){
    autoBlocked='o navegador não gravou as alterações';updateSyncLabel();return;
  }
  const action=decision();let wait=-1;
  if(forceManifestCheck||action==='check')wait=0;
  else if(action==='pull')wait=350;
  else if(action==='push')wait=delayForSend();
  if(wait<0){updateSyncLabel();return;}
  wait=Math.max(wait,retryAt-Date.now(),0);
  autoTimer=setTimeout(()=>{autoTimer=null;void runAutoSync();},wait);
  updateSyncLabel();
}
function acceptManifest(manifest,{fromWatch=false}={}){
  const prev=revisionOf(remoteManifest),next=revisionOf(manifest);
  // A listener can deliver an older server snapshot just after our own commit.
  // Confirm a missing/regressed pointer via an independent server read.
  if(fromWatch&&prev!==null&&(next===null||next<prev)){forceManifestCheck=true;return;}
  remoteManifest=manifest;
}
function syncFailure(error,{manual=false,watch=false}={}){
  const previous=failures;failures++;
  const permanent=permanentSyncError(error);
  if(permanent)autoBlocked=error?.code?.includes('resource-exhausted')?'limite de armazenamento ou operações da nuvem':error?.message||'verifique a configuração e tente manualmente';
  else retryAt=Date.now()+retryDelay(failures);
  remoteManifest=undefined;forceManifestCheck=true;
  if(manual||(!watch&&previous===0))toast('Sincronização '+(permanent?'pausada':'pendente')+': '+(error?.message||'conexão indisponível')+'. Dados locais preservados.','error');
  updateSyncLabel();
}
function syncSucceeded(){failures=0;retryAt=0;autoBlocked='';}
function startManifestWatch(){
  if(!authUser||manifestStop||typeof cloud?.watchManifest!=='function')return;
  const epoch=authEpoch,uid=authUser.uid;
  try{
    manifestStop=cloud.watchManifest(manifest=>{
      if(!sessionStill(epoch,uid))return;
      acceptManifest(manifest,{fromWatch:true});scheduleAutoSync();
    },error=>{
      if(!sessionStill(epoch,uid))return;
      manifestStop?.();manifestStop=null;
      syncFailure(error,{watch:true});scheduleAutoSync();
    });
  }catch(error){syncFailure(error,{watch:true});scheduleAutoSync();}
}
async function runAutoSync(){
  if(!automaticAllowed())return;
  if(!forceManifestCheck&&decision()==='push'&&delayForSend()>0){scheduleAutoSync();return;}
  if(forceManifestCheck||decision()==='check'){
    const epoch=authEpoch,uid=authUser.uid;
    forceManifestCheck=false;checkInFlight=true;
    try{
      const manifest=await cloud.getRemoteManifest();
      if(!sessionStill(epoch,uid))return;
      if(syncBusy){forceManifestCheck=true;return;}
      acceptManifest(manifest);
      startManifestWatch();
      if(decision()==='idle')syncSucceeded();
    }catch(error){if(sessionStill(epoch,uid))syncFailure(error,{watch:true});}
    finally{if(sessionStill(epoch,uid)){checkInFlight=false;scheduleAutoSync();}}
    return;
  }
  const action=decision();
  if(action==='push')await pushCloud({automatic:true});
  else if(action==='pull')await pullCloud({automatic:true});
}
function sanitizedCoverSearches(books){
  let corrected=0;const next=books.map(book=>{const cleanBook=auditCoverSearch(book);if(cleanBook!==book)corrected++;return cleanBook;});
  return {books:corrected?next:books,corrected};
}
async function auditLocalCoverSearches(localStore){
  const checked=sanitizedCoverSearches(localStore.books);if(!checked.corrected)return 0;
  const priorBooks=localStore.books,priorMeta=localStore.meta;
  localStore.books=checked.books;localStore.meta={...priorMeta,localSync:{...priorMeta.localSync,revision:priorMeta.localSync?.revision??null,dirty:true}};
  try{await localStore.save();return checked.corrected;}
  catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;throw error;}
}
async function restoreRemote(localStore,payload,manifest){
  if(!payload)throw new Error('Nenhum catálogo foi encontrado na nuvem.');
  const revision=revisionOf(payload)??revisionOf(manifest);
  const priorBooks=localStore.books,priorMeta=localStore.meta;
  const checked=sanitizedCoverSearches(payload.books);
  const catalog={...payload,books:checked.books,meta:{...(payload.meta||{}),localSync:{revision,dirty:!!checked.corrected,lastPushAt:priorMeta?.localSync?.lastPushAt||0}}};
  if(checked.corrected)lastLocalChange=Date.now();
  try{await localStore.import(catalog,{merge:false});}
  catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;throw error;}
}
async function activateAccount(user){
  const epoch=++authEpoch;stopAutoSync();authUser=null;syncBusy=false;remoteManifest=null;
  setSignedOut({message:user?'Abrindo seu acervo privado…':'Entre com sua conta Google para acessar o acervo.'});
  clearPrivateUI();store=new BookStore({persistence:false});
  if(!user?.uid){if($('btn-login'))$('btn-login').disabled=!cloud;return;}
  if(Array.isArray(user.providerData)&&!user.providerData.some(provider=>provider.providerId==='google.com')){
    setAuthStatus('Entre com sua conta Google.','Esta sessão não está vinculada ao Google.');
    try{await cloud.signOut();}catch{/* keep private views locked */}
    if(authEpoch===epoch&&$('btn-login'))$('btn-login').disabled=false;return;
  }
  if($('btn-login'))$('btn-login').disabled=true;
  const localStore=new BookStore({namespace:`${cloud?.app?.options?.projectId || 'booklab'}/${user.uid}`});
  try{
    await localStore.load();
    let manifest;
    try{
      manifest=await cloud.getRemoteManifest();
      if(authEpoch!==epoch)return;
      if(!localStore.books.length&&!localStore.meta?.localSync?.dirty&&manifest){
        const payload=await cloud.pull();if(authEpoch!==epoch)return;
        await restoreRemote(localStore,payload,manifest);
        manifest={...manifest,revision:revisionOf(payload)??revisionOf(manifest)};
      }
    }catch(error){manifest=undefined;setAuthStatus('Acervo local disponível.',error.message||'A nuvem está indisponível.');}
    if(authEpoch!==epoch)return;
    let audited=0,auditError=false;
    // Audit only a current or already-dirty cache. A clean stale catalogue is
    // audited as part of the next remote restore, avoiding a false divergence.
    if(localStore.meta?.localSync?.dirty||(manifest!==undefined&&revisionOf(manifest)===(localStore.meta?.localSync?.revision??null))){
      try{audited=await auditLocalCoverSearches(localStore);}catch{auditError=true;}
    }
    if(authEpoch!==epoch)return;
    authUser=user;store=localStore;remoteManifest=manifest;
    lastPush=Number(localStore.meta?.localSync?.lastPushAt)||0;
    if(syncState().dirty)lastLocalChange=Date.now();
    setSignedIn(user);setSyncBusy(false);refreshFilters();render();startManifestWatch();
    if(auditError)toast('Não foi possível gravar a limpeza do cache de pesquisa; nenhuma ficha foi alterada.','error');
    else if(audited)toast('Pesquisa de capas: '+audited+' ficha(s) tiveram o cache auxiliar limpo.');
    else if(manifest===undefined)toast('Nuvem indisponível. O Book Lab tentará reconectar automaticamente.','error');
  }catch(error){if(authEpoch!==epoch)return;setSignedOut({message:'Não foi possível abrir seu acervo.',error:error.message||'Erro ao acessar o armazenamento.'});if($('btn-login'))$('btn-login').disabled=false;}
}
async function pushCloud({automatic=false}={}){
  if(!authUser||syncBusy||(automatic&&currentBook))return;
  if(automatic&&decision()!=='push')return;
  const epoch=authEpoch,uid=authUser.uid,localStore=store;
  if(!localStore.books.length){if(!automatic)toast('Não envie um catálogo vazio sobre uma versão remota.','error');return;}
  if(!automatic){autoBlocked='';retryAt=0;}
  setSyncBusy(true,automatic?'Enviando alterações automaticamente…':'Sincronizando…');
  try{
    const manifest=await cloud.getRemoteManifest();if(!sessionStill(epoch,uid))return;
    remoteManifest=manifest;const remote=revisionOf(manifest),base=syncState().revision??null;
    if(remote!==base){toast('A versão da nuvem mudou. Exporte um backup local e restaure a nuvem antes de mesclar; nenhum dado remoto foi sobrescrito.','error');return;}
    if(!automatic&&!confirm(`Enviar ${localStore.activeBooks.length} fichas ativas, ${localStore.trashedBooks.length} na lixeira e suas fotos para o armazenamento privado da sua conta Google?`))return;
    const payload={books:localStore.books,meta:{...localStore.meta}};delete payload.meta.localSync;
    const next=await cloud.push(payload,{expectedRevision:base});if(!sessionStill(epoch,uid))return;
    // Never regress a newer manifest already received by the listener.
    if(remoteManifest===undefined||revisionOf(remoteManifest)===null||revisionOf(remoteManifest)<=revisionOf(next))remoteManifest=next;
    lastPush=Date.now();syncSucceeded();
    localStore.meta={...localStore.meta,localSync:{revision:revisionOf(next),dirty:false,lastPushAt:lastPush}};
    try{await localStore.save();}catch(error){if(sessionStill(epoch,uid)){autoBlocked='o navegador não gravou o controle local';toast('Envio concluído, mas o navegador não conseguiu salvar o controle local da sincronização.','error');}return;}
    if(sessionStill(epoch,uid)&&!automatic)toast('Acervo sincronizado com sua conta Google.');
  }catch(error){if(sessionStill(epoch,uid))syncFailure(error,{manual:!automatic});}
  finally{if(sessionStill(epoch,uid))setSyncBusy(false);}
}
async function pullCloud({automatic=false}={}){
  if(!authUser||syncBusy||(automatic&&currentBook))return;
  if(automatic&&decision()!=='pull')return;
  const epoch=authEpoch,uid=authUser.uid,localStore=store;
  if(!automatic){autoBlocked='';retryAt=0;}
  setSyncBusy(true,automatic?'Recebendo atualização automaticamente…':'Restaurando da nuvem…');
  try{
    const manifest=await cloud.getRemoteManifest();if(!sessionStill(epoch,uid))return;remoteManifest=manifest;
    if(!manifest){if(!automatic)toast('A conta ainda não possui catálogo na nuvem.');return;}
    if(automatic&&decision()!=='pull')return;
    if(!automatic&&localStore.books.length&&!confirm('Restaurar a versão da nuvem substituirá o acervo local. Exporte um backup JSON antes se precisar preservar as alterações. Continuar?'))return;
    const payload=await cloud.pull();if(!sessionStill(epoch,uid))return;
    // The pull reads a manifest again and may have returned a later revision.
    // Never auto-restore an older/equal revision or any dirty local catalogue.
    if(automatic&&(syncState().dirty||revisionOf(payload)===null||revisionOf(payload)<=(syncState().revision??0)))return;
    await restoreRemote(localStore,payload,manifest);if(!sessionStill(epoch,uid))return;
    const restored=revisionOf(payload)??revisionOf(manifest);
    if(remoteManifest===undefined||revisionOf(remoteManifest)===null||revisionOf(remoteManifest)<=restored)remoteManifest={...manifest,revision:restored};
    syncSucceeded();refreshFilters();render();if(!automatic)toast('Versão privada restaurada.');
  }catch(error){if(sessionStill(epoch,uid))syncFailure(error,{manual:!automatic});}
  finally{if(sessionStill(epoch,uid))setSyncBusy(false);}
}

/* JSON-only ingestion of the original HTML; never create an HTML DOM, evaluate its JS, or fetch its assets. */
export function readJSONLiteral(source, offset) {
  let pos = offset;
  while (/\s/u.test(source[pos] || '')) pos++;
  const start = pos, stack = [];
  if (source[pos] !== '[' && source[pos] !== '{') throw new Error('Literal JSON não encontrado.');
  let quoted = false, escaped = false;
  for (; pos < source.length; pos++) {
    const char = source[pos];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') {
      const opener = stack.pop();
      if ((char === '}' && opener !== '{') || (char === ']' && opener !== '[')) throw new Error('Estrutura JSON inválida.');
      if (!stack.length) return { value: JSON.parse(source.slice(start,pos+1)), end: pos+1 };
    }
  }
  throw new Error('O arquivo HTML contém um bloco de dados incompleto.');
}

function isLocalImage(value) {
  return typeof value === 'string' && /^data:image\/(?:webp|jpeg|jpg|png|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(value);
}

function convertLegacy(z) {
  if (!z || typeof z !== 'object' || Array.isArray(z)) throw new Error('Ficha inválida.');
  // The compact HTML keys deliberately preserve candidates separately from the physical edition.
  if (!('t' in z) && !('k' in z)) return z;
  return {
    codigo: z.id, local: z.k, titulo: z.t, autor_ou_credito: z.a,
    isbn_referencia: z.isbn, editora: z.pub, ano: z.year, paginas: z.pg,
    observacoes: z.note, foto_frontal: z.photo || null, referencias_fotograficas: z.refs || [],
    fonte_para_conferencia: z.url, outra_fonte: z.link2, numero_localizado_na_pesquisa: z.same,
    isbn_candidato: z.alt, paginas_candidato: z.apg, ano_candidato: z.ayear,
    editora_candidato: z.apub, idioma_referencia: z.lang, situacao: z.status,
    grupo: z.group, arquivos_de_origem: z.files || [], aprovacao: z.revisao || z.approval || 'Pendente',
    tipo_de_capa: z.coverType, imagem_candidata: z.pic, pagina_imagem_candidata: z.ref,
    isbn_invalido: z.err, revisao: z.revisao,
  };
}

export function parseOriginalHTML(source) {
  const marker = /\b(?:const|let|var)\s+data\s*=\s*(?=\[)/g.exec(source);
  if (!marker) throw new Error('Formato HTML desconhecido. Importe o Book-Lab.html original ou o JSON do acervo.');
  const parsed = readJSONLiteral(source, marker.index + marker[0].length);
  if (!Array.isArray(parsed.value) || !parsed.value.length || !parsed.value.every(item => item && typeof item === 'object' && (item.id || item.codigo))) {
    throw new Error('O HTML não contém uma lista válida de fichas.');
  }
  const tail = source.slice(parsed.end, Math.min(source.length, parsed.end+512));
  const photoMarker = /(?:^|[,;\s])(?:const\s+|let\s+|var\s+)?photos\s*=\s*(?=\{)/.exec(tail);
  const photos = {};
  if (photoMarker) {
    const photoParsed = readJSONLiteral(source, parsed.end+photoMarker.index+photoMarker[0].length);
    if (!photoParsed.value || Array.isArray(photoParsed.value)) throw new Error('Mapa de fotografias inválido.');
    for (const [key,value] of Object.entries(photoParsed.value)) {
      if (/^\d+$/.test(key) && isLocalImage(value)) photos[key] = value;
    }
  }
  const records = parsed.value.map(convertLegacy);
  // The legacy HTML reserves photo 900 for a provisional illustration. Assign it only
  // if a single explicitly labelled recreation exists; it must not become an actual cover.
  const provisional = records.filter(record=>norm(record.tipo_de_capa).includes('recriacao'));
  if (photos['900'] && provisional.length===1) provisional[0].media={...(provisional[0].media||{}),provisionalPhotoRef:'900'};
  const previous=source.match(/([\d]+)\s+exemplares\b/i)?.[1];
  return { acervo: records, meta: { photos, originalHtml: true, fichas: records.length,
    inventario_preliminar: true, ...(previous?{contagem_anterior:Number(previous)}:{}),
    notas: 'Fotos incorporadas ao HTML original. Referências externas continuam candidatas. A contagem física não está homologada.' } };
}

function decodeImport(text, name) {
  if (/\.html?$/i.test(name) || /^\s*(?:<!doctype\s+html|<html)/i.test(text)) return parseOriginalHTML(text);
  const json = JSON.parse(text.replace(/^\uFEFF/,''));
  if (Array.isArray(json)) return json.map(convertLegacy);
  if (Array.isArray(json?.acervo)) return {...json,acervo:json.acervo.map(convertLegacy)};
  if (Array.isArray(json?.books)) return {...json,books:json.books.map(convertLegacy)};
  throw new Error('Arquivo sem lista de fichas reconhecível.');
}

function getPhoto(ref) {
  const key = clean(ref);
  if (!key || key === '0') return '';
  const value = store.meta?.photos?.[key];
  return isLocalImage(value) ? value : '';
}
function coverImage(book) {
  const digital=book?.media?.digitalCover;
  const url=['auto','manual'].includes(digital?.mode)&&(digital.mode!=='auto'||digital.lookupKey===lookupKey(book))?coverURL(digital.url):'';
  if(url&&!brokenCoverUrls.has(url))return url;
  // Raw reference photos are never displayed on the cover or the 3D shelf.
  const localImage=book?.media?.cleanCoverData===true?getConfirmedCover({...book,media:{...book.media,frontPhotoRef:null}},{}):'';
  return isLocalImage(localImage)?localImage:'';
}
function coverError(src){if(coverURL(src)){brokenCoverUrls.add(src);if(authUser)updateStats();}}
function displayCover(book,src,label,onError){const shape=bookShape(book);return createCoverFrame(src,label,{crop:savedCrop(book,src),onError,expectedRatio:shape.ratio,estimated:shape.estimated});}
function digitalLabel(book){const mode=book?.media?.digitalCover?.mode;return mode==='auto'?'Capa localizada automaticamente':mode==='manual'?'Capa escolhida por você':book?.media?.cleanCoverData?'Imagem limpa anexada':'';}
function safeExternal(value) {
  try { const url = new URL(clean(value)); return (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : ''; } catch { return ''; }
}
function addLink(parent, label, value) {
  const url = safeExternal(value);
  if (!url) return;
  const link = el('a','external-link',label+' ↗');
  link.href = url; link.target='_blank'; link.rel='noopener noreferrer';
  parent.append(link);
}

function coverStatus(book) {
  if (coverImage(book)) return digitalLabel(book)||'Capa disponível';
  if(book?.media?.digitalCover?.url)return 'Capa digital indisponível';
  if (book?.media?.coverSearch?.candidates?.length) return 'Alternativas para selecionar';
  if (pick(book?.media?.frontPhotoRef,book?.foto_frontal)) return 'Foto de referência privada';
  if (book?.media?.candidateImage || book?.imagem_candidata) return 'Candidata a conferir';
  return 'Capa pendente';
}
const needsReview = book => reviewReasons(book).length>0;
function optionList(select, values) {
  if (!select) return;
  const previous = select.value, first = select.options[0]?.textContent || 'Todos';
  select.replaceChildren(new Option(first,''));
  for (const value of unique(values).sort((a,b)=>String(a).localeCompare(String(b),'pt-BR',{numeric:true,sensitivity:'base'}))) {
    select.add(new Option(value,value));
  }
  if ([...select.options].some(o=>o.value===previous)) select.value=previous;
}
function refreshFilters() {
  const books = store.activeBooks;
  optionList($('filter-location'),books.map(local));
  optionList($('filter-status'),books.map(approval));
  optionList($('filter-group'),books.map(group));
  optionList($('filter-author'),books.flatMap(b=>list(b?.work?.authors || b?.autor_ou_credito)));
  optionList($('filter-collection'),books.map(collection));
  optionList($('filter-universe'),books.map(universe));
  optionList($('filter-theme'),books.flatMap(themes));
  optionList($('filter-subject'),books.flatMap(b=>list(b.work?.subjects)));
  optionList($('filter-review-kind'),REVIEW_KINDS);
  optionList($('filter-cover'),books.map(coverStatus));
  optionList($('filter-loan'),['Emprestado','No acervo']);
  optionList($('filter-edition'),books.map(state));
  optionList($('filter-reading'),[...READING_STATES,'A conferir']);
  optionList($('filter-rarity'),[...Object.values(RARITY_LABELS),'Camera Raritatum']);
}

function currentFilters() {
  const filters = {query: $('search-input')?.value || '', sort: $('sort-select')?.value || 'id-asc'};
  for (const [id,key] of baseFilters) filters[key] = $(id)?.value || '';
  return filters;
}
function filtered() {
  const filters = currentFilters();
  // The cover and loan options describe actual local availability, not merely an original reference or metadata claim.
  const exactCover = filters.coverStatus, exactLoan = filters.loanStatus;
  const exactUniverse=filters.universe, exactTheme=filters.theme, exactSubject=filters.subject, reviewKind=filters.reviewKind;
  delete filters.coverStatus; delete filters.loanStatus;delete filters.universe;delete filters.theme;delete filters.subject;delete filters.reviewKind;
  const readingFilter=filters.reading,rarityFilter=filters.rarity;delete filters.reading;delete filters.rarity;
  let result = filterBooks(store.activeBooks,filters);
  if(readingFilter)result=result.filter(b=>readingStatus(b,store.activeBooks)===readingFilter);
  if(rarityFilter)result=result.filter(b=>rarityFilter==='Camera Raritatum'?inRaritatum(b):RARITY_LABELS[rarityClass(b)]===rarityFilter);
  if(exactUniverse)result=result.filter(b=>norm(universe(b))===norm(exactUniverse));
  if(exactTheme)result=result.filter(b=>themes(b).some(t=>norm(t)===norm(exactTheme)));
  if(exactSubject)result=result.filter(b=>list(b.work?.subjects).some(t=>norm(t)===norm(exactSubject)));
  if(reviewKind)result=result.filter(b=>reviewReasons(b).includes(reviewKind));
  if (exactCover) result = result.filter(b=>coverStatus(b)===exactCover);
  if (exactLoan) result = result.filter(b=>loan(b)===(exactLoan==='Emprestado'));
  const s = filters.sort;
  if (s==='title-asc' || s==='title-desc') result.sort((a,b)=>(s==='title-asc'?1:-1)*title(a).localeCompare(title(b),'pt-BR',{sensitivity:'base',numeric:true}));
  else if (s==='author-asc') result.sort((a,b)=>authors(a).localeCompare(authors(b),'pt-BR',{sensitivity:'base'}));
  else if (s==='updated-desc') result.sort((a,b)=>clean(b.updatedAt||b?.workflow?.updatedAt).localeCompare(clean(a.updatedAt||a?.workflow?.updatedAt)));
  else result.sort((a,b)=>local(a).localeCompare(local(b),'pt-BR',{numeric:true,sensitivity:'base'})||clean(a?.ownership?.position).localeCompare(clean(b?.ownership?.position),'pt-BR',{numeric:true})||bookId(a).localeCompare(bookId(b),'pt-BR',{numeric:true}));
  return result;
}

function makeCard(book) {
  const node = el('button','book-card'); node.type='button'; node.dataset.id=bookId(book);
  node.setAttribute('aria-label','Abrir ficha: '+title(book));
  const cover = el('div','book-cover'), picture=coverImage(book);
  if (picture) {
    const frame=displayCover(book,picture,'Capa de '+title(book),()=>{coverError(picture);cover.replaceChildren(el('div','cover-placeholder','Capa indisponível'));});
    cover.append(frame);
  } else cover.append(el('div','cover-placeholder','Capa pendente'));
  const info=el('div','book-info');
  info.append(el('h3','book-title',title(book)));if(translatedTitle(book))info.append(el('p','book-title-translation',translatedTitle(book)));info.append(el('p','book-author',authors(book)||'Autoria a confirmar'));
  const meta=el('p','book-meta',[local(book),publisher(book),book?.edition?.year||book?.ano].filter(Boolean).join(' / '));
  info.append(meta,el('span','book-badge status-badge',loan(book)?'Emprestado':approval(book)));
  const rs=readingStatus(book,store.activeBooks),rc=rarityClass(book);
  if(rs!=='Não informado')info.append(el('span','book-badge bie-reading-badge',rs));
  if(rc!=='not-assessed')info.append(el('span','book-badge bie-rarity-badge',RARITY_LABELS[rc]));
  if(book?.media?.digitalCover?.mode==='auto'&&picture)info.append(el('span','cover-source-note','Capa automática'));
  node.append(cover,info); node.onclick=()=>openBook(bookId(book)); return node;
}
function emptyGrid(target,message) {
  if (target) target.replaceChildren(el('p','empty-message',message));
}

function updateStats() {
  const books=store.activeBooks, stats=getStats(books,store.meta);
  const values={total:stats.total,confirmed:stats.confirmed,covers:books.filter(book=>!!coverImage(book)).length,pending:books.filter(needsReview).length};
  for(const [key,value] of Object.entries(values)) {const node=$('stats-'+key);if(node)node.textContent=String(value??0);}
  if($('cover-summary'))$('cover-summary').textContent=books.length?`${books.filter(b=>!!coverImage(b)).length} digitais · ${books.filter(b=>!coverImage(b)).length} a localizar`:'';
  updateCoverReviewButton();
  if($('inventory-summary'))$('inventory-summary').textContent=books.length?`${stats.quantitySum} exemplares informados (quantidade não homologada) · ${books.filter(physicalChecked).length} fichas conferidas fisicamente · ${books.filter(researchDone).length} com pesquisa registrada · ${books.filter(loan).length} emprestados`:'';
  if($('btn-history-archive'))$('btn-history-archive').hidden=!store.meta?.historical2010?.rows?.length;
  if($('scan-summary'))$('scan-summary').textContent=books.length?`${books.filter(b=>!scanPending(b)).length} de ${books.length} fichas conferidas na digitalização · ${books.filter(scanPending).length} pendentes`:'';
  if ($('storage-status')) $('storage-status').textContent=store.storageStatus || 'Dados locais neste navegador';
  updateSyncLabel();
}



function closeRoomDetail(restoreFocus=false) {
  roomFlight?.remove();roomFlight=null;
  const previous=selectedSpine;selectedSpine=null;
  previous?.classList.remove('spine-selected');previous?.setAttribute('aria-pressed','false');
  const panel=$('room-detail');if(panel)panel.hidden=true;
  $('room-detail-content')?.replaceChildren();if($('room-detail-title'))$('room-detail-title').textContent='Livro';if($('room-detail-edit'))$('room-detail-edit').onclick=null;
  if(restoreFocus&&previous?.isConnected)previous.focus({preventScroll:true});
}
function animateRoomBook(origin, visual) {
  if(!origin||!visual||!visual.animate||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const dest=visual.getBoundingClientRect();
  if(!dest.width||!dest.height)return;
  const flight=visual.cloneNode(true);flight.classList.add('gallery-book-flight');flight.setAttribute('aria-hidden','true');
  Object.assign(flight.style,{position:'fixed',left:dest.left+'px',top:dest.top+'px',width:dest.width+'px',height:dest.height+'px',margin:'0',zIndex:'2000',pointerEvents:'none',transformOrigin:'top left'});
  document.body.append(flight);roomFlight=flight;
  visual.style.opacity='0';
  const dx=origin.left-dest.left,dy=origin.top-dest.top,sx=origin.width/dest.width,sy=origin.height/dest.height;
  const motion=flight.animate([
    {transform:`translate(${dx}px,${dy}px) scale(${sx},${sy}) perspective(700px) rotateY(-55deg)`,opacity:.8},
    {transform:`translate(${dx*.48}px,${dy*.48-14}px) scale(.72,.88) perspective(700px) rotateY(-24deg)`,opacity:1,offset:.55},
    {transform:'translate(0,0) scale(1) rotateY(0deg)',opacity:1}
  ],{duration:630,easing:'cubic-bezier(.22,.75,.22,1)',fill:'forwards'});
  const finish=()=>{flight.remove();if(roomFlight===flight)roomFlight=null;visual.style.opacity='';};
  motion.finished.then(finish,finish);
}
function roomDetail(item,button) {
  if(!authUser || syncBusy)return;
  const panel=$('room-detail'), content=$('room-detail-content');
  if(!panel||!content)return;
  const origin=button?.getBoundingClientRect();
  closeRoomDetail();selectedSpine=button;button?.classList.add('spine-selected');button?.setAttribute('aria-pressed','true');
  const b=item.book,picture=coverImage(b),label=title(b);
  $('room-detail-title').textContent=label;
  const visual=el('div','spine-detail-visual gallery-cover');
  visual.style.setProperty('--spine-tone',spineTone(item.collection||item.room));
  const fallback=()=>{const cover=el('div','gallery-illustrative-cover');cover.append(el('span','gallery-cover-author',authors(b)||'Autoria a conferir'),el('strong','',label),el('span','gallery-cover-caption','Capa não cadastrada'));return cover;};
  if(picture)visual.append(displayCover(b,picture,'Capa de '+label,()=>{coverError(picture);visual.replaceChildren(fallback());}));
  else visual.append(fallback());
  const details=el('div','spine-detail-info');
  if(translatedTitle(b)){details.append(el('p','gallery-translated-title',translatedTitle(b)));details.append(el('p','gallery-translation-note',b.work?.titleTranslationNote||'Tradução informativa do título'));}
  details.append(el('p','spine-detail-author',authors(b)||'Autoria a conferir'));
  const dl=el('dl','spine-detail-fields');
  const fields=[['Universo',universe(b)],['Coleção',collection(b)],['Volume',b.work?.volume],['Editora',publisher(b)],['Ano',b.edition?.year],['ISBN',b.edition?.isbn13||b.edition?.isbn10],['Páginas',b.edition?.pages],['CDD',b.edition?.cdd],['CDU',b.edition?.cdu],['Localização física',local(b)],['Situação',loan(b)?'Emprestado':'No acervo'],['Exemplar informado',item.quantity>1?item.copy+' de '+item.quantity:''],['Exemplares da obra',item.repeat?String(item.repeat.offset+item.copy)+' de '+item.repeat.total+' (informados; '+item.repeat.records+' ficha(s))':''],['Conciliação',b.ownership?.duplicateStatus],['Ficha',bookId(b)]];
  for(const [key,value] of fields)if(clean(value)){dl.append(el('dt','',key),el('dd','',value));}
  details.append(dl);
  if(b.work?.synopsis)details.append(el('p','spine-detail-synopsis',b.work.synopsis));
  content.replaceChildren(visual,details);
  $('room-detail-edit').onclick=()=>{closeRoomDetail();openBook(bookId(b));};
  panel.hidden=false;panel.scrollTop=0;
  animateRoomBook(origin,visual);
}
function roomSlot(item) {
  const isBook=item.type==='book', b=item.book;
  const slot=el(isBook?'button':'article','arcane-spine '+(isBook?'arcane-book':'arcane-gap'));
  const label=isBook?title(b):item.label;
  const shape=isBook?spineShape(b):{height:.86,width:.72};
  slot.style.setProperty('--spine-height',shape.height);
  slot.style.setProperty('--spine-width',shape.width);
  slot.style.setProperty('--spine-px',(item.displayWidth??(isBook?spineWidth(b).px:27))+'px');
  slot.style.setProperty('--spine-tone',spineTone(item.collection||item.room));
  slot.title=isBook?[label,translatedTitle(b),authors(b),b.edition?.pages?b.edition.pages+' páginas':'',spineWidth(b).basis,item.repeat?'Exemplar '+(item.repeat.offset+item.copy)+' de '+item.repeat.total+' da obra':item.quantity>1?'Exemplar '+item.copy+' de '+item.quantity:'',duplicatesPending(b)?'Possível duplicidade a conferir':'',loan(b)?'Emprestado':''].filter(Boolean).join(' · '):[label,item.status,item.note].filter(Boolean).join(' — ');
  if(isBook){
    slot.type='button';slot.dataset.id=bookId(b);slot.setAttribute('aria-label','Inspecionar '+slot.title);slot.setAttribute('aria-pressed','false');
    if(item.repeat){slot.classList.add('arcane-repeat');slot.dataset.repeatKey=item.repeat.key;if(roomRepeatKey===item.repeat.key)slot.classList.add('repeat-located');}
    if(duplicatesPending(b))slot.classList.add('arcane-repeat-pending');
    if(loan(b)){slot.classList.add('arcane-loan');slot.append(el('span','spine-loan-mark',''));}
    if(inRaritatum(b))slot.classList.add('bie-rare-spine');
    slot.onclick=()=>roomDetail(item,slot);
  }else{slot.setAttribute('aria-label',(item.optional?'Sugestão opcional: ':'Lacuna a confirmar: ')+label);if(item.source){const source=el('span','spine-gap-source');addLink(source,'Fonte',item.source);slot.append(source);}}
  slot.append(el('span','spine-ornament',''),el('span','spine-title',isBook?(translatedTitle(b)||label):label),el('span','spine-volume',isBook?(item.repeat?(item.repeat.offset+item.copy)+'/'+item.repeat.total:item.volume!==null?'Vol. '+item.volume:item.quantity>1?'#'+item.copy:''): '+'));
  return slot;
}
function renderRoom(data) {
  const scene=$('room-scene'),select=$('room-collection');if(!scene||!select)return;
  const savedScroll=scene.scrollLeft;closeRoomDetail();
  const gapControl=$('room-gaps'),optionalControl=$('room-optional');
  const gaps=!!gapControl?.checked,optionalAllowed=gaps&&data.length===store.activeBooks.length&&store.activeBooks.length>0;
  if(optionalControl)optionalControl.disabled=!optionalAllowed;
  const rarityRoom=$('filter-rarity')?.value==='Camera Raritatum';
  const rarityButton=$('btn-raritatum');if(rarityButton){rarityButton.setAttribute('aria-pressed',String(rarityRoom));rarityButton.textContent=rarityRoom?'Voltar à biblioteca':'Camera Raritatum';}
  const gapRows=[...(Array.isArray(store.meta?.collectionGaps?.gaps)?store.meta.collectionGaps.gaps:[]),...(Array.isArray(store.meta?.bieCollectionGaps)?store.meta.bieCollectionGaps:[])];
  const rooms=buildLibraryRoom(data,store.activeBooks,gapRows,'curated',gaps&&!rarityRoom,optionalAllowed&&optionalControl.checked&&!rarityRoom);
  const hall=planUniverseGallery(rooms),elements=[],repeatIndex=indexGalleryRepeats(store.activeBooks);
  const repeatSelect=$('room-repeats');if(repeatSelect){repeatSelect.replaceChildren(new Option(repeatIndex.groups.length?'Localizar obra repetida ('+repeatIndex.groups.length+')':'Nenhuma obra repetida registrada',''));for(const g of repeatIndex.groups)repeatSelect.add(new Option([g.title,g.author,g.total+' exemplares'].filter(Boolean).join(' · '),g.key));repeatSelect.disabled=!repeatIndex.groups.length;if(repeatIndex.groups.some(g=>g.key===roomRepeatKey))repeatSelect.value=roomRepeatKey;else roomRepeatKey='';}
  select.replaceChildren();select.add(new Option('Todo o salão',''));
  let bankIndex=0;
  function cabinet(c,destination,optionsGroup,wingName,optional=false){
    const section=el('section','gallery-cabinet'), number=++bankIndex;
    section.id='arcane-cabinet-'+number;
    const identity=galleryCabinetIdentity(c,wingName);
    const label=optional?'Expansões opcionais':galleryCabinetTitle(c,wingName);
    const fullLabel=[label,'Estante '+String(number).padStart(2,'0'),identity.authors.join(' · '),identity.collections.join(' · ')].filter(Boolean).join(' — ');
    section.setAttribute('aria-label',fullLabel);
    for(const [i,name] of identity.authors.entries()){
      const opt=new Option(name===label?name:name+' · '+label,section.id+':author:'+i);opt.dataset.cabinet=section.id;optionsGroup.append(opt);
    }
    for(const [i,name] of (c.universes||[]).entries()){const opt=new Option('Universo: '+name,section.id+':universe:'+i);opt.dataset.cabinet=section.id;optionsGroup.append(opt);}
    for(const [i,name] of identity.collections.entries()){
      const opt=new Option('Coleção: '+name,section.id+':collection:'+i);opt.dataset.cabinet=section.id;optionsGroup.append(opt);
    }
    const header=el('header','gallery-cabinet-header'),heading=el('h2','',label);
    heading.title=fullLabel;header.append(heading);
    header.append(el('p','gallery-cabinet-count',optional?c.gaps+' sugestões opcionais':c.books+' exemplares'+(c.gaps?' · '+c.gaps+' lacunas':'')));
    section.append(header);
    const bays=el('div','gallery-bays');
    for(const rows of c.bays){
      const bay=el('div','gallery-bay');
      for(let rowIndex=0;rowIndex<hall.levels;rowIndex++){
        const part=rows[rowIndex]||[],row=el('div','arcane-row gallery-row');
        const plaque=galleryRowLabel(part);if(plaque.label){const heading=el('span','gallery-row-plaque',plaque.label);heading.title=plaque.full;heading.setAttribute('aria-label',plaque.full);row.append(heading);}
        let previous='',segment;
        for(const item of part){
          const key=gallerySegmentKey(item);
          if(key!==previous||!segment){
            segment=el('div','arcane-segment gallery-segment');
            segment.append(el('div','arcane-segment-books'));row.append(segment);previous=key;
          }
          const repeat=item.type==='book'?repeatIndex.byId.get(bookId(item.book)):null;
          segment.lastElementChild.append(roomSlot(repeat?{...item,repeat}:item));
        }
        bay.append(row);
      }
      bays.append(bay);
    }
    section.append(bays);destination.append(section);
  }
  function wingSection(name,tone,cabinets,optional=false){
    const wing=el('section','gallery-wing');wing.style.setProperty('--wing-tone',tone);
    const heading=el('header','gallery-wing-header');
    heading.append(el('h2','',name),el('p','',optional?'Fora do acervo':cabinets.reduce((n,c)=>n+c.books,0)+' exemplares'));
    const destination=el('div','gallery-wing-cabinets');
    const optionsGroup=el('optgroup');optionsGroup.label=name;select.append(optionsGroup);
    for(const c of cabinets)cabinet(c,destination,optionsGroup,name,optional);
    wing.append(heading,destination);elements.push(wing);
  }
  for(const wing of hall.wings)wingSection(wing.name,wing.tone,wing.cabinets);
  if(hall.optionalCabinets.length)wingSection('Expansões opcionais','#68574a',hall.optionalCabinets,true);
  if(!elements.length)emptyGrid(scene,'Importe fichas ou ajuste os filtros para entrar no salão.');
  else scene.replaceChildren(...elements);
  scene.scrollLeft=savedScroll;
  select.disabled=!elements.length;
  if([...select.options].some(o=>o.value===roomName))select.value=roomName;else roomName='';
  $('room-summary').textContent=rarityRoom&&!hall.total?'Camera Raritatum — nenhuma edição rara homologada.':hall.total?(rarityRoom?'Camera Raritatum · ':'')+hall.total+' exemplares · '+hall.wings.length+' alas · '+hall.cabinets.length+' estantes · deslize para explorar':'Nenhuma ficha encontrada';
  scene.dataset.perspective=String(roomPerspective);
  if($('room-perspective')){$('room-perspective').setAttribute('aria-pressed',String(roomPerspective));$('room-perspective').textContent=roomPerspective?'Modo 3D':'Vista frontal';}
  $('room-note').textContent='Placas resumidas por universo nas estantes e por autor e coleção em cada fileira. Os nomes completos aparecem ao passar o mouse. Lombadas com numeração 1/2, 2/2 etc. representam exemplares informados da mesma obra, não necessariamente da mesma edição.';
}

function render() {
  if(!authUser)return;
  if(activeView!=='room'&&!$('room-detail')?.hidden)closeRoomDetail();
  if(activeView!=='bie'&&bieWorkspace){bieWorkspace.dispose();bieWorkspace=null;}
  const data=filtered(), total=store.activeBooks.length, trash=store.trashedBooks;
  const count=$('visible-count');if(count)count.textContent=String(activeView==='trash'?trash.length:activeView==='pending'?data.filter(needsReview).length:data.length);
  if($('trash-count'))$('trash-count').textContent=String(trash.length);
  if($('catalog-toolbar'))$('catalog-toolbar').hidden=['trash','bie'].includes(activeView);
  const subject=$('filter-subject')?.value||'',chip=$('active-subject');if(chip){chip.hidden=!subject||activeView==='trash';$('active-subject-label').textContent=subject;}
  const empty=$('empty-state'); if(empty)empty.hidden=total!==0;
  const grid=$('books-grid'); if(grid)grid.hidden=total===0;
  for(const view of ['catalog','shelves','pending','room','trash','bie']) {
    const page=$('view-'+view);if(page)page.hidden=activeView!==view;
  }
  for(const button of document.querySelectorAll('[data-view]')) {
    const on=button.dataset.view===activeView;
    button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;button.classList.toggle('is-active',on);button.classList.toggle('active',on);
  }
  if(activeView==='catalog') {
    if(grid) {
      if(data.length)grid.replaceChildren(...data.map(makeCard));
      else if(total)emptyGrid(grid,'Nenhuma ficha corresponde aos filtros.');
      else grid.replaceChildren();
    }
  } else if(activeView==='shelves') {
    const shelving=$('shelves-grid'); if(shelving) {
      const byLocal=new Map();for(const b of data){const key=local(b);if(!byLocal.has(key))byLocal.set(key,[]);byLocal.get(key).push(b);}
      const sets=[...byLocal.entries()].sort(([a],[b])=>a.localeCompare(b,'pt-BR',{numeric:true}));
      if(!sets.length)emptyGrid(shelving,'Importe fichas ou ajuste os filtros para visualizar a estante.');
      else shelving.replaceChildren(...sets.map(([name,books])=>{
        const section=el('section','shelf-section');
        const heading=el('h2','shelf-title',name==='EX'||name==='AD'?name+' — localização a conferir':name==='C01'?'C01 — Cabeceira':name);
        const row=el('div','book-grid shelf-books');row.replaceChildren(...books.map(makeCard));
        section.append(heading,el('p','shelf-count',books.length+' fichas'),row);return section;
      }));
    }
  } else if(activeView==='room') {
    renderRoom(data);
  } else if(activeView==='bie') {
    renderBieWorkspace();
  } else if(activeView==='trash') {
    renderTrash(trash);
  } else if(activeView==='pending') {
    const pending=$('pending-grid');if(pending){
      const needs=data.filter(needsReview);
      if(needs.length)pending.replaceChildren(...needs.map(b=>{
        const card=makeCard(b);const reasons=reviewReasons(b);
        card.append(el('span','pending-reasons',reasons.join(' / ')));return card;
      }));else emptyGrid(pending,total?'Nenhuma pendência neste filtro.':'Importe o catálogo para iniciar a revisão.');
      renderReviewQueues();
      renderCollectionGaps(pending);
    }
  }
  // Optional supplemental collection view, if exposed by the current frontend.
  const collections=$('collections-grid');if(collections&&activeView==='shelves'){
    const rows=getCollections(data)||[];collections.replaceChildren(...rows.map(c=>{
      const row=el('article','collection-card');row.append(el('h3','',c.name),el('p','',`${c.total??c.books?.length??0} fichas`));
      if(c.volumes?.length)row.append(el('p','',`Volumes registrados: ${c.volumes.join(', ')}`));return row;
    }));
  }
  updateStats();
}

function renderReviewQueues(){
  const node=$('review-queues');if(!node)return;
  const books=store.activeBooks, select=$('filter-review-kind');
  const counts=new Map(REVIEW_KINDS.map(kind=>[kind,0]));
  for(const book of books)for(const kind of reviewReasons(book))counts.set(kind,(counts.get(kind)||0)+1);
  node.replaceChildren(...REVIEW_KINDS.map(kind=>{
    const button=el('button','button button-outline review-chip',kind+' · '+counts.get(kind));button.type='button';
    button.title='Total no acervo: '+counts.get(kind);button.setAttribute('aria-pressed',String(select?.value===kind));button.onclick=()=>{if(select)select.value=select.value===kind?'':kind;render();};
    return button;
  }));
}

function renderTrash(books) {
  const target=$('trash-list');if(!target)return;
  if(!books.length){emptyGrid(target,'A lixeira está vazia.');return;}
  target.replaceChildren(...books.slice().sort((a,b)=>clean(b.workflow.trashedAt).localeCompare(clean(a.workflow.trashedAt))).map(book=>{
    const row=el('article','trash-row'), details=el('div','trash-details');
    const removed=new Date(book.workflow.trashedAt);
    const removedLabel=Number.isNaN(removed.getTime())?'Na lixeira':'Excluído em '+removed.toLocaleString('pt-BR');
    details.append(el('h3','book-title',title(book)),el('p','book-author',authors(book)||'Autoria a confirmar'),el('p','book-meta',removedLabel));
    const restore=el('button','button button-outline','Restaurar');restore.type='button';restore.disabled=syncBusy;
    restore.setAttribute('aria-label','Restaurar '+title(book));restore.onclick=()=>changeTrash(bookId(book),false);
    row.append(details,restore);return row;
  }));
}
async function changeTrash(id, trashed) {
  if(!authUser||syncBusy)return;
  const localStore=store, book=localStore.get(id);
  if(!book)return;
  if(trashed && !confirm('Mover "'+title(book)+'" para a lixeira?'+(dirty?' Alterações não salvas na ficha serão descartadas.':'')+' Você poderá restaurá-lo depois.'))return;
  const epoch=authEpoch, uid=authUser.uid;
  setSyncBusy(true);
  try {
    const changed=await localStore.setTrashed(id,trashed);if(!sessionStill(epoch,uid)||!changed)return;lastLocalChange=Date.now();
    if(trashed)closeEditor(true);
    toast(trashed?'Exemplar movido para a lixeira.':'Exemplar restaurado.');
  }catch(error){
    if(sessionStill(epoch,uid)){if(trashed)closeEditor(true);toast('Não foi possível salvar a alteração no navegador: '+error.message,'error');}
  }finally{
    if(sessionStill(epoch,uid)){setSyncBusy(false);refreshFilters();render();}
  }
}

function renderCollectionGaps(target) {
  let section=$('collection-gap-list');
  const gaps=store.meta?.collectionGaps?.gaps;
  const rows=Array.isArray(gaps)?gaps.filter(g=>Array.isArray(g.not_recorded_in_inventory)&&g.not_recorded_in_inventory.length):[];
  if(!rows.length){section?.remove();return;}
  if(!section){section=el('section','editor-section collection-gap-list');section.id='collection-gap-list';target.before(section);}
  const details=el('details','collection-gap-details');details.append(el('summary','',`Mapa de coleções · ${rows.length} recortes`));
  details.append(el('p','field-help','Volumes não registrados no inventário preliminar, edições a conferir e sugestões opcionais. A ausência física não foi confirmada.'));
  for(const [heading, items] of [
    ['Coleções iniciadas',rows.filter(r=>!r.scope||r.scope==='existingCollection')],
    ['Edições a conciliar (não criar lacunas definitivas)',rows.filter(r=>r.scope==='editionPending')],
    ['Expansões e complementos opcionais',rows.filter(r=>['universeExpansion','complementary'].includes(r.scope))],
  ]){
    if(!items.length)continue;details.append(el('h3','gap-scope-heading',heading));
    for(const item of items){
      const optional=['universeExpansion','complementary'].includes(item.scope),conditional=item.scope==='editionPending';
      const row=el('article','collection-gap-item');row.append(el('h4','',item.collection||'Coleção'),
        el('p','','Registrados: '+(list(item.recorded_volumes).join(', ')||'nenhum no recorte')),
        el('p','',`${optional?'Sugestões opcionais':conditional?'Possibilidades condicionais':'Não registrados'}: `+list(item.not_recorded_in_inventory).join(', ')),
        el('p','field-help',item.status||'Lacuna possível, a confirmar'));
      if(item.note)row.append(el('p','field-help',item.note));if(item.evidence)row.append(el('p','field-help',item.evidence));
      if(conditional&&Array.isArray(item.edition_alternatives)&&item.edition_alternatives.length){
        const alternatives=el('ul','edition-alternatives');for(const alternative of item.edition_alternatives){
          if(!alternative)continue;alternatives.append(el('li','',`${alternative.edition||'Edição'}: ${alternative.total?`${alternative.total} volumes; `:''}possíveis lacunas ${list(alternative.missing).join(', ')||'a verificar'}${alternative.condition?` · ${alternative.condition}`:''}`));
        }row.append(alternatives);
      }
      addLink(row,'Bibliografia de referência',item.source);details.append(row);
    }
  }
  section.replaceChildren(details);
}

const groups = [
  ['Obra e autoria',[
    ['work.title','Título','text',true],['work.subtitle','Subtítulo'],['work.originalTitle','Título original'],['work.titleTranslation','Título traduzido (informativo)'],['work.titleTranslationNote','Nota da tradução do título'],['work.originalYear','Ano original'],
    ['work.authors','Autor(es) / créditos','list'],['work.language','Idioma'],['work.translator','Tradutor(es) / outros créditos','list'],
    ['work.subjects','Assuntos / ficha catalográfica','list'],['work.subsubjects','Subassuntos','list'],['work.genres','Categorias / gêneros','list'],['work.group','Grupo do acervo'],
    ['work.universe','Universo / saga'],['work.collection','Coleção / série'],['work.collectionRole','Papel na coleção'],['work.volume','Volume / número'],['work.synopsis','Sinopse','textarea'],
  ]],
  ['Edição do exemplar (dados confirmados)',[
    ['edition.publisher','Editora'],['edition.imprint','Selo'],['edition.city','Cidade'],['edition.country','País'],
    ['edition.edition','Edição'],['edition.printing','Impressão / reimpressão'],['edition.year','Ano'],
    ['edition.isbnReference','ISBN de referência (inclusive anotação original)'],['edition.isbn10','ISBN-10'],['edition.isbn13','ISBN-13'],['edition.issn','ISSN'],['edition.pages','Páginas'],
    ['edition.binding','Encadernação'],['edition.dimensions.heightCm','Altura (cm)','number'],['edition.dimensions.widthCm','Largura (cm)','number'],
    ['edition.dimensions.thicknessCm','Espessura (cm)','number'],['edition.cdd','CDD'],['edition.cdu','CDU'],['edition.cddStatus','CDD (situação)','select',['Não conferido','Impresso na edição','Não consta na edição']],['edition.cduStatus','CDU (situação)','select',['Não conferido','Impresso na edição','Não consta na edição']],['edition.otherClassification','Outra classificação'],
  ]],
  ['Exemplar, localização e empréstimo',[
    ['ownership.local','Prateleira / localização'],['ownership.position','Posição'],['ownership.quantity','Quantidade','integer'],
    ['ownership.condition','Conservação'],['ownership.status','Situação de posse','select',['No acervo','Emprestado','Sem localização confirmada','A conciliar','Ausente','Outro']],
    ['ownership.loan.borrower','Emprestado a'],['ownership.loan.loanDate','Data de empréstimo','date'],['ownership.loan.dueDate','Previsão de devolução','date'],
    ['ownership.loan.notes','Observações do empréstimo','textarea'],['ownership.loan.returnedDate','Última devolução registrada','date'],['workflow.notes','Observações da ficha','textarea'],
    ['workflow.editionStatus','Situação da edição'],['workflow.approval','Aprovação da ficha','select',['Pendente','Aprovado','Revisar','Rejeitado']],
  ]],
  ['Inventário físico e pesquisa',[
    ['ownership.inventoryStatus','Conferência física','select',['Local registrado; conferir fisicamente','Localização física pendente','Conferido fisicamente','Emprestado; presença física não conferida','Ausente; revisar']],
    ['ownership.duplicateGroup','Grupo de possíveis duplicidades'],
    ['ownership.duplicateStatus','Conciliação de duplicidade','select',['Revisar cópias físicas','Exemplares distintos confirmados','Duplicidade confirmada; revisar fichas','Conciliação concluída','Sem duplicidade confirmada']],
    ['ownership.inventoryEvidence','Evidência / observações do inventário','textarea'],
    ['workflow.researchStatus','Estado da pesquisa','select',['Pesquisa complementar pendente','Pesquisa complementar registrada','Pesquisa concluída']],
  ]],
  ['Digitalização e proveniência',[['workflow.catalogScanStatus','Conferência da ficha catalográfica','select',['Pendente','Conferido no exemplar','Sem ficha catalográfica']],['workflow.catalogScanNotes','Observações da digitalização','textarea']]],
  ['Memórias do exemplar',[['ownership.memoryFrom','De quem recebi'],['ownership.memoryOccasion','Data / ocasião'],['ownership.memoryNotes','Lembranças pessoais','textarea']]],
  ['Curadoria de capa',[
    ['media.coverType','Origem / tipo'],['media.coverSource','Fonte da capa'],['media.coverReview','Observação da capa','textarea'],
    ['media.coverStatus','Situação da capa','select',['Pendente','Foto frontal original','Foto do exemplar','Edição exata confirmada','Capa localizada automaticamente','Capa digital selecionada','Recriação provisória','Recriação aprovada','Candidata a conferir','Rever capa']],
    ['workflow.coverApproval','Homologação da capa','select',['Pendente','Aprovado','Revisar','Rejeitado']],
  ]],
];

function makeField(book, field) {
  const [path,label,kind='text',options] = field;
  const wrapper=el('label','editor-field');wrapper.append(el('span','field-label',label));
  const value=pathGet(book,path);let input;
  if(kind==='textarea'||kind==='list') {
    input=el('textarea');input.rows=kind==='list'?2:3;input.value=kind==='list'?list(value).join('; '):clean(value);
    if(kind==='list')input.placeholder='Separe os itens por ponto e vírgula';
  } else if(kind==='select') {
    input=el('select');input.add(new Option('Selecionar…',''));
    for(const option of unique([...options,clean(value)]))input.add(new Option(option,option));input.value=clean(value);
  } else {
    input=el('input');input.type=kind==='integer'?'number':kind;input.value=clean(value);
    if(kind==='number'||kind==='integer'){input.min=kind==='integer'?'1':'0';input.step=kind==='integer'?'1':'any';}
  }
  input.name=path; input.dataset.kind=kind; if(options===true)input.required=true;
  wrapper.append(input);return wrapper;
}

function setDraftField(path,value){
  if(!currentBook)return;
  pathSet(currentBook,path,value);dirty=true;
  const input=[...$('book-editor').querySelectorAll('[name]')].find(input=>input.name===path);
  if(input){const text=input.dataset.kind==='list'?list(value).join('; '):clean(value);if(input.tagName==='SELECT'&&![...input.options].some(o=>o.value===text))input.add(new Option(text,text));input.value=text;}
}
function editorCoverFrame(book,src,label){
  const frame=displayCover(book,src,label,()=>{coverError(src);frame.parentElement?.querySelector('.cover-crop-tools')?.remove();frame.replaceWith(el('div','cover-placeholder editor-cover','Capa indisponível'));});
  frame.classList.add('editor-cover');return frame;
}
function cropTools(book,src,frame){
  const box=el('details','cover-crop-tools');box.append(el('summary','','Ajustar enquadramento da capa'));
  const status=el('p','field-help','Analisando as margens da imagem…');
  const hint=el('p','field-help','Remova somente margens que não pertencem à arte. O ajuste é reversível; a fonte original permanece intacta.');
  const controls=el('div','crop-controls'),buttons=el('div','cover-finder-actions'),sliders={};
  const fieldNames={left:'Esquerda',right:'Direita',top:'Superior',bottom:'Inferior'};
  for(const [key,name] of Object.entries(fieldNames)){
    const label=el('label','editor-field'),caption=el('span','field-label',name),input=el('input'),amount=el('output');
    input.type='range';input.min='0';input.max='40';input.step='.5';input.value='0';input.disabled=true;
    input.setAttribute('aria-label','Cortar margem '+name.toLowerCase());label.append(caption,input,amount);controls.append(label);sliders[key]={input,amount};
  }
  const button=(label)=>{const b=el('button','button button-outline',label);b.type='button';return b;};
  const automatic=button('Automático'),center=button('Remover laterais'),original=button('Imagem original');
  buttons.append(automatic,center,original);box.append(status,hint,controls,buttons);
  const active=()=>currentBook===book&&!syncBusy&&coverImage(book)===src;
  function update(){
    const info=frame.coverFrame.getInfo(),crop=frame.coverFrame.getCrop(),ready=!!info.width;
    for(const [k,{input,amount}]of Object.entries(sliders)){input.disabled=!ready;input.value=String(Math.round(crop[k]*200)/2);amount.textContent=(crop[k]*100).toFixed(1).replace('.0','')+'%';}
    for(const b of [automatic,center,original])b.disabled=!ready;
    center.disabled=!ready||info.width/info.height<=Math.min(.82,bookShape(book).ratio);
    status.textContent=info.manual?'Enquadramento personalizado. Salve a ficha para conservar.':info.approximate?'Enquadramento estimado pelo formato do livro. Confira e, se necessário, ajuste as margens.':info.automatic?'Margens uniformes removidas automaticamente.':info.available===false?'Esta fonte não permite analisar os pixels. Ajuste as margens aqui, se necessário.':info.available===true?'Nenhuma margem inequívoca detectada.':'Analisando as margens da imagem…';
  }
  function apply(crop,mode='manual'){
    if(!active())return;
    const c=normalizedCrop(crop);if(!c)return;
    setDraftField('media.coverCrop',{source:cropSource(src),mode,...c});frame.coverFrame.setCrop(c);update();
  }
  for(const [key,{input}]of Object.entries(sliders))input.addEventListener('input',()=>{
    const crop=frame.coverFrame.getCrop();crop[key]=Number(input.value)/100;
    if(!normalizedCrop(crop)){update();return;}apply(crop);
  });
  automatic.onclick=()=>{if(active()){setDraftField('media.coverCrop',null);frame.coverFrame.setCrop(null);update();}};
  center.onclick=()=>{const info=frame.coverFrame.getInfo(),shape=bookShape(book);apply(portraitCrop(info.width,info.height,shape.ratio));};
  original.onclick=()=>apply({left:0,right:0,top:0,bottom:0},'original');
  frame.addEventListener('coverframechange',update);update();
  return box;
}
function renderDraftCover(value,label){
  const old=$('book-editor')?.querySelector('.editor-cover');
  if(!old||!(isLocalImage(value)||coverURL(value)))return;
  const summary=old.parentElement;summary?.querySelector('.cover-crop-tools')?.remove();
  const frame=editorCoverFrame(currentBook,value,label);old.replaceWith(frame);
  summary?.append(cropTools(currentBook,value,frame));
}
function originalRefs(book) {
  const refs=unique([...list(book?.media?.photoRefs||book?.referencias_fotograficas),clean(pick(book?.media?.frontPhotoRef,book?.foto_frontal)),clean(book?.media?.backPhotoRef),clean(book?.media?.spinePhotoRef)]);
  const section=el('details','editor-section reference-photos');section.append(el('summary','','Fotografias originais (referências privadas)'));
  const gallery=el('div','photo-gallery');let n=0;
  for(const ref of refs){if(ref==='900')continue;const src=getPhoto(ref);if(!src)continue;
    const button=el('button','photo-thumb');button.type='button';button.title='Ampliar referência '+ref;
    const image=el('img');image.src=src;image.alt='Referência '+ref;image.loading='lazy';button.append(image,el('small','',`Foto ${ref}`));
    button.onclick=()=>showImage(src,'Foto de referência '+ref);
    const tile=el('div','photo-tile'),use=el('button','button button-outline','Marcar referência frontal');use.type='button';
    use.onclick=()=>{if(currentBook!==book||syncBusy||!confirm('Confirma que esta é a foto FRONTAL deste exemplar físico? Não use foto de outra edição.'))return;
      setDraftField('media.frontPhotoRef',ref);toast('Referência frontal selecionada para comparação. Ela não será exibida como capa. Salve a ficha.');};
    tile.append(button,use);gallery.append(tile);n++;
  }
  if(!n)section.append(el('p','field-help',refs.length?'As referências estão cadastradas, mas as fotos não estão neste arquivo. Importe também o Book-Lab.html original.':'Nenhuma fotografia vinculada.'));
  else section.append(gallery);
  if(refs.length)section.append(el('p','field-help','Referências: '+refs.join(', ')));
  return section;
}

function showImage(src, text) {
  if(!isLocalImage(src))return;
  const viewer=el('dialog','photo-dialog');
  const close=el('button','button button-outline','Fechar');close.type='button';close.onclick=()=>viewer.close();
  const image=el('img');image.src=src;image.alt=text;image.style.maxWidth='88vw';image.style.maxHeight='78vh';image.style.objectFit='contain';
  viewer.append(close,el('p','',text),image); document.body.append(viewer);
  viewer.addEventListener('close',()=>viewer.remove(),{once:true});
  if(typeof viewer.showModal==='function')viewer.showModal();else viewer.setAttribute('open','');
}

function originalFront(book){
  const ref=clean(book?.media?.frontPhotoRef);
  return ref&&ref!=='900'?getPhoto(ref):'';
}
function coverRecords(book,rows){
  const previous=book?.media?.coverSearch;
  return rankCovers(book,[priorCover(book),...(previous?.key===lookupKey(book)&&Array.isArray(previous.candidates)?previous.candidates:[]),...rows].filter(Boolean)).filter(c=>!list(book.media?.rejectedCoverUrls).includes(c.url));
}
function saveCoverSearch(book,ranked,single=false,flags={}){
  const key=lookupKey(book),old=book.media?.coverSearch,previous=old?.key===key&&old.engine===COVER_ENGINE?old:{};
  return {key,engine:COVER_ENGINE,searchedAt:new Date().toISOString(),single:!!(single||previous.single),deepDone:!!(flags.deepDone||previous.deepDone),deepAttempted:!!(flags.deepAttempted||previous.deepAttempted||single),sourceErrors:unique(flags.errors||previous.sourceErrors||[]).slice(0,8),candidates:ranked.slice(0,16).map(({sameArtworkAsTop,...candidate})=>candidate)};
}
function adoptCover(book,candidate,mode){
  book.media={...book.media,digitalCover:{...selectedCover(candidate,mode),lookupKey:lookupKey(book)},coverStatus:mode==='auto'?'Capa localizada automaticamente':'Capa digital selecionada',coverType:'Capa digital',coverSource:candidate.source||'Fonte informada'};
  book.workflow={...book.workflow,coverApproval:mode==='manual'?'Aprovado':'Pendente'};
}
async function smartCovers(){
  if(!authUser||syncBusy||coverScan)return;
  const books=store.activeBooks.filter(b=>!coverImage(b)&&b?.media?.digitalCover?.mode!=='manual');
  if(!books.length){toast('Não há capas automáticas pendentes; abra uma ficha para trocar sua capa.');return;}
  if(!confirm('Buscar capas digitais para '+books.length+' fichas? Os catálogos recebem somente dados bibliográficos — nunca as fotografias. A pesquisa pode levar vários minutos e pode ser pausada.'))return;
  const epoch=authEpoch,uid=authUser.uid,localStore=store,controller=new AbortController();
  coverScan=controller;setSyncBusy(true,'Buscando capas…');$('btn-cover-stop').hidden=false;
  const progress=$('cover-progress');let done=0,found=0,options=0,without=0,changed=false,interrupted=0,providerErrors=new Set();
  const active=()=>!controller.signal.aborted&&sessionStill(epoch,uid);
  const status=(phase)=>{if(progress)progress.textContent=phase+' · '+done+' / '+books.length+' · '+found+' capas localizadas · '+options+' com alternativas · '+without+' sem resultado'+(providerErrors.size?' · algumas fontes indisponíveis':'');};
  const save=async()=>{if(changed&&sessionStill(epoch,uid)){markCloudDirty();await localStore.save();changed=false;}};
  const register=(book,ranked,chosen,flags={})=>{
    book.media={...book.media,coverSearch:saveCoverSearch(book,ranked,false,flags)};changed=true;
    if(chosen){adoptCover(book,chosen,'auto');found++;}else if(ranked.length)options++;else without++;
    if(flags.errors?.length)interrupted++;done++;status('Pesquisa');
  };
  try{
    status('Consultando ISBNs em catálogos independentes');
    // Exact-key batch returns an individual result per ISBN, without work-level
    // search ranking dropping titles from the query. The old v0.5 "done" flags
    // are intentionally ignored.
    const exact=await exactBatchLookup(books,{signal:controller.signal,onProgress:(n,total)=>status('ISBNs · '+n+' / '+total)});for(const error of exact.errors)providerErrors.add(error);
    if(!sessionStill(epoch,uid))return;
    const oldSearch=b=>b.media?.coverSearch?.engine===COVER_ENGINE&&b.media.coverSearch.key===lookupKey(b)?b.media.coverSearch:{};
    const pending=books.filter(b=>!oldSearch(b).deepDone).sort((a,b)=>Number(!!oldSearch(a).deepAttempted)-Number(!!oldSearch(b).deepAttempted));
    const previouslyDone=books.filter(b=>!pending.includes(b));
    for(const book of previouslyDone){if(!active())break;const previous=coverRecords(book,[]);const result=await resolveAutomatic(book,previous,originalFront(book),4);if(!active())break;register(book,result.ranked,result.selected,{deepDone:true});}
    for(let i=0;i<pending.length;i+=5){
      if(!active())break;
      const batch=pending.slice(i,i+5);let rows=[],batchErrors=[];
      status('Localizando títulos e edições');
      try{rows=await batchLookup(batch,{signal:controller.signal});}catch(e){if(active()){batchErrors=[e.message];providerErrors.add(e.message);}}
      for(const book of batch){
        if(!active())break;
        const combined=coverRecords(book,[...exact.rows,...rows]).filter(c=>!brokenCoverUrls.has(c.url));
        let result=await resolveAutomatic(book,combined,originalFront(book),4);
        if(!active())break;
        let errors=[...batchErrors];
        if(!result.selected){
          status('Pesquisa complementar individual');
          const deep=await singleLookup(book,{signal:controller.signal,bulk:true,skipDirect:false});
          if(!active())break;
          errors.push(...deep.errors);for(const error of deep.errors)providerErrors.add(error);
          result=await resolveAutomatic(book,coverRecords(book,[...combined,...deep.rows]).filter(c=>!brokenCoverUrls.has(c.url)),originalFront(book),5);
        }
        if(!active())break;
        register(book,result.ranked,result.selected,{deepDone:!errors.length&&!exact.errors.length,deepAttempted:true,errors:[...errors,...exact.errors]});
      }
      await save();
    }
    await save();
    if(sessionStill(epoch,uid)){
      const remaining=books.filter(b=>!coverImage(b)).length,paused=controller.signal.aborted||done<books.length,partial=providerErrors.size>0;
      const tail=paused?'Busca pausada.':partial?'Busca executada com fontes indisponíveis.':'Busca concluída.';
      if(progress)progress.textContent=tail+' '+found+' capas localizadas automaticamente; '+remaining+' pendentes; '+options+' com alternativas para conferir.'+(partial?' Uma ou mais fontes limitaram o acesso. Repita depois para continuar.':'')+(paused?' Clique em buscar para retomar.':'')+' As alterações serão sincronizadas automaticamente.';
      toast(tail+' '+found+' capas localizadas.');
    }
  }catch(error){if(sessionStill(epoch,uid)){await save().catch(()=>{});toast('Busca interrompida: '+error.message,'error');}}
  finally{if(sessionStill(epoch,uid)){coverScan=null;$('btn-cover-stop').hidden=true;setSyncBusy(false);refreshFilters();render();}}
}
function updateCoverReviewButton(){
  const button=$('btn-cover-review'),recovery=$('btn-cover-recovery');if(recovery)recovery.disabled=syncBusy||!authUser||!recentCoverSelections(store.activeBooks).length;if(!button)return;
  if(!authUser){button.textContent='Revisar capas sugeridas';button.disabled=true;return;}
  const count=reviewQueue(store.activeBooks,coverImage).length;
  button.textContent='Revisar capas sugeridas ('+count+')';button.disabled=syncBusy||!count;
}
function openCoverReview(){
  if(!authUser||syncBusy||currentBook||coverReviewSession)return;
  const dialog=$('cover-review-dialog');if(!dialog)return;
  coverReviewSession={mode:'suggestions',epoch:authEpoch,uid:authUser.uid,skipped:new Set(),currentId:null,approved:0,rejected:0,working:false};
  $('cover-review-query').value='';$('cover-review-confidence').value='';$('cover-review-isbn').checked=false;
  $('cover-review-feedback').textContent='';clearAutoTimer();updateSyncLabel();
  drawCoverReview();dialog.showModal();
}
function reviewButton(label,kind='outline'){
  const b=el('button','button button-'+kind,label);b.type='button';return b;
}
function drawCoverReview(){
  const s=coverReviewSession,body=$('cover-review-content');if(!s||!body||!sessionStill(s.epoch,s.uid))return;
  const all=reviewQueue(store.activeBooks,coverImage);
  const queue=reviewQueue(store.activeBooks,coverImage,{query:$('cover-review-query').value,confidence:$('cover-review-confidence').value,isbnOnly:$('cover-review-isbn').checked,skipped:s.skipped});
  const entry=queue.find(e=>e.id===s.currentId)||queue[0];s.currentId=entry?.id||null;
  $('cover-review-count').textContent=all.length+' fichas com sugestões · '+queue.length+' nesta fila · '+s.approved+' aprovadas · '+s.rejected+' imagens rejeitadas';
  $('cover-review-skip').disabled=!entry||s.working;$('cover-review-restart').hidden=!s.skipped.size;
  body.replaceChildren();$('cover-review-target').replaceChildren();$('cover-review-target').hidden=!entry;
  if(!entry){body.append(el('p','empty-message',all.length?'Nenhuma outra ficha nestes filtros. Altere os filtros ou reveja os livros pulados.':'Não há mais fichas com alternativas disponíveis.'));return;}
  const book=entry.book,meta=el('section','cover-review-book');
  const target=$('cover-review-target');target.append(el('span','','LIVRO DO SEU ACERVO'),el('strong','',title(book)),el('small','',[authors(book),book.work?.volume?'Vol. '+book.work.volume:'',bookId(book)].filter(Boolean).join(' · ')));
  const reference=originalFront(book);
  if(reference){const box=el('div','cover-review-reference');const img=el('img');img.src=reference;img.alt='Fotografia frontal de referência do exemplar';box.append(img,el('span','field-help','Foto privada de referência'));meta.append(box);}
  const info=el('div','cover-review-book-info');
  info.append(el('h3','',title(book)),el('p','',authors(book)||'Autoria a confirmar'));
  for(const [label,value] of [['ISBN',knownISBN(book)||'A confirmar'],['Editora',publisher(book)||'A confirmar'],['Ano',book.edition?.year],['Volume',book.work?.volume],['Coleção / universo',[collection(book),universe(book)].filter(Boolean).join(' · ')],['Localização / ficha',[local(book),bookId(book)].join(' · ')]])if(clean(value))info.append(el('p','field-help',label+': '+value));
  meta.append(info);body.append(meta);
  const grid=el('div','cover-choice-grid cover-review-grid');
  const labels={strong:'Correspondência forte',isbn:'ISBN compatível — conferir edição',suggestion:'Sugestão — edição a conferir',divergent:'Dados divergentes'};
  for(const row of entry.rows){
    const card=el('article','cover-choice'),media=el('div','cover-choice-media'),info=el('div','cover-choice-info');
    const mismatch=reviewMismatch(book,row);
    const approve=reviewButton(mismatch?'Aprovação bloqueada':'Aprovar para este livro','primary'),reject=reviewButton('Rejeitar imagem','quiet');approve.disabled=true;
    if(mismatch)card.classList.add('cover-mismatch');
    const img=el('img');img.alt='Capa sugerida: '+(row.title||title(book));img.referrerPolicy='no-referrer';img.loading='lazy';
    img.onload=()=>{const ratio=img.naturalWidth/img.naturalHeight;approve.disabled=!!mismatch||!(img.naturalWidth>=40&&img.naturalHeight>=55&&ratio>=.32&&ratio<=1.12)||s.working;};
    img.onerror=()=>{media.textContent='Imagem indisponível';approve.disabled=true;};img.src=row.url;media.append(img);
    info.append(el('span','cover-review-candidate-label','TÍTULO DA SUGESTÃO'),el('strong','',row.title||'Não identificado'),el('p','field-help',row.source||'Fonte não informada'));
    if(mismatch)info.append(el('p','cover-match-warning',mismatch+' — não pode ser aprovada nesta fila.'));
    const details=[...list(row.isbns),...list(row.publishers),...list(row.years),...list(row.languages)].filter(Boolean).join(' · ');if(details)info.append(el('p','field-help',details));
    const level=reviewConfidence(row);info.append(el('p',level==='strong'||level==='isbn'?'cover-match-good':'cover-match-warning',labels[level]));
    for(const evidence of list(row.evidence))info.append(el('p','field-help',evidence));
    if(coverURL(row.page))addLink(info,'Fonte',row.page);
    approve.onclick=()=>{if(approve.disabled||s.working||mismatch)return;
      if(!confirm('LIVRO DO ACERVO: '+title(book)+'\nSUGESTÃO: '+(row.title||'Não identificado')+'\n'+(row.blocking?'ATENÇÃO: há divergências bibliográficas.\n':'')+'Você conferiu que a IMAGEM corresponde ao livro e à edição que possui?'))return;
      void saveCoverReview(s,entry.id,row,'approve');};
    reject.onclick=()=>{if(!s.working)void saveCoverReview(s,entry.id,row,'reject');};
    card.append(media,info,approve,reject);grid.append(card);
  }
  body.append(grid);
}
async function saveCoverReview(s,id,row,action){
  if(coverReviewSession!==s||s.working||syncBusy||!sessionStill(s.epoch,s.uid))return;
  const localStore=store,book=localStore.activeBooks.find(b=>bookId(b)===id);if(!book)return;
  const feedback=$('cover-review-feedback'),priorBooks=localStore.books.slice(),priorMeta=localStore.meta;
  let saved=false;
  try{
    const edited=reviewCoverEdit(book,row,action,coverImage);
    s.working=true;for(const button of $('cover-review-dialog').querySelectorAll('button,input,select'))button.disabled=true;
    feedback.textContent='Salvando…';setSyncBusy(true,'Salvando revisão de capa…');
    markCloudDirty();await localStore.upsert(edited);saved=true;
  }catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;if(sessionStill(s.epoch,s.uid))feedback.textContent='Não foi possível salvar: '+error.message;}
  finally{
    if(sessionStill(s.epoch,s.uid)&&coverReviewSession===s){
      s.working=false;setSyncBusy(false);
      for(const id of ['cover-review-close','cover-review-query','cover-review-confidence','cover-review-isbn','cover-review-restart'])$(id).disabled=false;
      if(saved){if(action==='approve'){s.approved++;s.currentId=null;}else{s.rejected++;}
        feedback.textContent=action==='approve'?'Capa aprovada e salva.':'Imagem rejeitada e salva.';refreshFilters();render();}
      drawCoverReview();
    }
  }
}
function openCoverRecovery(){
  if(!authUser||syncBusy||currentBook||coverReviewSession)return;
  const dialog=$('cover-recovery-dialog');if(!dialog)return;
  coverReviewSession={mode:'recent',epoch:authEpoch,uid:authUser.uid,rows:recentCoverSelections(store.activeBooks,19),kept:new Set(),undone:new Set(),selected:new Set(),working:false};
  $('cover-recovery-feedback').textContent='';clearAutoTimer();updateSyncLabel();
  drawCoverRecovery();dialog.showModal();
}
function remainingRecovery(s){return s.rows.filter(r=>!s.kept.has(r.id)&&!s.undone.has(r.id));}
function recoverySelectionNow(s){
  $('cover-recovery-undo').disabled=s.working||!s.selected.size;
  $('cover-recovery-undo').textContent='Desfazer selecionadas ('+s.selected.size+')';
}
function drawCoverRecovery(){
  const s=coverReviewSession,body=$('cover-recovery-content');if(s?.mode!=='recent'||!body||!sessionStill(s.epoch,s.uid))return;
  const rows=remainingRecovery(s);
  $('cover-recovery-count').textContent=s.rows.length+' seleções recentes · '+rows.length+' a conferir · '+s.kept.size+' mantidas · '+s.undone.size+' desfeitas';
  $('cover-recovery-all').disabled=s.working||!rows.length;recoverySelectionNow(s);body.replaceChildren();
  if(!rows.length){body.append(el('p','empty-message','Conferência concluída. Feche a janela para sincronizar as alterações.'));return;}
  for(const row of rows){
    const book=row.book,card=el('article','cover-recovery-card'+(row.mismatch?' cover-mismatch':''));
    const picture=el('div','cover-recovery-picture'),img=el('img');img.alt='Capa aprovada para '+title(book);img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>{picture.textContent='Imagem indisponível';};img.src=row.url;picture.append(img);
    const info=el('div','cover-recovery-info');info.append(el('span','cover-review-candidate-label','LIVRO DO ACERVO'),el('h3','',title(book)),el('p','field-help',[authors(book),book.work?.volume?'Vol. '+book.work.volume:'',bookId(book)].filter(Boolean).join(' · ')));
    info.append(el('span','cover-review-candidate-label','TÍTULO DA IMAGEM APROVADA'),el('strong','',row.candidateTitle||'Não identificado'),el('p','field-help','Selecionada em '+new Date(row.selectedAt).toLocaleString('pt-BR')));
    if(row.mismatch)info.append(el('p','cover-match-warning',row.mismatch+' — confira a imagem.'));
    else info.append(el('p','field-help','Título compatível — confirme visualmente a edição.'));
    if(row.reviewOrigin!=='sequential')info.append(el('p','field-help','Origem da seleção não registrada nesta versão antiga.'));
    const actions=el('div','cover-recovery-actions'),keep=reviewButton('Manter capa','outline'),undo=reviewButton('Desfazer capa','danger'),check=el('input');check.type='checkbox';check.checked=s.selected.has(row.id);check.setAttribute('aria-label','Selecionar '+title(book)+' para desfazer');
    const label=el('label','cover-recovery-check');label.append(check,document.createTextNode(' Selecionar'));
    check.onchange=()=>{if(check.checked)s.selected.add(row.id);else s.selected.delete(row.id);recoverySelectionNow(s);};
    keep.onclick=()=>{if(s.working)return;s.kept.add(row.id);s.selected.delete(row.id);drawCoverRecovery();};
    undo.onclick=()=>{if(!s.working&&confirm('Desfazer somente a capa de '+title(book)+'?'))void saveCoverRecovery(s,[row]);};
    actions.append(keep,undo,label);card.append(picture,info,actions);body.append(card);
  }
}
async function saveCoverRecovery(s,rows){
  if(coverReviewSession!==s||s.working||syncBusy||!sessionStill(s.epoch,s.uid)||!rows.length)return;
  const localStore=store,priorBooks=localStore.books,priorMeta=localStore.meta,feedback=$('cover-recovery-feedback');let saved=false;
  try{
    const next=planCoverUndos(priorBooks,rows);
    s.working=true;for(const control of $('cover-recovery-dialog').querySelectorAll('button,input'))control.disabled=true;
    feedback.textContent='Salvando…';setSyncBusy(true,'Desfazendo seleção de capa…');
    localStore.books=next;markCloudDirty();await localStore.save();saved=true;
  }catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;if(sessionStill(s.epoch,s.uid))feedback.textContent='Nenhuma alteração aplicada: '+error.message;}
  finally{if(sessionStill(s.epoch,s.uid)&&coverReviewSession===s){s.working=false;setSyncBusy(false);$('cover-recovery-close').disabled=false;
    if(saved){for(const r of rows){s.undone.add(r.id);s.selected.delete(r.id);}feedback.textContent=rows.length+' capa(s) desfeita(s). Sugestões e fichas preservadas.';refreshFilters();render();}
    drawCoverRecovery();
  }}
}
function draftAdopt(book,candidate,mode){
  if(currentBook!==book)return;
  if(!clean(book?.work?.title)&&clean(candidate.title)){setDraftField('work.title',candidate.title);book.titulo=candidate.title;}
  if(!list(book?.work?.authors).length&&list(candidate.authors).length&&creating){setDraftField('work.authors',list(candidate.authors));book.autor_ou_credito=list(candidate.authors).join('; ');}
  setDraftField('media.digitalCover',{...selectedCover(candidate,mode),lookupKey:lookupKey(book)});setDraftField('media.rejectedCoverUrls',list(book.media?.rejectedCoverUrls).filter(url=>url!==candidate.url));
  setDraftField('media.coverStatus',mode==='auto'?'Capa localizada automaticamente':'Capa digital selecionada');
  setDraftField('media.coverType','Capa digital');setDraftField('media.coverSource',candidate.source||'Fonte informada');
  setDraftField('workflow.coverApproval',mode==='manual'?'Aprovado':'Pendente');
  renderDraftCover(candidate.url,'Capa digital '+title(book));
}
function disableCredentialAutofill(input){
  input.autocomplete='off';input.autocapitalize='off';input.spellcheck=false;
  input.setAttribute('autocorrect','off');input.setAttribute('data-lpignore','true');
  input.setAttribute('data-1p-ignore','true');input.setAttribute('data-bwignore','true');
  input.setAttribute('aria-autocomplete','none');
}
function coverSearchPanel(book,autoStart){
  const section=el('section','editor-section cover-finder');section.append(el('h3','','Capas digitais'));
  const status=el('p','field-help'),actions=el('div','cover-finder-actions'),results=el('div','cover-options');
  const queryInput=el('input');queryInput.type='search';queryInput.placeholder='Título, autor ou ISBN do livro';queryInput.setAttribute('aria-label','Título, autor ou ISBN para pesquisar capa');
  disableCredentialAutofill(queryInput);queryInput.value='';queryInput.defaultValue='';queryInput.readOnly=true;
  const removeEmail=()=>{if(!containsEmail(queryInput.value))return false;queryInput.value='';status.textContent='Preenchimento de e-mail ignorado. Informe o título, autor ou ISBN.';return true;};
  queryInput.addEventListener('focus',()=>{queryInput.readOnly=false;removeEmail();});
  for(const event of ['input','change','blur','animationstart'])queryInput.addEventListener(event,removeEmail);
  // Several password managers fill after the dialog opens without firing input.
  for(const delay of [0,160,500,1200])setTimeout(()=>{if(currentBook===book)removeEmail();},delay);
  const queryLabel=el('label','editor-field','Pesquisar capa por título ou ISBN');queryLabel.append(queryInput);
  const fileInput=el('input');fileInput.type='file';fileInput.accept='image/jpeg,image/png,image/webp,image/avif,image/gif';fileInput.setAttribute('aria-label','Fotografia da capa ou código de barras');
  const photoLabel=el('label','editor-field','Pesquisar pela fotografia da capa ou código de barras');photoLabel.append(fileInput);
  const privacy=el('p','field-help','A foto é analisada neste navegador e nunca vira a capa exibida. Só os termos bibliográficos são enviados aos catálogos.');
  const search=el('button','button button-outline','Buscar alternativas');search.type='button';
  const remove=el('button','button button-quiet','Retirar capa digital');remove.type='button';
  const external=el('a','button button-quiet','Pesquisar na internet ↗');
  external.href='https://www.google.com/search?tbm=isch&q='+encodeURIComponent([title(book),authors(book),knownISBN(book),book?.edition?.publisher,book?.edition?.year,'capa livro'].map(bibliographicText).filter(Boolean).join(' '));external.target='_blank';external.rel='noopener noreferrer';
  actions.append(search,remove,external);section.append(queryLabel,photoLabel,privacy,status,actions,results);
  let working=false,alternativesOpen=!coverImage(book),currentRanked=coverRecords(book,[]);
  const draw=()=>{
    const digital=book.media?.digitalCover,src=coverImage(book);remove.hidden=!digital?.url;
    status.textContent=working?'Consultando catálogos e comparando a referência frontal quando disponível…':src?digital?.mode==='auto'?'Correspondência automática. Confira apenas se notar diferença de edição.':'Capa digital selecionada.':currentRanked.length?'Nenhuma correspondência automática inequívoca. Compare as opções com seu exemplar.':'Nenhuma capa digital localizada. Busque alternativas.';
    search.disabled=working;fileInput.disabled=working;queryInput.disabled=working;results.replaceChildren();
    if(src&&coverURL(digital?.page)){const source=el('a','external-link','Fonte da capa ↗');source.href=coverURL(digital.page);source.target='_blank';source.rel='noopener noreferrer';results.append(source);}
    if(!alternativesOpen&&src)return;
    const grid=el('div','cover-choice-grid');
    for(const candidate of currentRanked.slice(0,16)){
      const card=el('article','cover-choice'),media=el('div','cover-choice-media');
      const use=el('button','button button-outline','Selecionar capa');use.type='button';use.disabled=true;
      const shape=bookShape(book);const frame=createCoverFrame(candidate.url,'Capa candidata de '+(candidate.title||title(book)),{
        expectedRatio:shape.ratio,estimated:shape.estimated,onLoad:image=>{if(image.naturalWidth>=40&&image.naturalHeight>=50)use.disabled=false;else media.textContent='Imagem sem capa disponível';},
        onError:()=>{media.textContent='Imagem indisponível';use.disabled=true;}
      });media.append(frame);
      const info=el('div','cover-choice-info');info.append(el('strong','',candidate.title||title(book)),el('p','field-help',candidate.source),el('p','field-help',[...list(candidate.isbns),...list(candidate.publishers),...list(candidate.years)].filter(Boolean).join(' · ')));
      if(candidate.blocking)info.append(el('p','cover-match-warning','Atenção: dados da edição divergem'));
      else if(candidate.exactISBN)info.append(el('p','cover-match-good','ISBN compatível com o exemplar'));
      else if(candidate.researchISBN)info.append(el('p','cover-match-warning','ISBN candidato da pesquisa — edição a confirmar'));
      if(candidate.visualSimilarity>=.9)info.append(el('p','cover-match-good','Semelhança visual local'));
      if(candidate.page)addLink(info,'Fonte',candidate.page);
      use.onclick=()=>{if(currentBook!==book||syncBusy||!confirm('Confirma que esta imagem corresponde à capa da edição que você possui?'))return;
        draftAdopt(book,candidate,'manual');alternativesOpen=false;draw();toast('Capa selecionada. Salve a ficha.');};
      card.append(media,info,use);grid.append(card);
    }results.append(grid);
  };
  const run=async(file=null)=>{
    if(working||currentBook!==book||syncBusy||!authUser)return;
    removeEmail();editorCoverSearch?.abort();const controller=new AbortController();editorCoverSearch=controller;
    const epoch=authEpoch,uid=authUser.uid;working=true;alternativesOpen=true;draw();
    let temporaryPhoto='';
    try{
      // Read the live form; the user need not save a new book before searching.
      for(const field of $('book-editor').querySelectorAll('[name]')){
        const path=field.name;if(!['work.title','work.authors','work.language','work.volume','edition.publisher','edition.year','edition.isbnReference','edition.isbn10','edition.isbn13'].includes(path))continue;
        const val=field.dataset.kind==='list'?unique(field.value.split(/[;\n]+/).map(x=>x.trim()).filter(Boolean)):field.value.trim();pathSet(book,path,val);
      }
      book.titulo=book.work?.title||'';book.autor_ou_credito=list(book.work?.authors).join('; ');book.isbn_referencia=book.edition?.isbnReference||'';
      let term=bibliographicText(queryInput.value),detected=null,photoError='',searchBook=clone(book);
      if(file){
        if(file.size>12*1024*1024||!/^image\/(?:jpeg|png|webp|avif|gif)$/i.test(file.type)){working=false;draw();status.textContent='Escolha uma imagem JPEG, PNG ou WebP de até 12 MB.';return;}
        temporaryPhoto=URL.createObjectURL(file);
        try{detected=await recognizeCover(file,{signal:controller.signal,onProgress:message=>{if(currentBook===book)status.textContent=message;}});}
        catch(e){photoError=e.message;}
        if(controller.signal.aborted||currentBook!==book||!sessionStill(epoch,uid))return;
        if(bibliographicText(detected?.isbn||detected?.title)){term=bibliographicText(detected.isbn||detected.title);queryInput.value=term;status.textContent='Reconhecido por '+detected.method+': '+term+' · consultando catálogos…';}
        else if(photoError)status.textContent=photoError+' Tentando pelos dados disponíveis…';
      }
      const queriedISBN=recognizedISBN(term);
      if(queriedISBN){
        if(!knownISBN(book)){
          const normalized=normalizeISBN(queriedISBN);
          setDraftField('edition.isbnReference',queriedISBN);setDraftField('edition.isbn13',normalized.isbn13);setDraftField('edition.isbn10',normalized.isbn10);
          book.isbn_referencia=queriedISBN;
        }
        searchBook=clone(book);searchBook.edition={...searchBook.edition,isbnReference:queriedISBN,isbn13:queriedISBN,isbn10:normalizeISBN(queriedISBN).isbn10};searchBook.isbn_referencia=queriedISBN;
      }else if(term){
        searchBook.work={...searchBook.work,title:term};searchBook.titulo=term;
        if(knownISBN(book)&&clean(book.work?.title)!==term){searchBook.edition={...searchBook.edition,isbnReference:'',isbn13:'',isbn10:''};searchBook.isbn_referencia='';}
      }
      if(!bibliographicText(searchBook.work?.title)&&!knownISBN(searchBook)){working=false;draw();status.textContent=photoError||'Não consegui ler o título ou ISBN. Informe o nome da obra e tente novamente.';return;}
      let rows=[],errors=[];
      try{const exact=await exactBatchLookup([searchBook],{signal:controller.signal});rows.push(...exact.rows);errors.push(...exact.errors);const response=await singleLookup(searchBook,{signal:controller.signal});rows.push(...response.rows);errors.push(...response.errors);}catch(error){errors.push(error.message);}
      if(controller.signal.aborted||currentBook!==book||!sessionStill(epoch,uid))return;
      const matchBook=clean(book.work?.title)||knownISBN(book)?book:searchBook;
      const candidates=rankCovers(matchBook,[...coverRecords(book,[]),...rows]).filter(c=>!list(book.media?.rejectedCoverUrls).includes(c.url)&&!brokenCoverUrls.has(c.url));
      const photo=temporaryPhoto||originalFront(book);
      const result=await resolveAutomatic(matchBook,candidates,photo,6);
      if(controller.signal.aborted||currentBook!==book||!sessionStill(epoch,uid))return;
      currentRanked=result.ranked;
      // If the user searched a different edition, its options remain explicit
      // candidates; only the actual draft's evidence can trigger auto-adoption.
      const automatic=!coverImage(book)&&(!knownISBN(book)||!queriedISBN||knownISBN(book)===queriedISBN)?result.selected:null;
      book.media={...book.media,coverSearch:saveCoverSearch(book,currentRanked,true,{deepDone:!errors.length,errors})};dirty=true;
      if(automatic){draftAdopt(book,automatic,'auto');alternativesOpen=false;toast('Capa localizada automaticamente. Confira os dados e salve a ficha.');}
      working=false;draw();
      if(!automatic&&photoError)status.textContent=photoError+' '+(currentRanked.length?'Confira as opções localizadas.':'Informe o título ou ISBN e tente novamente.');
      else if(errors.length)status.textContent+=(currentRanked.length?' Algumas fontes não responderam.':' Fontes indisponíveis: '+errors[0]+'. Tente novamente.');
      else if(detected?.isbn)status.textContent+=' ISBN reconhecido: '+detected.isbn+'. Confira antes de salvar.';
    }catch(error){if(currentBook===book&&!controller.signal.aborted){working=false;draw();status.textContent='Busca interrompida: '+error.message;}}finally{if(temporaryPhoto)URL.revokeObjectURL(temporaryPhoto);working=false;if(editorCoverSearch===controller)editorCoverSearch=null;}
  };
  search.onclick=()=>{alternativesOpen=true;draw();void run();};
  fileInput.onchange=()=>{const file=fileInput.files?.[0];fileInput.value='';if(file){alternativesOpen=true;draw();void run(file);}};
  queryInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!working)void run();}};
  remove.onclick=()=>{if(currentBook!==book||!confirm('Retirar a imagem digital e voltar à curadoria?'))return;setDraftField('media.rejectedCoverUrls',unique([...list(book.media?.rejectedCoverUrls),book.media?.digitalCover?.url]));setDraftField('media.digitalCover',null);setDraftField('media.cleanCoverData',false);setDraftField('workflow.coverApproval','Pendente');setDraftField('media.coverStatus','Pendente');const old=$('book-editor')?.querySelector('.editor-cover');old?.parentElement?.querySelector('.cover-crop-tools')?.remove();old?.replaceWith(el('div','cover-placeholder editor-cover','Capa pendente'));alternativesOpen=true;draw();};
  const more=el('details','candidate-extra');more.append(el('summary','','Informar uma imagem encontrada em outra fonte'));
  const url=el('input');url.type='text';url.inputMode='url';disableCredentialAutofill(url);url.placeholder='URL HTTPS da capa limpa';const submit=el('button','button button-outline','Conferir imagem');submit.type='button';
  submit.onclick=()=>{const cleanURL=containsEmail(url.value)?'':coverURL(url.value);if(!cleanURL){toast('Informe um endereço HTTPS válido de imagem.','error');return;}currentRanked=rankCovers(book,[{url:cleanURL,title:title(book),authors:list(book?.work?.authors),source:'Fonte informada por você',page:'',editionSpecific:false,isbns:[]},...currentRanked]);alternativesOpen=true;draw();};
  more.append(url,submit);section.append(more);
  const api=el('details','candidate-extra');api.append(el('summary','','Configuração opcional do Google Books'),el('p','field-help','A busca funciona sem configuração nas outras fontes. Caso o Google limite consultas por título, informe uma chave de navegador restrita à Books API e ao domínio do Book Lab. A chave fica somente nesta sessão; não é enviada ao Firebase.'));
  const key=el('input');key.type='text';disableCredentialAutofill(key);key.style.webkitTextSecurity='disc';key.placeholder='Chave Google Books (opcional)';const saveKey=el('button','button button-outline','Aplicar chave à sessão');saveKey.type='button';
  saveKey.onclick=()=>{try{if(containsEmail(key.value)){key.value='';throw new Error('Informe apenas a chave da API, não o e-mail.');}setGoogleBooksKey(key.value);key.value='';toast('Configuração de busca atualizada nesta sessão.');}catch(e){toast(e.message,'error');}};api.append(key,saveKey);section.append(api);draw();
  if(autoStart&&!creating&&!coverImage(book)&&(book.media?.coverSearch?.engine!==COVER_ENGINE||!book.media?.coverSearch?.single&&!book.media?.coverSearch?.deepDone))queueMicrotask(()=>{if(currentBook===book)void run();});
  return section;
}

function candidateAction(book,path,value){
  const field=groups.flatMap(([,fields])=>fields).find(([key])=>key===path);
  if(!field||value==null||typeof value==='object'&&!Array.isArray(value)||!clean(value))return null;
  if(Array.isArray(value)&&value.some(x=>typeof x==='object'))return null;
  const button=el('button','button button-outline candidate-action','Preencher campo');button.type='button';
  button.onclick=()=>{if(book!==currentBook||syncBusy||!confirm('Você conferiu que este valor corresponde ao exemplar físico? Ele substituirá o campo '+field[1]+' nesta ficha, sem aprovar a edição automaticamente.'))return;setDraftField(path,value);if(isApproved(book))setDraftField('workflow.approval','Revisar');toast('Campo preenchido. Confira e salve a ficha.');};
  return button;
}
function candidates(book) {
  const container=el('section','editor-section candidate-section');container.append(el('h3','','Pesquisa bibliográfica e capa candidata'));
  container.append(el('p','field-help','Dados de outras edições são referências para pesquisa. Não são dados confirmados do exemplar. Links externos só são acessados mediante clique.'));
  const entries=[['ISBN candidato',pick(book?.candidate?.isbn,book?.isbn_candidato)],['Editora candidata',pick(book?.candidate?.publisher,book?.editora_candidato)],
    ['Ano candidato',pick(book?.candidate?.year,book?.ano_candidato)],['Páginas candidatas',pick(book?.candidate?.pages,book?.paginas_candidato)]];
  const candidateISBN=normalizeISBN(entries[0][1]);const candidatePaths=[candidateISBN.valid?(candidateISBN.isbn13?'edition.isbn13':'edition.isbn10'):null,'edition.publisher','edition.year','edition.pages'];
  const dl=el('dl','candidate-data');for(const [idx,[key,value]]of entries.entries()){if(!clean(value))continue;const dd=el('dd','',value),path=candidatePaths[idx],button=path?candidateAction(book,path,idx===0?candidateISBN.isbn13||candidateISBN.isbn10:value):null;if(button)dd.append(' ',button);dl.append(el('dt','',key),dd);}
  if(dl.childElementCount)container.append(dl);else container.append(el('p','field-help','Sem dados candidatos registrados.'));
  const links=el('div','source-links');
  addLink(links,'Fonte bibliográfica',pick(book?.fonte_para_conferencia,book?.raw?.fonte_para_conferencia));
  addLink(links,'Segunda fonte',pick(book?.outra_fonte,book?.raw?.outra_fonte));
  addLink(links,'Origem da capa candidata',pick(book?.media?.candidatePage,book?.pagina_imagem_candidata));
  addLink(links,'Visualizar capa candidata',pick(book?.media?.candidateImage,book?.imagem_candidata));
  for(const source of book?.provenance?.sources||[]){if(typeof source==='string')addLink(links,'Fonte registrada',source);else addLink(links,source.label||source.title||'Fonte registrada',source.url||source.href);}
  container.append(links);
  const candidateData=book?.candidate;
  if(candidateData && typeof candidateData==='object') {
    const extra=Object.entries(candidateData).filter(([key,val])=>!['isbn','publisher','year','pages'].includes(key)&&typeof val!=='object'&&clean(val));
    if(extra.length){const more=el('details','candidate-extra');more.append(el('summary','','Demais dados candidatos'));for(const [key,val]of extra)more.append(el('p','',`${key}: ${val}`));container.append(more);}
  }
  const candidateFields=Array.isArray(book?.candidate?.fields)?book.candidate.fields:[];
  if(candidateFields.length){const details=el('details','candidate-extra');details.append(el('summary','',`Outros campos candidatos (${candidateFields.length})`));
    for(const item of candidateFields){const row=auditEntry(item.field,item),button=candidateAction(book,item.field,item.value);if(button)row.append(button);details.append(row);}container.append(details);
  }
  const conflicts=Array.isArray(book?.provenance?.conflicts)?book.provenance.conflicts:[];
  if(conflicts.length){const details=el('details','candidate-extra');details.open=true;details.append(el('summary','',`Divergências a conferir (${conflicts.length})`));
    for(const item of conflicts){const block=el('div','audit-entry');block.append(el('h4','',fieldLabel(item.field)),el('p','field-help',item.note||'Fontes divergentes; confirmar no exemplar.'));
      if(item.original!==undefined)block.append(el('p','','Original: '+displayValue(item.original)));
      if(item.newValue!==undefined)block.append(el('p','','Pesquisa: '+displayValue(item.newValue)));
      for(const option of item.options||[]){const row=el('p','','Opção: '+displayValue(option.value)+' ');addLink(row,'Fonte',option.sourceUrl);const apply=candidateAction(book,item.field,option.value);if(apply)row.append(' ',apply);block.append(row);}
      addLink(block,'Fonte da divergência',item.sourceUrl);
      const key=conflictKey(item),action=el('button','button button-outline candidate-action');action.type='button';
      const update=()=>{const resolved=list(book.workflow?.resolvedConflictKeys).includes(key);action.textContent=resolved?'Reabrir divergência':'Marcar como conferida';action.setAttribute('aria-pressed',String(resolved));};
      update();action.onclick=()=>{if(currentBook!==book||syncBusy)return;const keys=list(book.workflow?.resolvedConflictKeys),resolved=keys.includes(key);
        if(!resolved&&!confirm('Confirma que conferiu esta divergência no exemplar? Ajuste os campos necessários antes de salvar. As fontes e observações serão preservadas.'))return;
        setDraftField('workflow.resolvedConflictKeys',resolved?keys.filter(k=>k!==key):[...keys,key]);update();};
      block.append(action);details.append(block);
    }container.append(details);
  }
  const evidence=Object.entries(book?.provenance?.fields||{});
  if(evidence.length){const details=el('details','candidate-extra');details.append(el('summary','',`Proveniência dos campos (${evidence.length})`));
    for(const [field,raw] of evidence){for(const entry of Array.isArray(raw)?raw:[raw])details.append(auditEntry(field,entry));}container.append(details);
  }
  const org=book?.provenance?.organization,visual=book?.provenance?.visual,inventory=book?.ownership;
  if(org||visual||inventory?.inventoryStatus){const details=el('details','candidate-extra');details.append(el('summary','','Organização, curadoria e inventário'));
    for(const [label,data] of [['Classificação',org],['Curadoria visual',visual]])if(data){const block=el('div','audit-entry');block.append(el('h4','',label));for(const value of [data.state,data.evidence,data.methods,data.note].filter(Boolean))block.append(el('p','field-help',displayValue(value)));addLink(block,'Fonte',data.source||data.otherSource);details.append(block);}
    for(const [label,value] of [['Situação de inventário',inventory?.inventoryStatus],['Conciliação',inventory?.duplicateStatus],['Papel na coleção',book?.work?.collectionRole],['Observação',inventory?.inventoryEvidence]])if(value)details.append(el('p','',`${label}: ${displayValue(value)}`));
    if(book?.media?.needsConditionalRecreation)details.append(el('p','field-help','Recriação condicional: somente após localizar ou confirmar referência fiel da edição.'));
    container.append(details);
  }
  return container;
}

function fieldLabel(name) {return groups.flatMap(([,fields])=>fields).find(([path])=>path===name)?.[1] || clean(name)||'Campo';}
function displayValue(value) {if(Array.isArray(value))return value.map(displayValue).join('; ');if(value&&typeof value==='object')return Object.entries(value).map(([k,v])=>k+': '+displayValue(v)).join('; ');return clean(value);}
function auditEntry(field, item={}) {
  const row=el('div','audit-entry');row.append(el('h4','',fieldLabel(field)),el('p','',displayValue(item.value)));
  if(item.state)row.append(el('span','status-badge',item.state));if(item.evidence)row.append(el('p','field-help',displayValue(item.evidence)));
  addLink(row,'Fonte',item.sourceUrl||item.url);return row;
}

function newRecord() {
  const id='BL-'+(globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2)).slice(0,13);
  return {id,codigo:id,work:{title:'',authors:[],subjects:[],genres:[],group:''},edition:{dimensions:{}},ownership:{quantity:1,status:'No acervo',loan:{}},media:{photoRefs:[],coverStatus:'Pendente'},workflow:{approval:'Pendente',editionStatus:'Edição a conferir'},candidate:{},provenance:{sources:[],fields:{}},raw:{}};
}

function openBook(id=null,scan=false) {
  if(!authUser||syncBusy)return;
  const original=id?store.activeBooks.find(b=>bookId(b)===id):newRecord();if(!original)return;
  editorBiePanel?.cancel();editorBiePanel=null;capturePanel?.cancel();capturePanel=null;currentBook=clone(original);creating=!id;dirty=false;
  if($('btn-save-next'))$('btn-save-next').hidden=!scan;
  if($('btn-delete-book'))$('btn-delete-book').hidden=creating;
  const dialog=$('book-dialog'),editor=$('book-editor'); if(!dialog||!editor)return;
  const heading=$('dialog-title')||$('book-dialog-title');if(heading)heading.textContent=creating?'Nova ficha':title(currentBook)+(translatedTitle(currentBook)?' — '+translatedTitle(currentBook):'');
  if($('editor-feedback')){$('editor-feedback').hidden=true;$('editor-feedback').textContent='';}
  editor.replaceChildren();
  const summary=el('div','editor-summary'); summary.append(el('p','field-help',creating?'Identificador será preservado ao salvar.':`${bookId(currentBook)} / ${state(currentBook)} / ${approval(currentBook)}`));
  const src=coverImage(currentBook);
  if(src){const frame=editorCoverFrame(currentBook,src,'Capa digital de '+title(currentBook));summary.append(frame,cropTools(currentBook,src,frame));}
  else summary.append(el('div','cover-placeholder editor-cover','Capa pendente'));
  const provisionalPhoto=getPhoto(currentBook?.media?.provisionalPhotoRef);
  const attached=isLocalImage(currentBook?.media?.coverData)?currentBook.media.coverData:'';
  if(provisionalPhoto || (attached && attached!==src)){
    const preview=el('button','button button-secondary','Ver imagem provisória ou pendente');preview.type='button';preview.onclick=()=>showImage(attached||provisionalPhoto,'Imagem provisória / não confirmada como capa do exemplar');summary.append(preview);
  }
  editor.append(summary,coverSearchPanel(currentBook,!scan));
  if(!creating&&!scan){const action=el('button','button button-outline','Leitura e revisão BIE');action.type='button';action.onclick=()=>{const id=bookId(currentBook);closeEditor();if(currentBook)return;bieInitialId=id;activeView='bie';render();};editor.append(action,el('p','field-help','Leitura: '+readingStatus(currentBook,store.activeBooks)+' · Raridade: '+RARITY_LABELS[rarityClass(currentBook)]));}
  const draft=currentBook,epoch=authEpoch,uid=authUser.uid;
  capturePanel=buildCapturePanel(draft,{active:()=>currentBook===draft&&sessionStill(epoch,uid)&&!syncBusy,changed:setDirty,setDraft:setDraftField,readField:path=>readDraftField(path),labelFor:fieldLabel,showImage,canAttach:length=>snapshotEstimate(draft,length)<92*1024*1024});
  editor.append(capturePanel.element);
  if(!scan){
    editorBiePanel=buildBiePanel({
      active:()=>currentBook===draft&&sessionStill(epoch,uid)&&!syncBusy,
      readRecord:()=>({
        title:bibliographicText(readDraftField('work.title')),
        author:list(readDraftField('work.authors')).map(bibliographicText).filter(Boolean).join('; '),
        isbn:knownISBN({edition:{
          isbn13:readDraftField('edition.isbn13'),
          isbn10:readDraftField('edition.isbn10'),
          isbnReference:readDraftField('edition.isbnReference')
        }})
      })
    });
    editor.append(editorBiePanel.element);
  }

  for(const [label,fields]of groups){const section=el('section','editor-section');section.append(el('h3','',label));const fieldsGrid=el('div','editor-fields');for(const field of fields)fieldsGrid.append(makeField(currentBook,field));section.append(fieldsGrid);
    if(label==='Obra e autoria'){
      const tags=el('div','subject-chips');for(const subject of list(currentBook.work?.subjects)){
        const chip=el('button','subject-chip',subject);chip.type='button';chip.onclick=()=>{if(syncBusy)return;closeEditor();if(currentBook)return;activeView='catalog';clearFilters();const select=$('filter-subject');if(select){select.value=subject;}render();$('catalog-toolbar')?.scrollIntoView({block:'start'});};tags.append(chip);
      }
      if(tags.childElementCount)section.append(tags);
    }
    if(label==='Exemplar, localização e empréstimo'&&loan(currentBook)){
      const button=el('button','button button-outline candidate-action','Registrar devolução');button.type='button';
      button.onclick=()=>{if(syncBusy||!confirm('Confirma a devolução deste exemplar?'))return;const now=new Date();const day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');setDraftField('ownership.status','No acervo');setDraftField('ownership.loan.returnedDate',day);toast('Devolução marcada. Salve a ficha.');};
      section.append(button);
    }editor.append(section);}
  const coverUpload=el('section','editor-section');coverUpload.append(el('h3','','Substituir a imagem de capa local'),el('p','field-help','Use somente uma capa limpa e frontal da edição correta, sem mãos, fundo ou rotação. A imagem permanece no acervo privado e é incluída na sincronização.'));
  const input=el('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/avif,image/gif';input.id='cover-upload';
  const coverLabel=el('label','editor-field','Nova imagem de capa');coverLabel.append(input);coverUpload.append(coverLabel);
  const uploadStatus=el('p','field-help');coverUpload.append(uploadStatus);
  input.onchange=async()=>{
    const file=input.files?.[0],draft=currentBook,epoch=authEpoch,uid=authUser?.uid;if(!file||!draft)return;
    if(file.size>10*1024*1024){uploadStatus.textContent='Imagem muito grande (limite: 10 MB).';input.value='';return;}
    try {
      const value=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
      if(!sessionStill(epoch,uid)||currentBook!==draft||syncBusy)return;
      if(!isLocalImage(value))throw new Error('Formato de imagem não suportado.');
      if(!confirm('Confirma que esta é uma capa limpa, vertical e da edição exata, sem mãos ou fundo?')){input.value='';return;}
      setDraftField('media.coverData',value);setDraftField('media.cleanCoverData',true);setDraftField('media.digitalCover',null);setDraftField('media.coverStatus','Edição exata confirmada');setDraftField('workflow.coverApproval','Aprovado');
      renderDraftCover(value,'Capa limpa de '+title(currentBook));
      uploadStatus.textContent='Capa limpa anexada. Salve a ficha.';
    }catch(error){uploadStatus.textContent=error.message||'Não foi possível anexar a imagem.';}
  };
  editor.append(coverUpload,originalRefs(currentBook),candidates(currentBook));
  editor.addEventListener('input',setDirty,{once:true});
  if(typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();else dialog.setAttribute('open','');
  if(scan){capturePanel.element.scrollIntoView({block:'start'});capturePanel.element.querySelector('input')?.focus({preventScroll:true});}
  else {const first=editor.querySelector('[name="work.title"]');first?.focus();}
}

function setDirty(){dirty=true;}
function closeEditor(force=false){if(syncBusy&&!force)return;if(dirty&&!force&&!confirm('Descartar alterações não salvas?'))return;editorBiePanel?.cancel();editorBiePanel=null;capturePanel?.cancel();capturePanel=null;editorCoverSearch?.abort();editorCoverSearch=null;dirty=false;currentBook=null;if($('editor-feedback')){$('editor-feedback').hidden=true;$('editor-feedback').textContent='';}const dialog=$('book-dialog');if(dialog?.close)dialog.close();else dialog?.removeAttribute('open');scheduleAutoSync();}
async function saveEditor(event){
  event.preventDefault();
  if(!currentBook||!authUser)return;
  if(syncBusy||capturePanel?.isBusy()){toast('Aguarde a operação em andamento e tente salvar novamente.','error');return;}
  const epoch=authEpoch, uid=authUser.uid, localStore=store, wasCreating=creating, nextRequested=event.submitter?.id==='btn-save-next';
  if($('editor-feedback'))$('editor-feedback').hidden=true;
  const fields=[...$('book-editor').querySelectorAll('[name]')];
  // Only the fields that belong to the saved record may block saving.
  // Auxiliary search controls are separately validated by their own actions.
  for(const field of fields){
    if(!field.checkValidity()) {
      toast('Confira '+fieldLabel(field.name)+': '+(field.validationMessage||'valor inválido.'),'error');
      field.scrollIntoView({block:'center'});field.focus({preventScroll:true});return;
    }
  }
  let edit;
  try{
    edit=clone(currentBook);
    for(const field of fields){
      const kind=field.dataset.kind;let value=field.value.trim();
      if(kind==='list')value=unique(value.split(/[;\n]+/).map(x=>x.trim()).filter(Boolean));
      else if(kind==='number'||kind==='integer')value=value===''?'':Number(value);
      pathSet(edit,field.name,value);
    }
    if(!clean(edit.work?.title)){toast('Informe o título.','error');return;}
    for(const code of ['cdd','cdu'])if(edit.edition?.[code+'Status']==='Impresso na edição'&&!clean(edit.edition?.[code])){toast('Informe o '+code.toUpperCase()+' impresso ou ajuste a situação.','error');return;}
    if(['cdd','cdu'].some(code=>edit.edition?.[code+'Status']==='Não consta na edição'&&clean(edit.edition?.[code]))){toast('Há classificação preenchida e marcada como ausente. Confira CDD/CDU.','error');return;}
    if(edit.workflow?.catalogScanStatus==='Conferido no exemplar'&&(!['Impresso na edição','Não consta na edição'].includes(edit.edition?.cddStatus)||!['Impresso na edição','Não consta na edição'].includes(edit.edition?.cduStatus))){toast('Indique a situação da CDD e da CDU antes de concluir a conferência.','error');return;}
    if(evidenceSize(edit)>evidenceSize(localStore.get(edit.id))&&snapshotEstimate(edit)>=92*1024*1024){toast('O acervo está próximo do limite da nuvem (96 MiB). Retire anexos recentes ou preserve-os em backup separado.','error');return;}
    const loanInfo=edit.ownership?.loan;
    if(loan(edit)&&loanInfo?.loanDate&&loanInfo?.dueDate&&loanInfo.dueDate<loanInfo.loanDate){toast('A previsão de devolução não pode anteceder a data de empréstimo.','error');return;}
    if(approved(edit.workflow?.coverApproval)&&!coverImage(edit)&&!approved(currentBook.workflow?.coverApproval)){toast('Para homologar a capa, selecione uma imagem digital ou anexe uma capa limpa.','error');return;}
    edit.workflow.catalogApproval=edit.workflow.approval;
    Object.assign(edit,{titulo:edit.work.title,autor_ou_credito:list(edit.work.authors).join('; '),local:edit.ownership.local,grupo:edit.work.group,
      editora:edit.edition?.publisher,ano:edit.edition?.year,paginas:edit.edition?.pages,observacoes:edit.workflow?.notes,
      situacao:edit.workflow?.editionStatus,aprovacao:edit.workflow?.approval,tipo_de_capa:edit.media?.coverType,
      idioma_referencia:edit.work?.language,isbn_referencia:edit.edition?.isbnReference,updatedAt:new Date().toISOString()});
  }catch(error){toast('Não foi possível preparar a ficha: '+(error?.message||'dados inválidos'),'error');return;}
  editorCoverSearch?.abort();editorCoverSearch=null;
  // Preserve the prior in-memory catalog if the browser refuses the write.
  const priorBooks=localStore.books.slice(),priorMeta=localStore.meta;
  setSyncBusy(true,'Salvando ficha…');
  const saveButton=$('btn-save-book'),originalLabel=saveButton?.textContent;
  if(saveButton)saveButton.textContent='Salvando…';
  toast('Gravando alterações neste navegador…');
  let saved=false;
  try{markCloudDirty();await localStore.upsert(edit);saved=true;}
  catch(error){
    localStore.books=priorBooks;localStore.meta=priorMeta;
    if(sessionStill(epoch,uid)){
      dirty=true;toast('O navegador não conseguiu gravar a ficha. Suas alterações continuam abertas. '+(error?.message||'Tente novamente.'),'error');
    }
  }finally{
    if(sessionStill(epoch,uid)){if(saveButton)saveButton.textContent=originalLabel;setSyncBusy(false);}
  }
  if(saved&&sessionStill(epoch,uid)){
    closeEditor(true);
    try{refreshFilters();render();}catch(error){toast('Ficha gravada no navegador, mas a lista não pôde ser atualizada. Reabra o Book Lab.','error');return;}
    toast(wasCreating?'Ficha adicionada. Sincronização automática programada.':'Ficha atualizada. Sincronização automática programada.');
    if(nextRequested){const next=store.activeBooks.find(b=>bookId(b)!==bookId(edit)&&availableForScan(b));if(next)openBook(bookId(next),true);else toast('Nenhuma outra ficha pendente de digitalização.');}
  }
}


function readDraftField(path){
  const input=[...($('book-editor')?.querySelectorAll('[name]')||[])].find(n=>n.name===path);
  if(!input)return pathGet(currentBook,path);
  return input.dataset.kind==='list'?input.value.split(/[;\n]+/).map(clean).filter(Boolean):input.value.trim();
}
function snapshotEstimate(draft,extra=0){
  const old=store.get(bookId(draft));
  const base=new TextEncoder().encode(JSON.stringify({books:store.books,meta:store.meta})).length;
  return base+(new TextEncoder().encode(JSON.stringify(draft)).length-(old?new TextEncoder().encode(JSON.stringify(old)).length:0))+extra+65536;
}
function availableForScan(b){return scanPending(b)&&!loan(b)&&!['ausente','sem localizacao confirmada'].includes(norm(b?.ownership?.status));}
function startScan(){
  if(!authUser||syncBusy)return;
  const next=store.activeBooks.find(availableForScan);
  if(next)openBook(bookId(next),true);else toast('Nenhuma ficha disponível nesta fila. Exemplares emprestados ou ausentes permanecem pendentes.');
}
function historyClose(){
  const session=historySession;historySession=null;$('history-results')?.replaceChildren();
  if($('history-file'))$('history-file').value='';
  if(session&&sessionStill(session.epoch,session.uid))setSyncBusy(false);
}
function drawHistory(){
  const s=historySession,target=$('history-results');if(!s||!target||!sessionStill(s.epoch,s.uid))return;
  target.replaceChildren();
  const summary=el('p','history-summary');target.append(summary);
  const rows=el('div','history-rows'),detail=[];
  for(const plan of s.plans){
    const row=el('article','history-row'),record=plan.row;
    const info=el('div','history-info');info.append(el('strong','',record.id+' · '+record.title),el('span','field-help',[record.author,record.isbn].filter(Boolean).join(' · ')));
    const select=el('select');select.setAttribute('aria-label','Correspondência do registro '+record.id);select.add(new Option('Não vincular / conferir depois',''));
    for(const candidate of plan.candidates){const option=new Option(candidate.id+' · '+title(candidate.book)+' — '+candidate.reason,candidate.id);option.disabled=!!candidate.blocked;select.add(option);}
    select.value=plan.selected;
    const counts=el('p','field-help');
    const update=()=>{plan.selected=select.value;const b=plan.candidates.find(x=>x.id===plan.selected)?.book;
      if(b){const f=fieldComparison(record,b);counts.textContent=f.fill.length+' campos vazios preenchíveis · '+f.conflicts.length+' divergências mantidas · '+f.same.length+' coincidentes';}
      else counts.textContent=plan.candidates.length?'Não vinculado; confirme a edição antes da escolha.':'Sem correspondência sugerida; não será criado exemplar.';
      updateSummary();
    };
    select.onchange=update;
    info.append(select,counts);row.append(info);rows.append(row);detail.push(update);
  }
  const controls=el('div','history-actions'),download=el('button','button button-outline','Baixar relatório JSON'),apply=el('button','button button-primary','Salvar arquivo histórico e conciliar');download.type=apply.type='button';
  const selections=()=>s.plans.filter(p=>p.selected);
  function updateSummary(){
    const selected=selections(),ids=selected.map(p=>p.selected),duplicate=ids.length!==new Set(ids).size;
    let fields=0,conflicts=0;
    for(const p of selected){const b=p.candidates.find(c=>c.id===p.selected)?.book;if(b){const f=fieldComparison(p.row,b);fields+=f.fill.length;conflicts+=f.conflicts.length;}}
    summary.textContent=s.plans.length+' registros históricos · '+selected.length+' vinculados · '+fields+' preenchimentos possíveis · '+conflicts+' divergências'+(duplicate?' · Há exemplar escolhido mais de uma vez. Corrija antes de salvar.':'');
    apply.disabled=duplicate||s.applying;
  }
  download.onclick=()=>{if(!sessionStill(s.epoch,s.uid))return;
    const report=s.plans.map(p=>({historico:p.row,selecionado:p.selected||null,alternativas:p.candidates.map(c=>({id:c.id,titulo:title(c.book),motivo:c.reason,impedido:!!c.blocked})),comparacao:p.selected?fieldComparison(p.row,p.candidates.find(c=>c.id===p.selected).book):null}));
    downloadText('Book-Lab-conciliacao-2010.json',JSON.stringify(report,null,2),'application/json');};
  apply.onclick=async()=>{
    if(historySession!==s||!sessionStill(s.epoch,s.uid)||s.applying)return;
    const selected=selections();if(new Set(selected.map(p=>p.selected)).size!==selected.length)return;
    if(!confirm('Salvar os '+s.plans.length+' registros no arquivo histórico privado e preencher somente campos vazios das '+selected.length+' fichas vinculadas? Nenhuma ficha será criada ou removida. Divergências e capas serão preservadas.'))return;
    s.applying=true;apply.disabled=true;download.disabled=true;for(const input of rows.querySelectorAll('select'))input.disabled=true;if($('btn-history-close'))$('btn-history-close').disabled=true;
    const localStore=store,oldBooks=localStore.books,oldMeta=localStore.meta;let persisted=false;
    try{
      const edits=new Map();let filled=0,conflicts=0;
      for(const p of selected){const cand=p.candidates.find(c=>c.id===p.selected);const current=localStore.activeBooks.find(b=>bookId(b)===p.selected);
        if(!cand||cand.blocked||!current)throw new Error('A correspondência mudou. Reabra a análise.');
        const result=applyHistorical(p.row,current);filled+=result.fill.length;conflicts+=result.conflicts.length;edits.set(p.selected,normalizeBook(result.book));
      }
      markCloudDirty();
      localStore.books=oldBooks.map(b=>edits.get(bookId(b))||b);
      const previous=Array.isArray(oldMeta.historical2010?.rows)?oldMeta.historical2010.rows:[];
      const archive=new Map(previous.map(r=>[String(r.id),r]));
      for(const p of s.plans)archive.set(p.row.id,{...p.row});
      localStore.meta={...localStore.meta,historical2010:{source:'Controle de Livros (22/12/2010)',rows:[...archive.values()],lastReconciledAt:new Date().toISOString()}};
      await localStore.save();persisted=true;
      if(!sessionStill(s.epoch,s.uid))return;
      $('history-dialog').close();refreshFilters();render();toast(filled+' campos recuperados · '+conflicts+' divergências registradas. Arquivo histórico salvo. Sincronização programada.');
    }catch(error){if(!persisted){localStore.books=oldBooks;localStore.meta=oldMeta;}if(sessionStill(s.epoch,s.uid)){if(persisted){$('history-dialog')?.close();toast('Conciliação gravada. Reabra o Book Lab para atualizar a visualização.','error');}else{s.applying=false;download.disabled=false;for(const input of rows.querySelectorAll('select'))input.disabled=false;summary.textContent='Falha ao salvar: '+error.message;apply.disabled=false;}}}
    finally{if(sessionStill(s.epoch,s.uid)&&$('btn-history-close'))$('btn-history-close').disabled=false;}
  };
  controls.append(download,apply);target.append(controls,rows);
  // All controls exist before computing the initial totals.
  detail.forEach(fn=>fn());
}
async function openHistory(file){
  if(!authUser||syncBusy||currentBook)return;
  const s={epoch:authEpoch,uid:authUser.uid,plans:[],applying:false};historySession=s;
  setSyncBusy(true,'Analisando arquivo histórico…');
  const dialog=$('history-dialog'),target=$('history-results');target.replaceChildren(el('p','field-help','Lendo a planilha neste navegador…'));dialog.showModal();
  try{
    const rows=file?await readHistoricalWorkbook(file):store.meta.historical2010?.rows;
    if(historySession!==s||!sessionStill(s.epoch,s.uid))return;
    if(!Array.isArray(rows)||!rows.length)throw new Error('Selecione o arquivo original Controle de Livros .xlsx.');
    s.plans=reconcilePlan(rows,store.activeBooks);drawHistory();
  }catch(error){if(historySession===s&&sessionStill(s.epoch,s.uid))target.replaceChildren(el('p','field-help',error.message||'Erro na leitura.'));}
}

async function handleImport(file){
  if(!file||!authUser||syncBusy)return;
  const epoch=authEpoch,uid=authUser.uid,localStore=store;
  if(file.size>150*1024*1024){toast('Arquivo acima do limite de 150 MB.','error');return;}
  setSyncBusy(true);
  try{
    let payload=decodeImport(await file.text(),file.name);if(!sessionStill(epoch,uid))return;
    if(Array.isArray(payload))payload={acervo:payload};const records=payload.acervo||payload.books||[];
    const seen=new Set();for(const book of records){const id=bookId(book);if(!id||seen.has(id))throw new Error('Há uma ficha sem código ou com código repetido no arquivo.');seen.add(id);}
    const oldCount=store.books.length;
    let merge=oldCount>0;
    if(merge && !confirm('Mesclar '+records.length+' fichas com o acervo local? Edições manuais e fichas aprovadas serão preservadas; pesquisas complementares podem atualizar campos não revisados.'))return;
    // Importing the original HTML after an enriched JSON should add photographs, not replace newer metadata.
    if(payload.meta?.originalHtml && oldCount){
      const existing=new Map(store.books.map(b=>[bookId(b),b]));
      payload.acervo=records.map(b=>{
        const prev=existing.get(bookId(b));if(!prev)return b;
        const copy=clone(prev);copy.media=copy.media||{};
        copy.media.frontPhotoRef=pick(copy.media.frontPhotoRef,b.foto_frontal);
        copy.media.photoRefs=unique([...list(copy.media.photoRefs),...list(b.referencias_fotograficas)]);
        if(b.media?.provisionalPhotoRef)copy.media.provisionalPhotoRef=b.media.provisionalPhotoRef;
        copy.foto_frontal=copy.media.frontPhotoRef;copy.referencias_fotograficas=copy.media.photoRefs;
        return copy;
      });
    }
    const pictures=(payload.meta?.photos||payload.photos||{}); const safePictures={};
    const oldPhotos=store.meta?.photos||{};
    for(const [key,val] of Object.entries({...oldPhotos,...pictures}))if(/^\d+$/.test(key)&&isLocalImage(val))safePictures[key]=val;
    // Imported revision metadata belongs to the backup's origin, not the current UID.
    markCloudDirty();payload.meta={...(payload.meta||{}),photos:safePictures,localSync:{...syncState(),dirty:true}};
    delete payload.localSync;
    await localStore.import(payload,{merge});if(!sessionStill(epoch,uid))return;await auditLocalCoverSearches(localStore);if(!sessionStill(epoch,uid))return;refreshFilters();render();
    toast(`Importação concluída: ${records.length} fichas${Object.keys(pictures).length?' e '+Object.keys(pictures).filter(k=>k!=='900').length+' fotos originais':''}.`);
  }catch(error){if(sessionStill(epoch,uid)){refreshFilters();render();toast('Falha na importação: '+(error.message||'arquivo inválido'),'error');}}
  finally{if(sessionStill(epoch,uid))setSyncBusy(false);}
}

function exportFile(file){
  if(!authUser)return;
  if(!(file==='json'?store.books.length:store.activeBooks.length)){toast('Importe ou cadastre fichas antes de exportar.','error');return;}
  const name=`Book-Lab-${new Date().toISOString().slice(0,10)}.`+file;
  try{const text=file==='json'?store.exportJSON():store.exportCSV();downloadText(name,text,file==='json'?'application/json':'text/csv;charset=utf-8');toast('Arquivo exportado.');}catch(error){toast('Não foi possível exportar: '+error.message,'error');}
}

let correctionPreview=null;
function clearConfirmedCorrectionDialog(){
  correctionPreview=null;
  if($('correction-input'))$('correction-input').value='';
  $('correction-preview')?.replaceChildren();if($('correction-apply'))$('correction-apply').disabled=true;
}
function previewConfirmedCorrections(){
  correctionPreview=null;const output=$('correction-preview');output?.replaceChildren();if($('correction-apply'))$('correction-apply').disabled=true;
  if(!authUser||syncBusy||!output)return;
  try{
    const raw=$('correction-input').value;if(raw.length>25000)throw new Error('Pacote demasiado extenso.');
    const patch=JSON.parse(raw),plan=planConfirmedCorrections(store.books,patch);
    correctionPreview=patch;
    output.append(el('p','history-summary',plan.changed+' ficha(s) a corrigir · '+plan.summary.length+' verificadas'));
    for(const row of plan.summary){const line=el('div','history-row');line.append(el('strong','',row.title+' · '+row.id),el('p','field-help',row.created?'Nova ficha mínima · '+row.author+' · sem edição inventada':row.changed?'Campos a atualizar':'Já está atualizado'));for(const change of row.changes)line.append(el('p','field-help',fieldLabel(change.path)+': '+(clean(change.from)||'—')+' → '+(clean(change.to)||'—')));output.append(line);}
    $('correction-apply').disabled=!plan.changed;
  }catch(error){output.append(el('p','field-help','Não foi possível validar: '+error.message));}
}
async function applyConfirmedCorrections(){
  if(!authUser||syncBusy||!correctionPreview)return;
  const localStore=store,epoch=authEpoch,uid=authUser.uid,priorBooks=localStore.books,priorMeta=localStore.meta;
  let success=false,plan;
  try{plan=planConfirmedCorrections(localStore.books,correctionPreview);if(!plan.changed)return;setSyncBusy(true,'Aplicando correções confirmadas…');localStore.books=plan.books;markCloudDirty();await localStore.save();success=true;}
  catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;if(sessionStill(epoch,uid))toast('Não foi possível aplicar as correções: '+error.message,'error');}
  finally{if(sessionStill(epoch,uid))setSyncBusy(false);}
  if(success&&sessionStill(epoch,uid)){$('correction-dialog').close();refreshFilters();render();toast(plan.changed+' ficha(s) corrigidas. Sincronização automática programada.');}
}

async function saveBieChanges(plan,gaps=null,relations=null){
  if(!authUser||syncBusy||currentBook||activeView!=='bie')throw Error('Aguarde e reabra a revisão no acervo autenticado.');
  const localStore=store,epoch=authEpoch,uid=authUser.uid,priorBooks=localStore.books,priorMeta=localStore.meta;
  const nextBooks=plan?applyProductionPlan(priorBooks,plan):priorBooks;
  let nextMeta=priorMeta;
  if(gaps){const old=Array.isArray(priorMeta.bieCollectionGaps)?priorMeta.bieCollectionGaps:[];const key=r=>JSON.stringify([r.collection,r.not_recorded_in_inventory,r.source]);const merged=new Map(old.map(r=>[key(r),r]));for(const row of gaps)merged.set(key(row),row);nextMeta={...priorMeta,bieCollectionGaps:[...merged.values()]};}
  if(relations)nextMeta={...nextMeta,bieRelationsReviews:[...(Array.isArray(priorMeta.bieRelationsReviews)?priorMeta.bieRelationsReviews:[]),{...relations,reviewedAt:new Date().toISOString()}].slice(-5)};
  if(new TextEncoder().encode(JSON.stringify({books:nextBooks,meta:nextMeta})).length>=95*1024*1024)throw Error('Limite do snapshot privado próximo. Preserve o backup antes de incluir novos registros.');
  setSyncBusy(true,'Salvando revisão BIE…');try{localStore.books=nextBooks;localStore.meta=nextMeta;markCloudDirty();await localStore.save();}
  catch(error){localStore.books=priorBooks;localStore.meta=priorMeta;throw error;}
  finally{if(sessionStill(epoch,uid))setSyncBusy(false);}
  if(sessionStill(epoch,uid)){bieInitialId=bieWorkspace?.selectedId()||'';refreshFilters();render();toast('Revisão BIE salva. Sincronização automática programada.');}
}
function renderBieWorkspace(){
  const target=$('bie-workspace');if(!authUser||!target)return;
  const initialId=bieInitialId||bieWorkspace?.selectedId()||'';bieInitialId='';bieWorkspace?.dispose();
  const epoch=authEpoch,uid=authUser.uid;
  bieWorkspace=buildBieWorkspace({getBooks:()=>sessionStill(epoch,uid)?store.books:[],getMeta:()=>sessionStill(epoch,uid)?store.meta:{},active:()=>sessionStill(epoch,uid)&&!!authUser&&!syncBusy&&activeView==='bie',commit:p=>saveBieChanges(p),commitGaps:g=>saveBieChanges(null,g),commitRelations:r=>saveBieChanges(null,null,r),openBook:id=>openBook(id),initialId});
  target.replaceChildren(bieWorkspace.element);
}
function clearFilters(){for(const id of baseFilters.keys())if($(id))$(id).value='';if($('search-input'))$('search-input').value='';if($('sort-select'))$('sort-select').value='id-asc';render();}

async function init(){
  setSignedOut({message:'Verificando autenticação Google…'});
  if($('btn-login'))$('btn-login').disabled=true;
  $('btn-login')?.addEventListener('click',async()=>{
    if(!cloud)return;
    const button=$('btn-login');button.disabled=true;setAuthStatus('Aguardando autenticação Google…');
    try{await cloud.signIn();}catch(error){setAuthStatus('Não foi possível entrar.',error.message||'Falha na autenticação.');button.disabled=false;}
  });
  $('btn-logout')?.addEventListener('click',async()=>{
    if(!cloud||!authUser||syncBusy)return;
    if(syncState().dirty&&!confirm('Existem alterações locais não enviadas à nuvem. Elas permanecerão somente neste navegador para esta conta. Sair?'))return;
    try{await cloud.signOut();if(authUser)await activateAccount(null);}catch(error){toast('Não foi possível sair: '+(error.message||'erro de autenticação'),'error');}
  });
  $('btn-sync-push')?.addEventListener('click',()=>void pushCloud());
  $('btn-sync-pull')?.addEventListener('click',()=>void pullCloud());
  const reconnect=()=>{if(!authUser)return;if(!autoBlocked)retryAt=0;scheduleAutoSync({check:true});};
  window.addEventListener('online',reconnect);window.addEventListener('offline',()=>{clearAutoTimer();updateSyncLabel();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reconnect();});
  $('btn-import')?.addEventListener('click',()=>{if(authUser&&!syncBusy)$('import-file')?.click();});
  for(const button of document.querySelectorAll('[data-import]'))button.addEventListener('click',()=>{if(authUser&&!syncBusy)$('import-file')?.click();});
  $('import-file')?.addEventListener('change',async event=>{const file=event.target.files?.[0];event.target.value='';await handleImport(file);});
  $('btn-export-json')?.addEventListener('click',()=>exportFile('json'));
  $('btn-export-csv')?.addEventListener('click',()=>exportFile('csv'));
  $('btn-add-book')?.addEventListener('click',()=>openBook());
  $('btn-cover-scan')?.addEventListener('click',smartCovers);
  $('btn-cover-review')?.addEventListener('click',openCoverReview);
  $('btn-cover-recovery')?.addEventListener('click',openCoverRecovery);
  $('cover-recovery-close')?.addEventListener('click',()=>{if(!coverReviewSession?.working)$('cover-recovery-dialog')?.close();});
  $('cover-recovery-dialog')?.addEventListener('cancel',e=>{if(coverReviewSession?.working)e.preventDefault();});
  $('cover-recovery-dialog')?.addEventListener('close',()=>{if(coverReviewSession?.mode==='recent'&&!$('cover-recovery-dialog')?.open){coverReviewSession=null;$('cover-recovery-content')?.replaceChildren();scheduleAutoSync();}});
  $('cover-recovery-all')?.addEventListener('click',()=>{const s=coverReviewSession;if(s?.mode!=='recent'||s.working)return;const rows=remainingRecovery(s);s.selected=new Set(rows.map(r=>r.id));drawCoverRecovery();});
  $('cover-recovery-undo')?.addEventListener('click',()=>{const s=coverReviewSession;if(s?.mode!=='recent'||s.working)return;const rows=remainingRecovery(s).filter(r=>s.selected.has(r.id));if(rows.length&&confirm('Desfazer as '+rows.length+' capas selecionadas nesta lista? Os livros e as sugestões de pesquisa serão preservados.'))void saveCoverRecovery(s,rows);});
  $('cover-review-close')?.addEventListener('click',()=>{if(!coverReviewSession?.working)$('cover-review-dialog')?.close();});
  $('cover-review-dialog')?.addEventListener('cancel',e=>{if(coverReviewSession?.working)e.preventDefault();});
  $('cover-review-dialog')?.addEventListener('close',()=>{if(!$('cover-review-dialog')?.open){coverReviewSession=null;$('cover-review-content')?.replaceChildren();scheduleAutoSync();}});
  for(const id of ['cover-review-query','cover-review-confidence','cover-review-isbn'])$(id)?.addEventListener(id==='cover-review-query'?'input':'change',()=>{if(coverReviewSession&&!coverReviewSession.working){coverReviewSession.currentId=null;drawCoverReview();}});
  $('cover-review-skip')?.addEventListener('click',()=>{const s=coverReviewSession;if(!s||s.working||!s.currentId)return;s.skipped.add(s.currentId);s.currentId=null;drawCoverReview();});
  $('cover-review-restart')?.addEventListener('click',()=>{const s=coverReviewSession;if(!s||s.working)return;s.skipped.clear();s.currentId=null;drawCoverReview();});
  $('btn-scan-next')?.addEventListener('click',startScan);
  $('btn-history')?.addEventListener('click',()=>{if(authUser&&!syncBusy)$('history-file')?.click();});
  $('btn-history-archive')?.addEventListener('click',()=>void openHistory(null));
  $('history-file')?.addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file)void openHistory(file);});
  $('btn-history-close')?.addEventListener('click',()=>{if(!historySession?.applying)$('history-dialog')?.close();});
  $('history-dialog')?.addEventListener('cancel',e=>{if(historySession?.applying)e.preventDefault();});
  $('history-dialog')?.addEventListener('close',historyClose);
  $('btn-cover-stop')?.addEventListener('click',()=>coverScan?.abort());
  $('btn-clear-filters')?.addEventListener('click',clearFilters);
  $('btn-raritatum')?.addEventListener('click',()=>{if(!authUser||syncBusy)return;const sel=$('filter-rarity');if(sel){const active=sel.value==='Camera Raritatum';for(const id of baseFilters.keys())if($(id))$(id).value='';if($('search-input'))$('search-input').value='';sel.value=active?'':'Camera Raritatum';render();}});
  $('btn-clear-subject')?.addEventListener('click',()=>{if($('filter-subject'))$('filter-subject').value='';render();});
  $('search-input')?.addEventListener('input',render);
  for(const id of baseFilters.keys())$(id)?.addEventListener('change',render);
  $('sort-select')?.addEventListener('change',render);
  for(const button of document.querySelectorAll('[data-view]'))button.addEventListener('click',()=>{activeView=button.dataset.view;render();});
  document.querySelector('.view-nav')?.addEventListener('keydown',event=>{
    if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
    const tabs=[...document.querySelectorAll('[data-view]')], i=tabs.indexOf(document.activeElement);if(i===-1)return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    activeView=tabs[next].dataset.view;render();tabs[next].focus();
  });
  $('room-gaps')?.addEventListener('change',render);
  $('room-optional')?.addEventListener('change',render);
  $('room-perspective')?.addEventListener('click',()=>{roomPerspective=!roomPerspective;const scene=$('room-scene');if(scene)scene.dataset.perspective=String(roomPerspective);$('room-perspective').setAttribute('aria-pressed',String(roomPerspective));$('room-perspective').textContent=roomPerspective?'Modo 3D':'Vista frontal';});
  $('room-repeats')?.addEventListener('change',event=>{
    roomRepeatKey=event.target.value;
    const scene=$('room-scene');if(!scene)return;
    let spines=[...scene.querySelectorAll('[data-repeat-key]')];
    if(roomRepeatKey){
      const group=indexGalleryRepeats(store.activeBooks).groups.find(g=>g.key===roomRepeatKey);
      if(group&&spines.filter(slot=>slot.dataset.repeatKey===roomRepeatKey).length<group.total){clearFilters();spines=[...scene.querySelectorAll('[data-repeat-key]')];}
    }
    for(const slot of spines)slot.classList.toggle('repeat-located',!!roomRepeatKey&&slot.dataset.repeatKey===roomRepeatKey);
    const chosen=roomRepeatKey?spines.find(slot=>slot.dataset.repeatKey===roomRepeatKey):null;
    if(chosen){const bounds=chosen.getBoundingClientRect(),viewport=scene.getBoundingClientRect();scene.scrollTo({left:scene.scrollLeft+bounds.left-viewport.left-Math.max(20,(scene.clientWidth-bounds.width)/2),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
  });
  $('room-collection')?.addEventListener('change',event=>{
    roomName=event.target.value;const scene=$('room-scene'),cabinet=$(event.target.selectedOptions[0]?.dataset.cabinet);
    if(scene)scene.scrollTo({left:cabinet?scene.scrollLeft+cabinet.getBoundingClientRect().left-scene.getBoundingClientRect().left-16:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  });
  for(const [id,direction] of [['room-walk-back',-1],['room-walk-forward',1]])$(id)?.addEventListener('click',()=>{const scene=$('room-scene');if(scene)scene.scrollBy({left:direction*Math.max(300,scene.clientWidth*.8),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});
  const galleryScene=$('room-scene');let galleryDrag=null;
  galleryScene?.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0||event.target.closest('button,a'))return;
    galleryDrag={id:event.pointerId,x:event.clientX,left:galleryScene.scrollLeft};galleryScene.setPointerCapture(event.pointerId);galleryScene.classList.add('gallery-dragging');
  });
  galleryScene?.addEventListener('pointermove',event=>{if(galleryDrag?.id===event.pointerId)galleryScene.scrollLeft=galleryDrag.left+galleryDrag.x-event.clientX;});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])galleryScene?.addEventListener(type,event=>{if(galleryDrag?.id===event.pointerId){galleryDrag=null;galleryScene.classList.remove('gallery-dragging');}});
  $('btn-confirmed-corrections')?.addEventListener('click',()=>{if(!authUser||syncBusy)return;clearConfirmedCorrectionDialog();$('correction-dialog').showModal();});
  $('correction-close')?.addEventListener('click',()=>$('correction-dialog').close());
  $('correction-dialog')?.addEventListener('close',clearConfirmedCorrectionDialog);
  $('correction-input')?.addEventListener('input',()=>{correctionPreview=null;$('correction-preview').replaceChildren();$('correction-apply').disabled=true;});
  $('correction-check')?.addEventListener('click',previewConfirmedCorrections);
  $('correction-apply')?.addEventListener('click',applyConfirmedCorrections);
  $('room-detail-close')?.addEventListener('click',()=>closeRoomDetail(true));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeView==='room'&&!$('room-detail')?.hidden&&!document.querySelector('dialog[open]'))closeRoomDetail(true);});
  const bookForm=$('book-form');if(bookForm){bookForm.noValidate=true;bookForm.addEventListener('submit',saveEditor);}
  $('btn-delete-book')?.addEventListener('click',()=>{if(currentBook&&!creating)void changeTrash(bookId(currentBook),true);});
  for(const id of ['btn-cancel-book','btn-close-dialog'])$(id)?.addEventListener('click',()=>closeEditor());
  $('book-dialog')?.addEventListener('cancel',event=>{event.preventDefault();closeEditor();});
  try{
    const {initializeCloud}=await import('./cloud.js?v=0.6.3');cloud=await initializeCloud();
    if(!cloud||cloud.available===false)throw new Error('O Firebase ainda não está configurado para este aplicativo.');
    cloud.onAuthChanged((user,error,{checking=false}={})=>{
      void activateAccount(user);
      if(checking){setAuthStatus('Verificando acesso autorizado.');if($('btn-login'))$('btn-login').disabled=true;}
      else if(error){setAuthStatus('Acesso não autorizado.',error.message||'Não foi possível validar esta conta.');if($('btn-login'))$('btn-login').disabled=false;}
    });
  }catch(error){cloud=null;setSignedOut({message:'O acesso exige autenticação Google.',error:error?.message||'Firebase indisponível.'});if($('btn-login'))$('btn-login').disabled=true;}
}

if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
}

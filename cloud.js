/** Book Lab — private Firebase auth and versioned Firestore synchronization.
 * The browser bundle contains only Firebase's public WEB configuration, never
 * a service-account key. Cloud writes require an authenticated, authorized UID.
 */
import { normalizeCatalog } from './data.js';

export const CHUNK_BYTES = 512 * 1024;
export const MAX_SNAPSHOT_BYTES = 96 * 1024 * 1024;
const MAX_CHUNKS = Math.ceil(MAX_SNAPSHOT_BYTES / CHUNK_BYTES);
const SDK_VERSION = '13.5.1';
const FORMAT = 1;
const BATCH_SIZE = 4; // <= ~2 MiB binary + transport overhead per commit.

const err = (code, message) => Object.assign(new Error(message), { code: `booklab/${code}` });
const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
const validInt = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
const chunkId = i => String(i).padStart(6,'0');
const bytesHex = bytes => [...bytes].map(n => n.toString(16).padStart(2,'0')).join('');
const iso = value => value?.toDate ? value.toDate().toISOString() : typeof value === 'string' ? value : null;
function equalRevision(actual, expected) {
  if (actual !== expected) throw err('conflict', `Outra versão do catálogo já existe na nuvem (atual: ${actual}; esperada: ${expected}). Baixe/revise a versão remota antes de enviar.`);
}

async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw err('crypto-unavailable','A sincronização segura exige HTTPS e um navegador com Web Crypto.');
  return bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

async function collectStream(stream, maxBytes) {
  const reader = stream.getReader();
  const parts = []; let length = 0;
  try {
    while (true) {
      const {value,done} = await reader.read(); if (done) break;
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      length += bytes.byteLength;
      if (length > maxBytes) { await reader.cancel(); throw err('size-limit','O catálogo excede o limite seguro de sincronização.'); }
      parts.push(bytes);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(length); let offset = 0;
  for (const p of parts) { result.set(p,offset); offset += p.length; }
  return result;
}

function cloudInput(input) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  // When passing BookStore directly, include only catalogue and its explicit metadata,
  // not internal namespace/storage state/queues.
  const catalog = Array.isArray(parsed?.books) ? normalizeCatalog({books:parsed.books,meta:parsed.meta || {}}) : normalizeCatalog(parsed);
  // Device bookkeeping must not change the content hash or travel across accounts.
  const meta = {...catalog.meta};
  for (const key of ['localSync','cloudRevision','cloudVersionId','exportedAt','savedAt','importedAt']) delete meta[key];
  return {schemaVersion:1,books:catalog.books,meta};
}

/** Pure encode helper, testable without Firebase. Snapshot includes all original photos. */
export async function packCatalog(input, {compress = true} = {}) {
  const snapshot = cloudInput(input);
  const raw = new TextEncoder().encode(JSON.stringify(snapshot));
  if (raw.byteLength > MAX_SNAPSHOT_BYTES) throw err('size-limit', 'O catálogo completo excede 96 MiB. Exporte um backup e reduza o tamanho das imagens antes de sincronizar.');
  const hash = await digest(raw);
  let packed = raw, encoding = 'identity';
  if (compress && typeof CompressionStream !== 'undefined') {
    const gz = await collectStream(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')), MAX_SNAPSHOT_BYTES + 1024 * 1024);
    if (gz.length < raw.length) { packed = gz; encoding = 'gzip'; }
  }
  const chunks = [];
  for (let i=0;i<packed.length;i+=CHUNK_BYTES) chunks.push(packed.slice(i,i+CHUNK_BYTES));
  const photos = isObject(snapshot.meta.photos) ? Object.keys(snapshot.meta.photos).length : 0;
  return {chunks,metadata:{formatVersion:FORMAT,schemaVersion:1,encoding,byteLength:raw.length,packedLength:packed.length,chunkCount:chunks.length,hash,bookCount:snapshot.books.length,photoCount:photos}};
}

export function validateSnapshotMetadata(m) {
  if (!isObject(m) || m.formatVersion !== FORMAT || m.schemaVersion !== 1 || !['gzip','identity'].includes(m.encoding) ||
      !validInt(m.byteLength,1,MAX_SNAPSHOT_BYTES) || !validInt(m.packedLength,1,MAX_SNAPSHOT_BYTES) ||
      !validInt(m.chunkCount,1,MAX_CHUNKS) || m.chunkCount !== Math.ceil(m.packedLength/CHUNK_BYTES) ||
      !validInt(m.bookCount,0,100000) || !validInt(m.photoCount,0,100000) ||
      typeof m.hash !== 'string' || !/^[a-f0-9]{64}$/.test(m.hash) ||
      (m.encoding === 'identity' && m.byteLength !== m.packedLength) ||
      (m.encoding === 'gzip' && m.packedLength >= m.byteLength)) {
    throw err('invalid-snapshot','O manifesto do catálogo na nuvem é inválido ou incompatível. Nenhum dado local foi substituído.');
  }
  return m;
}

/** Validate chunk lengths, decompression bounds, SHA-256, schema and book count. */
export async function unpackCatalog(chunks, metadata) {
  const m = validateSnapshotMetadata(metadata);
  if (!Array.isArray(chunks) || chunks.length !== m.chunkCount) throw err('incomplete-snapshot','Há partes faltando na versão da nuvem.');
  const packed = new Uint8Array(m.packedLength); let offset=0;
  for (const chunk of chunks) {
    const expected = Math.min(CHUNK_BYTES,m.packedLength-offset);
    if (!(chunk instanceof Uint8Array) || chunk.length !== expected) throw err('incomplete-snapshot','Uma parte da versão da nuvem está inválida.');
    packed.set(chunk,offset); offset += chunk.length;
  }
  let raw = packed;
  if (m.encoding === 'gzip') {
    if (typeof DecompressionStream === 'undefined') throw err('compression-unavailable','O navegador não suporta a descompressão segura desta versão. Atualize-o.');
    raw = await collectStream(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')), m.byteLength);
  }
  if (raw.length !== m.byteLength || await digest(raw) !== m.hash) throw err('integrity','A verificação de integridade da versão da nuvem falhou.');
  const parsed = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  const catalog = normalizeCatalog(parsed);
  if (catalog.books.length !== m.bookCount || Object.keys(isObject(catalog.meta.photos)?catalog.meta.photos:{}).length !== m.photoCount) throw err('snapshot-count','A contagem do catálogo na nuvem não coincide com o manifesto.');
  return {schemaVersion:1,books:catalog.books,meta:catalog.meta};
}

function manifestInfo(data) {
  if (!data) return null;
  validateSnapshotMetadata(data);
  if (!validInt(data.revision,1,Number.MAX_SAFE_INTEGER) || !/^v[\w-]{16,80}$/.test(data.versionId)) throw err('invalid-manifest','A revisão remota é inválida.');
  return {...data,updatedAt:iso(data.updatedAt)};
}

export class CloudClient {
  constructor(firebaseApp, auth, db, authSDK, firestoreSDK) {
    this.app = firebaseApp; this.auth = auth; this.db = db; this.a = authSDK; this.f = firestoreSDK;
    this.available = true; this.status = 'Aguardando autenticação';
    this._ready = false; this._user = null; this._epoch = 0; this._listeners = new Set(); this._pushing = false; this._suspended = false;
    this._checking = true; this._authError = null; this._authTask = null; this._candidateUid = null; this._membershipStop = null;
    this._authStop = this.a.onAuthStateChanged(auth, user => { void this._receiveAuth(user); });
  }
  onAuthChanged(callback) {
    this._listeners.add(callback);
    queueMicrotask(()=>{if(this._listeners.has(callback))callback(this.getUser(),this._authError,{checking:this._checking});});
    return ()=>this._listeners.delete(callback);
  }
  _emitAuth() {
    for (const listener of this._listeners) listener(this.getUser(),this._authError,{checking:this._checking});
  }
  _stopMembershipWatch() { this._membershipStop?.(); this._membershipStop=null; }
  _lockAuth(error=null,checking=false) {
    this._epoch++; this._ready=!checking; this._checking=checking; this._user=null; this._authError=error;
    this.status=checking?'Verificando acesso autorizado':error?'Acesso bloqueado':'Sessão encerrada';
    this._stopMembershipWatch(); this._emitAuth();
  }
  _membershipRef(uid) { return this.f.doc(this.db,'booklabAuthorizedUsers',uid); }
  _loginDenied() { return err('not-authorized','Esta conta Google ainda não está autorizada para o Book Lab. Solicite a liberação do UID no Firebase.'); }
  _receiveAuth(user,{force=false}={}) {
    const uid=user?.uid || null;
    if(uid && uid===this._candidateUid && this._authTask) return this._authTask;
    if(uid && !force && this.getUser()?.uid===uid) return Promise.resolve(this._user);
    this._suspended=false; this._candidateUid=uid; this._authTask=null;
    this._lockAuth(null,!!uid);
    if(!uid)return Promise.resolve(null);
    const epoch=this._epoch;
    const current=()=>this._epoch===epoch && this.auth.currentUser?.uid===uid && !this._suspended;
    this._authTask=(async()=>{
      try {
        const token=await this.a.getIdTokenResult(user);
        if(!current())return null;
        if(token.signInProvider!=='google.com' || token.claims?.email_verified!==true || user.emailVerified!==true)
          throw err('google-required','Use uma conta Google com e-mail verificado.');
        const membership=await this.f.getDocFromServer(this._membershipRef(uid));
        if(!current())return null;
        if(!membership.exists() || membership.data()?.active!==true)throw this._loginDenied();
        this._checking=false; this._ready=true; this._user=user; this._authError=null; this.status='Autenticado e autorizado';
        this._emitAuth();
        // Revoke application access promptly when the server disables this UID.
        // Ignore cached snapshots, which cannot prove membership was revoked.
        this._membershipStop=this.f.onSnapshot(this._membershipRef(uid),{includeMetadataChanges:true},snap=>{
          if(current()&&!snap.metadata.fromCache&&(!snap.exists()||snap.data()?.active!==true))
            this._lockAuth(this._loginDenied());
        },error=>{
          if(current())this._lockAuth(err('authorization-check','Não foi possível confirmar a autorização desta conta: '+(error?.message||'acesso negado')));
        });
        return user;
      } catch(error) {
        if(current())this._lockAuth(error?.code?.startsWith('booklab/')?error:err('authorization-check','Não foi possível confirmar a autorização no servidor. Verifique a conexão e tente novamente.'));
        return null;
      } finally {
        if(this._candidateUid===uid && !this._checking)this._authTask=null;
      }
    })();
    return this._authTask;
  }
  getUser() { return !this._suspended && this._ready && !this._checking ? this._user : null; }
  _context() {
    const uid = this.getUser()?.uid;
    if (!uid || this.auth.currentUser?.uid !== uid) throw err('not-authenticated','Entre com a conta Google antes de acessar o acervo.');
    return {uid,epoch:this._epoch};
  }
  _assert(ctx) {
    if (this._suspended || ctx.epoch !== this._epoch || this.getUser()?.uid !== ctx.uid || this.auth.currentUser?.uid !== ctx.uid) throw err('auth-changed','A conta mudou durante a operação. O acervo da sessão anterior não foi exibido nem substituído.');
  }
  async signIn() {
    const provider = new this.a.GoogleAuthProvider(); provider.setCustomParameters({prompt:'select_account'});
    const credential = await this.a.signInWithPopup(this.auth,provider);
    const user=await this._receiveAuth(credential.user,{force:!this.getUser()});
    if(!user || this.getUser()?.uid!==credential.user.uid)throw this._authError || err('auth-changed','A conta mudou durante o login.');
    return user;
  }
  async signOut() {
    this._suspended=true; this._candidateUid=null; this._authTask=null;
    this._lockAuth();
    try { await this.a.signOut(this.auth); }
    catch (error) {
      this._suspended=false;
      await this._receiveAuth(this.auth.currentUser,{force:true});
      throw error;
    }
  }
  _manifestRef(uid) { return this.f.doc(this.db,'users',uid,'booklab','state'); }
  _versionRef(uid,versionId) { return this.f.doc(this.db,'users',uid,'booklab','state','versions',versionId); }
  _chunkRef(uid,versionId,i) { return this.f.doc(this.db,'users',uid,'booklab','state','versions',versionId,'chunks',chunkId(i)); }
  async _readManifest(ctx) {
    this._assert(ctx); const snap = await this.f.getDocFromServer(this._manifestRef(ctx.uid)); this._assert(ctx);
    return snap.exists() ? manifestInfo(snap.data()) : null;
  }
  async getRemoteManifest() { return this._readManifest(this._context()); }
  /** Observe only the authorized account's small server manifest, not its chunks. */
  watchManifest(onChange,onError=()=>{}) {
    const ctx=this._context();
    return this.f.onSnapshot(this._manifestRef(ctx.uid),{includeMetadataChanges:true},snap=>{
      if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
      try{this._assert(ctx);onChange(snap.exists()?manifestInfo(snap.data()):null);}
      catch(error){if(error?.code!=='booklab/auth-changed')onError(error);}
    },error=>{try{this._assert(ctx);onError(error);}catch{/* authorization changed */}});
  }

  async pull() {
    const ctx = this._context(); const manifest = await this._readManifest(ctx);
    if (!manifest) return null;
    const versionSnap = await this.f.getDocFromServer(this._versionRef(ctx.uid,manifest.versionId)); this._assert(ctx);
    if (!versionSnap.exists()) throw err('incomplete-snapshot','A versão remota referenciada não está disponível.');
    const version = versionSnap.data(); validateSnapshotMetadata(version);
    if (version.state !== 'ready' || version.versionId !== manifest.versionId || version.revision !== manifest.revision || version.hash !== manifest.hash || version.chunkCount !== manifest.chunkCount || version.writtenChunks !== manifest.chunkCount || version.packedLength !== manifest.packedLength || version.byteLength !== manifest.byteLength || version.encoding !== manifest.encoding || version.bookCount !== manifest.bookCount || version.photoCount !== manifest.photoCount) throw err('incomplete-snapshot','O manifesto remoto não coincide com a versão armazenada.');
    const chunks = [];
    for (let start=0;start<manifest.chunkCount;start+=BATCH_SIZE) {
      this._assert(ctx);
      const indexes = Array.from({length:Math.min(BATCH_SIZE,manifest.chunkCount-start)},(_,i)=>start+i);
      const docs = await Promise.all(indexes.map(i=>this.f.getDocFromServer(this._chunkRef(ctx.uid,manifest.versionId,i)))); this._assert(ctx);
      for(let j=0;j<docs.length;j++) {
        const snap = docs[j]; const i = indexes[j];
        if (!snap.exists()) throw err('incomplete-snapshot',`Parte ${i+1} ausente na versão remota.`);
        const d=snap.data(); const payload=d.payload?.toUint8Array?.();
        if (d.i !== i || !(payload instanceof Uint8Array) || payload.length !== d.bytes) throw err('incomplete-snapshot',`Parte ${i+1} inválida na versão remota.`);
        chunks.push(payload);
      }
    }
    const catalog=await unpackCatalog(chunks,manifest); this._assert(ctx);
    return {...catalog,cloudRevision:manifest.revision,cloudVersionId:manifest.versionId};
  }

  /** Explicitly publish an immutable private snapshot; pointer changes atomically only after all chunks exist. */
  async push(input,{expectedRevision} = {}) {
    if (expectedRevision === null) expectedRevision = 0;
    if (!validInt(expectedRevision,0,Number.MAX_SAFE_INTEGER-1)) throw err('revision-required','A revisão remota deve ser conferida antes de enviar o acervo.');
    if (this._pushing) throw err('sync-in-progress','Uma sincronização já está em andamento.');
    const ctx = this._context(); this._pushing=true;
    try {
      const remote=await this._readManifest(ctx); equalRevision(remote?.revision||0,expectedRevision);
      const {chunks,metadata}=await packCatalog(input); this._assert(ctx);
      if (remote?.hash===metadata.hash) return remote; // exact same snapshot; no duplicate writes
      if (!metadata.bookCount && (remote?.bookCount||0)>0) throw err('empty-catalog','Não é permitido substituir um catálogo remoto preenchido por um catálogo vazio.');
      const versionId='v'+ (crypto.randomUUID ? crypto.randomUUID() : bytesHex(crypto.getRandomValues(new Uint8Array(16))));
      const versionRef=this._versionRef(ctx.uid,versionId), manifestRef=this._manifestRef(ctx.uid);
      const versionMeta={...metadata,versionId};
      await this.f.setDoc(versionRef,{...versionMeta,state:'staging',writtenChunks:0,createdAt:this.f.serverTimestamp()}); this._assert(ctx);
      for(let start=0;start<chunks.length;start+=BATCH_SIZE) {
        this._assert(ctx); const batch=this.f.writeBatch(this.db);
        const end=Math.min(start+BATCH_SIZE,chunks.length);
        for(let i=start;i<end;i++) batch.set(this._chunkRef(ctx.uid,versionId,i),{i,bytes:chunks[i].length,payload:this.f.Bytes.fromUint8Array(chunks[i])});
        // Rules require a contiguous, atomic increment alongside all chunk writes.
        batch.update(versionRef,{writtenChunks:end});
        await batch.commit(); this._assert(ctx);
      }
      const revision=expectedRevision+1;
      await this.f.runTransaction(this.db,async tx=>{
        this._assert(ctx);
        const old=await tx.get(manifestRef), staged=await tx.get(versionRef); this._assert(ctx);
        const actual=old.exists()?manifestInfo(old.data()).revision:0; equalRevision(actual,expectedRevision);
        if(!staged.exists()||staged.data().state!=='staging'||staged.data().hash!==metadata.hash || staged.data().writtenChunks!==metadata.chunkCount)throw err('incomplete-snapshot','A versão preparada foi alterada ou está incompleta. Nenhum catálogo remoto foi substituído.');
        tx.update(versionRef,{state:'ready',revision,completedAt:this.f.serverTimestamp()});
        tx.set(manifestRef,{...versionMeta,revision,updatedAt:this.f.serverTimestamp()});
      });
      this._assert(ctx);
      // Return our own committed version, not a later writer's manifest if another tab immediately advanced it.
      // The transaction already committed. A second GET may fail on a network
      // interruption; don't incorrectly report a completed upload as a failure.
      this._assert(ctx);
      return {...versionMeta,revision,updatedAt:null};
    } finally { this._pushing=false; }
  }
}

let cloudPromise;
/** Load the official modular SDK from its pinned CDN URL only when the app initializes auth. */
export function initializeCloud() {
  if (cloudPromise) return cloudPromise;
  cloudPromise=(async()=>{
    let configModule;
    try { configModule=await import('./firebase-config.js'); }
    catch(_) { throw err('config-missing','Configuração Firebase não encontrada. O acervo permanece bloqueado até a autenticação ser configurada.'); }
    const config=configModule.firebaseConfig || configModule.default;
    if (!isObject(config) || !['apiKey','authDomain','projectId','appId'].every(k=>typeof config[k]==='string' && config[k].trim() && !/^(SEU|YOUR|<|\.{3}|REPLACE)/i.test(config[k]))) throw err('config-invalid','A configuração Firebase está incompleta.');
    const version=configModule.firebaseSdkVersion || SDK_VERSION;
    if(!/^\d+\.\d+\.\d+$/.test(version))throw err('config-invalid','Versão do SDK Firebase inválida.');
    const cdn=`https://www.gstatic.com/firebasejs/${version}`;
    const [appSDK,authSDK,firestoreSDK]=await Promise.all([import(`${cdn}/firebase-app.js`),import(`${cdn}/firebase-auth.js`),import(`${cdn}/firebase-firestore.js`)]);
    const app=appSDK.getApps().find(a=>a.name==='BookLab') || appSDK.initializeApp(config,'BookLab');
    const auth=authSDK.getAuth(app); auth.useDeviceLanguage();
    // GitHub Pages is a non-Firebase hosting origin; use popup instead of a redirect
    // that can fail with partitioned third-party storage. Persist the Google session locally.
    await authSDK.setPersistence(auth,authSDK.browserLocalPersistence);
    // No persistent Firestore cache: user-scoped BookStore handles device storage, and all cloud reads are from server.
    return new CloudClient(app,auth,firestoreSDK.getFirestore(app),authSDK,firestoreSDK);
  })().catch(error=>{cloudPromise=null;throw error;});
  return cloudPromise;
}

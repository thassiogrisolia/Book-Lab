/** Cover discovery for a private, user-initiated library. No photographs are transmitted. */
import { normalizeISBN } from './data.js?v=0.7.0';

const text = x => x == null ? '' : String(x).trim();
const norm = x => text(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const array = x => Array.isArray(x)?x:x==null||x===''?[]:[x];
const unique = a => [...new Set(a.filter(Boolean))];
export function containsEmail(value){return /[^\s@]+(?:@|%40)[^\s@.]+(?:\.[^\s@.]+)+/i.test(text(value));}
export const bibliographicText=value=>containsEmail(value)?'':text(value);
const safeKeyPart=value=>containsEmail(value)?'':value;
const canonicalISBN = x => !containsEmail(x)&&normalizeISBN(x).valid ? normalizeISBN(x).isbn13 : '';
export const COVER_ENGINE=2;
export const recognizedISBN=canonicalISBN;
export function coverURL(value) {
  try {const u=new URL(text(value));if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||/^(?:\d+\.|localhost\b|127\.|169\.254\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i.test(u.hostname)||/\.(?:local|internal|lan)$/i.test(u.hostname))return '';return u.href;}catch{return '';}
}
function titleOf(b){return bibliographicText(b?.work?.title||b?.titulo);}
function authorsOf(b){return array(b?.work?.authors||b?.autor_ou_credito).map(bibliographicText).filter(Boolean);}
export function knownISBN(book) {
  const all=unique([book?.edition?.isbn13,book?.edition?.isbn10,book?.edition?.isbnReference,book?.isbn_referencia].map(canonicalISBN));
  return all.length===1?all[0]:'';
}
const candidateISBNFor=book=>canonicalISBN(book?.candidate?.isbn||book?.provenance?.visual?.candidateImageISBN||book?.isbn_candidato);
const yearOf = v => text(v).match(/\b(?:18|19|20)\d{2}\b/)?.[0]||'';
const titleMatch = (a,b) => {
  const x=norm(a),y=norm(b);if(!x||!y)return 0;if(x===y)return 1;
  const short=x.length<y.length?x:y,long=x.length<y.length?y:x;
  if(short.length>=12&&short.split(' ').length>=3&&long.startsWith(short+' '))return .94;
  const aa=new Set(x.split(' ')),bb=new Set(y.split(' ')),same=[...aa].filter(v=>bb.has(v)).length;
  return same/Math.max(aa.size,bb.size);
};
const company=x=>norm(x).replace(/\b(?:editora|editorial|edicoes|publishing|publisher|ltda|sa|inc)\b/g,'').replace(/\s+/g,' ').trim();
function authorsMatch(a,b){const aa=array(a).map(norm).filter(Boolean),bb=array(b).map(norm).filter(Boolean);return aa.some(x=>bb.some(y=>x===y||y.length>4&&x.includes(y)||x.length>4&&y.includes(x)||titleMatch(x,y)>=.8));}
function isbnConflict(book) {
  return array(book?.provenance?.conflicts).some(x=>/isbn|publisher|language|volume|title/i.test(text(x?.field))&&!array(book?.workflow?.resolvedConflictKeys).includes(JSON.stringify([x?.field,x?.original,x?.newValue,x?.options,x?.note])));
}
function languagesMatch(value,langs){
  const s=norm(value);if(!s||s.includes('provavel')||!array(langs).length)return null;
  const tags=s.includes('portugues')?['por','pt','portuguese','portugues']:s.includes('ingles')?['eng','en','english','ingles']:s.includes('espanhol')?['spa','es','spanish','espanhol']:s.includes('frances')?['fre','fra','fr','french','frances']:null;
  return tags?array(langs).map(norm).some(x=>tags.includes(x)):null;
}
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
export function scoreCover(book,candidate) {
  const expected=knownISBN(book),ids=unique(array(candidate?.isbns).map(canonicalISBN));
  const exact=!!expected&&ids.includes(expected),different=!!expected&&ids.length>0&&!exact,referenceISBN=candidateISBNFor(book),researchISBN=!!referenceISBN&&ids.includes(referenceISBN)&&!exact;
  const title=titleMatch(titleOf(book),candidate?.title),author=authorsMatch(authorsOf(book),candidate?.authors);
  const pub=company(book?.edition?.publisher),pubs=array(candidate?.publishers).map(company).filter(Boolean);
  const publisher=!!pub&&pubs.some(x=>x===pub||x.length>3&&pub.includes(x)||pub.length>3&&x.includes(pub));
  const publisherConflict=!!pub&&pubs.length>0&&!publisher;
  const year=yearOf(book?.edition?.year),years=unique(array(candidate?.years).map(yearOf)),yearMatch=!!year&&years.includes(year);
  const yearConflict=!!year&&years.length>0&&!yearMatch;
  const language=languagesMatch(book?.work?.language,candidate?.languages);
  const volumeValue=x=>{const n=norm(x).match(/(?:^|\b)(?:vol(?:ume)?|n(?:umero)?|tomo|parte|book)\s*0*(\d+)\b/);return n?Number(n[1]):null;};
  const explicitVolume=norm(book?.work?.volume),expectedVolume=/^\d+$/.test(explicitVolume)?Number(explicitVolume):volumeValue(book?.work?.volume)||volumeValue(titleOf(book)),candidateVolume=volumeValue(candidate?.title);
  const volumeConflict=expectedVolume!==null&&candidateVolume!==null&&expectedVolume!==candidateVolume;
  const blocking=different||publisherConflict||yearConflict||language===false||volumeConflict||isbnConflict(book)||candidate?.rejected===true;
  const evidence=[];
  if(exact)evidence.push('ISBN do exemplar coincide');if(researchISBN)evidence.push('ISBN candidato da pesquisa anterior (não homologado)');if(title>=.9)evidence.push('Título compatível');if(author)evidence.push('Autoria compatível');if(publisher)evidence.push('Editora compatível');if(yearMatch)evidence.push('Ano compatível');
  if(different)evidence.push('ISBN diferente');if(publisherConflict)evidence.push('Editora divergente');if(yearConflict)evidence.push('Ano divergente');if(language===false)evidence.push('Idioma divergente');if(isbnConflict(book))evidence.push('Conflito bibliográfico pendente');if(volumeConflict)evidence.push('Volume divergente');if(candidate?.imageKeyedByISBN&&exact)evidence.push('Imagem retornada por consulta direta ao ISBN');
  const visual=Number(candidate?.visualSimilarity)||0;if(visual>.85)evidence.push('Semelhança visual local');
  const titleConsistent=!titleOf(book)||!text(candidate?.title)||title>=.65;
  const trusted=!!candidate?.editionSpecific&&!blocking&&exact&&titleConsistent&&(candidate?.imageKeyedByISBN===true||title>=.85&&(author||publisher||title>=.97||candidate?.source==='Pesquisa anterior'));
  // A title alone, a work-level image or a researched/candidate ISBN is never sufficient.
  const visualStrong=!blocking&&visual>=.965&&title>=.80&&(author||publisher||title>=.97)&&(!expectedVolume||candidateVolume===expectedVolume||exact||visual>=.985);
  const score=(exact?55:0)+(researchISBN?17:0)+(candidate?.imageKeyedByISBN&&exact?9:0)+title*22+(author?10:0)+(publisher?8:0)+(yearMatch?5:0)+visual*18-(different?65:0)-(publisherConflict?22:0)-(yearConflict?12:0)-(language===false?25:0)-(isbnConflict(book)?18:0)-(candidate?.editionSpecific?0:12)-(volumeConflict?60:0);
  return {...candidate,score:Math.round(score),titleSimilarity:title,exactISBN:exact,researchISBN,blocking,autoEligible:trusted||visualStrong,evidence};
}
function dedupe(rows){const map=new Map();for(const row of rows){const url=coverURL(row?.url);if(!url)continue;const prev=map.get(url);if(!prev||prev.score<row.score)map.set(url,{...row,url});}return [...map.values()].sort((a,b)=>b.score-a.score);}
export function rankCovers(book,rows) {return dedupe(rows.map(c=>scoreCover(book,c))).filter(c=>c.exactISBN||c.researchISBN||c.titleSimilarity>=.38&&c.score>=0||c.source==='Pesquisa anterior');}
export function chooseAutomatic(book,rows) {
  const ranked=rankCovers(book,rows),top=ranked.find(x=>x.autoEligible);if(!top)return null;
  // Different covers for the same exact ISBN may be different printings/art: leave ambiguity to the owner
  const ambiguous=ranked.some(x=>x.url!==top.url&&x.autoEligible&&x.exactISBN===top.exactISBN&&Math.abs(x.score-top.score)<=5&&!x.sameArtworkAsTop);
  if(ambiguous&&!(top.visualSimilarity>=.965&&ranked.filter(x=>x.url!==top.url&&x.autoEligible&&!x.sameArtworkAsTop).every(x=>(x.visualSimilarity||0)<.9)))return null;
  return top;
}
export function priorCover(book) {
  const media=book?.media||{},v=book?.provenance?.visual||{};
  const url=coverURL(media.candidateImage||book?.candidate?.image||book?.imagem_candidata);
  if(!url)return null;
  const state=norm(v.state||media.coverStatus);
  const rejected=state.includes('divergent')||state.includes('rejeitad');
  const explicit=canonicalISBN(v.candidateImageISBN),urlISBN=unique((new URL(url).pathname.match(/(?:978|979)\d{10}/g)||[]).map(canonicalISBN));
  const isbn=explicit|| (urlISBN.length===1?urlISBN[0]:'');
  // Candidate ISBN metadata and the actual image's ISBN are different concepts.
  return {url,source:'Pesquisa anterior',page:coverURL(media.candidatePage||book?.candidate?.page||book?.pagina_imagem_candidata),title:text(book?.candidate?.title)||titleOf(book),authors:array(book?.candidate?.authors).length?array(book.candidate.authors):authorsOf(book),isbns:isbn?[isbn]:[],publishers:[],years:[],languages:[],editionSpecific:!!isbn&&(norm(v.urlValidation)==='imagem visualizada'||(urlISBN.length===1&&urlISBN[0]===isbn&&isbn===knownISBN(book)&&!!coverURL(media.candidatePage||book?.candidate?.page))),rejected};
}
const quote=x=>'"'+text(x).replace(/[\\"]/g,' ').slice(0,180)+'"';
/** Clean only transient cover-research fields; never change confirmed covers or book metadata. */
export function auditCoverSearch(book){
  const old=book?.media?.coverSearch;if(!old||typeof old!=='object')return book;
  if(containsEmail(old.key)){const media={...book.media};delete media.coverSearch;return {...book,media};}
  let changed=false;const next={...old};
  for(const key of ['query','term','searchTerm','input','queryText','searchQuery'])if(containsEmail(next[key])){delete next[key];changed=true;}
  if(Array.isArray(next.candidates)){const safe=next.candidates.filter(row=>!containsEmail(row?.title)&&!array(row?.authors).some(containsEmail)&&!containsEmail(row?.url));if(safe.length!==next.candidates.length){next.candidates=safe;changed=true;}}
  if(Array.isArray(next.sourceErrors)){const safe=next.sourceErrors.filter(value=>!containsEmail(value));if(safe.length!==next.sourceErrors.length){next.sourceErrors=safe;changed=true;}}
  return changed?{...book,media:{...book.media,coverSearch:next}}:book;
}
export function lookupKey(book){return JSON.stringify([knownISBN(book),titleOf(book),authorsOf(book),safeKeyPart(book?.edition?.publisher),safeKeyPart(book?.edition?.year),safeKeyPart(book?.work?.language),safeKeyPart(book?.work?.volume)]);}
function query(book,alsoTitle=false) {
  const isbn=knownISBN(book),candidate=canonicalISBN(book?.provenance?.visual?.candidateImageISBN||book?.candidate?.isbn);
  const title=titleOf(book),author=authorsOf(book)[0];
  const words=title?('title:'+quote(title)+(author?' AND author:'+quote(author):'')):'';
  if(isbn)return 'isbn:'+isbn+(alsoTitle&&words?' OR ('+words+')':'');
  if(candidate&&words)return '(isbn:'+candidate+' OR ('+words+'))';
  return words;
}
export function batchURL(books,{alsoTitle=false}={}) {
  const q=unique(books.map(b=>query(b,alsoTitle))).map(x=>'('+x+')').join(' OR ');
  if(!q)return '';
  const params=new URLSearchParams({q,lang:'pt',limit:String(Math.min(50,Math.max(12,books.length*8))),fields:'key,title,author_name,cover_i,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publisher,editions.publish_date,editions.publish_year,editions.language'});
  return 'https://openlibrary.org/search.json?'+params;
}
export function openLibraryRows(payload) {
  const rows=[];
  for(const work of array(payload?.docs)){
    const authors=array(work.author_name),editions=array(work.editions?.docs);
    for(const ed of editions){
      const id=text(ed.key).match(/OL\d+M$/i)?.[0],cover=Number(ed.cover_i)||0;
      if(!id&&!cover)continue;
      rows.push({url:cover?'https://covers.openlibrary.org/b/id/'+cover+'-M.jpg?default=false':'https://covers.openlibrary.org/b/olid/'+id+'-M.jpg?default=false',source:'Open Library',page:id?'https://openlibrary.org/books/'+id:'',title:text(ed.title||work.title),authors,isbns:array(ed.isbn),publishers:array(ed.publisher),years:[...array(ed.publish_year),...array(ed.publish_date)],languages:array(ed.language),editionSpecific:true,coverKnown:cover>0});
    }
    // A work cover may represent another translation, edition or volume. Manual only.
    if(Number(work.cover_i)>0)rows.push({url:'https://covers.openlibrary.org/b/id/'+Number(work.cover_i)+'-M.jpg?default=false',source:'Open Library · obra',page:/^\/works\/OL\d+W$/i.test(text(work.key))?'https://openlibrary.org'+work.key:'',title:text(work.title),authors,isbns:[],publishers:[],years:[],languages:[],editionSpecific:false,coverKnown:true});
  }
  return rows;
}
export function exactEditionRow(data,book) {
  const id=text(data?.key).match(/OL\d+M$/i)?.[0],cover=array(data?.covers).find(x=>Number(x)>0);
  if(!cover&&!id)return null;
  return {url:cover?'https://covers.openlibrary.org/b/id/'+Number(cover)+'-M.jpg?default=false':'https://covers.openlibrary.org/b/olid/'+id+'-M.jpg?default=false',source:'Open Library',page:id?'https://openlibrary.org/books/'+id:'',title:text(data.title),authors:[],isbns:[...array(data.isbn_10),...array(data.isbn_13)],publishers:array(data.publishers),years:array(data.publish_date),languages:array(data.languages).map(x=>text(x?.key||x).split('/').pop()),editionSpecific:true,coverKnown:!!cover,imageKeyedByISBN:!!array(data.isbn_13).concat(array(data.isbn_10)).map(canonicalISBN).includes(knownISBN(book))};
}
export function brazilRow(data) {
  const url=coverURL(text(data?.cover_url).replace(/^http:\/\//i,'https://'));if(!url)return null;
  return {url,source:'BrasilAPI · '+text(data.provider||'ISBN'),page:'https://brasilapi.com.br/docs#tag/ISBN',title:text(data.title),authors:array(data.authors),isbns:array(data.isbn),publishers:array(data.publisher),years:array(data.year),languages:[],editionSpecific:!!canonicalISBN(data.isbn)};
}
const cache=new Map(),nextRequest=new Map(),cooldowns=new Map();
const hostOf=url=>new URL(url).hostname;
function failure(source,message,limited=false){const e=new Error(source+': '+message);e.source=source;e.rateLimited=limited;return e;}
export async function jsonLookup(url,{signal,fetcher=fetch}={}) {
  if(!url)return {};
  if(signal?.aborted)throw new Error('Busca cancelada.');
  if(cache.has(url))return cache.get(url);
  const source=hostOf(url),now=Date.now(),cooldown=cooldowns.get(source);
  if(cooldown>now)throw failure(source,'temporariamente indisponível',true);
  const start=Math.max(now,nextRequest.get(source)||0);nextRequest.set(source,start+1250);
  if(start>now)await new Promise(r=>setTimeout(r,start-now));if(signal?.aborted)throw new Error('Busca cancelada.');
  const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,15000);
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const response=await fetcher(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'default'});
    if(response.status===429||response.status===403){cooldowns.set(source,Date.now()+120000);throw failure(source,'limite ou acesso indisponível; outras fontes continuam',true);}
    if(response.status===404)return {};
    if(!response.ok)throw failure(source,'resposta '+response.status);
    const data=await response.json();if(cache.size>1500)cache.clear();cache.set(url,data);return data;
  }catch(e){if(!signal?.aborted&&!e.source){cooldowns.set(source,Date.now()+45000);throw failure(source,'rede/CORS indisponível',true);}throw e;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
function safeHTTPS(value){return coverURL(text(value).replace(/^http:\/\//i,'https://'));}
export function openBooksRows(payload){
  const rows=[];for(const [key,value] of Object.entries(payload||{})){
    const isbn=canonicalISBN(key.replace(/^ISBN:/i,''));if(!isbn||!value||typeof value!=='object')continue;
    const url=safeHTTPS(value.cover?.large||value.cover?.medium||value.cover?.small);if(!url)continue;
    const provided=unique([...array(value.identifiers?.isbn_13),...array(value.identifiers?.isbn_10)].map(canonicalISBN));const ids=provided.length?provided:[isbn];
    rows.push({url,source:'Open Library · ISBN',page:safeHTTPS(value.url),title:text(value.title),authors:array(value.authors).map(a=>text(a?.name||a)),isbns:ids,publishers:array(value.publishers).map(a=>text(a?.name||a)),years:array(value.publish_date),languages:[],editionSpecific:true,imageKeyedByISBN:ids.includes(isbn),coverKnown:true});
  }return rows;
}
export function googleRows(payload){
  return array(payload?.items).flatMap(item=>{
    const v=item?.volumeInfo||{},url=safeHTTPS(v.imageLinks?.thumbnail||v.imageLinks?.smallThumbnail);if(!url)return [];
    const isbns=unique(array(v.industryIdentifiers).map(x=>canonicalISBN(x?.identifier)));
    return [{url,source:'Google Books',page:safeHTTPS(v.infoLink),title:text(v.title),authors:array(v.authors),isbns,publishers:array(v.publisher),years:array(v.publishedDate),languages:array(v.language),editionSpecific:isbns.length>0,coverKnown:true}];
  });
}
export function googleIsbnRows(payload){
  const rows=[];for(const [key,entry] of Object.entries(payload||{})){
    const isbn=canonicalISBN(key.replace(/^ISBN:/i,'')),reported=canonicalISBN(text(entry?.bib_key).replace(/^ISBN:/i,'')),url=safeHTTPS(entry?.thumbnail_url);
    if(!isbn||isbn!==reported||!url||!/(^|\.)(google|googleusercontent|gstatic)\.com$/i.test(new URL(url).hostname))continue;
    rows.push({url,source:'Google Books · ISBN',page:safeHTTPS(entry.info_url),title:'',authors:[],isbns:[isbn],publishers:[],years:[],languages:[],editionSpecific:true,imageKeyedByISBN:true,coverKnown:true});
  }return rows;
}
// The official keyless ISBN endpoint returns JSONP. Its untrusted script runs in
// an opaque-origin sandbox, never in the authenticated Book Lab document.
let dynamicRetry=0;
async function googleIsbnLookup(isbns,{signal}={}){
  if(!isbns.length||typeof document==='undefined')return [];
  if(Date.now()<dynamicRetry)throw failure('Google Books ISBN','temporariamente indisponível',true);
  const nonce=globalThis.crypto?.randomUUID?.()||String(Math.random()),endpoint='https://books.google.com/books?'+new URLSearchParams({bibkeys:isbns.map(i=>'ISBN:'+i).join(','),jscmd:'viewapi',callback:'booklabCoverReply'});
  return new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
    let timer;const clean=()=>{clearTimeout(timer);window.removeEventListener('message',receive);signal?.removeEventListener('abort',abort);frame.remove();};
    const abort=()=>{clean();reject(new Error('Busca cancelada.'));};
    function receive(event){if(event.source!==frame.contentWindow||event.data?.nonce!==nonce)return;clean();if(event.data.error){dynamicRetry=Date.now()+60000;reject(failure('Google Books ISBN','consulta indisponível'));}else resolve(googleIsbnRows(event.data.payload));}
    window.addEventListener('message',receive);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
    timer=setTimeout(()=>{clean();dynamicRetry=Date.now()+60000;reject(failure('Google Books ISBN','tempo de resposta excedido'));},12000);
    const script='function booklabCoverReply(payload){parent.postMessage({nonce:'+JSON.stringify(nonce)+',payload:payload},"*")}';
    frame.srcdoc='<!doctype html><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos; https://books.google.com; base-uri &apos;none&apos;; form-action &apos;none&apos;"><script>'+script+'<\/script><script src="'+endpoint.replace(/&/g,'&amp;')+'" onerror="parent.postMessage({nonce:\u0027'+nonce+'\u0027,error:true},\u0027*\u0027)"><\/script>';
    document.body.append(frame);
  });
}
const isbnSet=books=>unique(books.flatMap(b=>[knownISBN(b),candidateISBNFor(b)]));
async function collect(fn,rows,errors,signal){if(signal?.aborted)return;try{const value=await fn();if(value)rows.push(...array(value));}catch(e){if(!signal?.aborted)errors.push(e.message||'Fonte indisponível');}}
export async function batchLookup(books,options={}) {const url=batchURL(books);return url?openLibraryRows(await jsonLookup(url,options)):[];}
export async function exactBatchLookup(books,options={}){
  const rows=[],errors=[],ids=isbnSet(books);if(!ids.length)return {rows,errors};
  for(let i=0;i<ids.length;i+=20){
    const group=ids.slice(i,i+20);options.onProgress?.(Math.min(i+20,ids.length),ids.length);
    if(options.signal?.aborted)break;
    await Promise.all([collect(async()=>openBooksRows(await jsonLookup('https://openlibrary.org/api/books?'+new URLSearchParams({bibkeys:group.map(x=>'ISBN:'+x).join(','),format:'json',jscmd:'data'}),options)),rows,errors,options.signal),collect(()=>googleIsbnLookup(group,options),rows,errors,options.signal)]);
  }return {rows,errors};
}
export async function brazilLookup(book,options={}){
  const isbn=knownISBN(book)||candidateISBNFor(book);if(!/^978(?:85|65)/.test(isbn))return null;
  let lastError;for(const provider of ['mercado-editorial','google-books','open-library','cbl']){
    if(options.signal?.aborted)break;
    try{const data=await jsonLookup('https://brasilapi.com.br/api/isbn/v1/'+isbn+'?providers='+provider,options);const row=brazilRow(data);if(row){row.imageKeyedByISBN=canonicalISBN(data.isbn)===isbn;return row;}}catch(e){lastError=e;if(e.rateLimited)break;}
  }if(lastError)throw lastError;return null;
}
export function setGoogleBooksKey(value){const key=text(value);if(key&&!/^[A-Za-z0-9_-]{20,80}$/.test(key))throw new Error('Formato de chave inválido.');if(key)sessionStorage.setItem('booklab-google-books-key',key);else sessionStorage.removeItem('booklab-google-books-key');cooldowns.delete('www.googleapis.com');}
export function googleQuery(book,byISBN=false){
  const isbn=knownISBN(book),candidate=canonicalISBN(book?.candidate?.isbn||book?.provenance?.visual?.candidateImageISBN),title=titleOf(book),author=authorsOf(book)[0];
  if(byISBN&&(isbn||candidate))return 'isbn:'+(isbn||candidate);
  return [title?'intitle:'+quote(title):'',author?'inauthor:'+quote(author):''].filter(Boolean).join(' ');
}
export async function googleLookup(book,options={},byISBN=false){
  const q=googleQuery(book,byISBN);if(!q)return [];
  const params=new URLSearchParams({q,maxResults:'12',printType:'books',projection:'full',fields:'items(id,volumeInfo(title,authors,publisher,publishedDate,language,industryIdentifiers,imageLinks,infoLink))'});
  try{const key=sessionStorage.getItem('booklab-google-books-key');if(/^[A-Za-z0-9_-]{20,80}$/.test(key||''))params.set('key',key);}catch{}
  return googleRows(await jsonLookup('https://www.googleapis.com/books/v1/volumes?'+params,options));
}
export async function singleLookup(book,options={}) {
  const rows=[],errors=[],isbn=knownISBN(book);
  if(isbn&&!options.skipDirect)await collect(async()=>exactEditionRow(await jsonLookup('https://openlibrary.org/isbn/'+isbn+'.json',options),book),rows,errors,options.signal);
  if(/^978(?:85|65)/.test(isbn||candidateISBNFor(book)))await collect(()=>brazilLookup(book,options),rows,errors,options.signal);
  // Independent catalogues are allowed to fail independently.
  await Promise.all([
    collect(async()=>{const url=batchURL([book],{alsoTitle:true});return url?openLibraryRows(await jsonLookup(url,options)):[];},rows,errors,options.signal),
    collect(()=>googleLookup(book,options,!!(isbn||canonicalISBN(book?.candidate?.isbn))),rows,errors,options.signal)
  ]);
  if(isbn&&!rows.some(r=>array(r.isbns).map(canonicalISBN).includes(isbn))&&!options.signal?.aborted)await collect(()=>googleLookup(book,options,false),rows,errors,options.signal);
  return {rows,errors};
}
function loadImage(src,{remote=false,timeout=4500}={}){return new Promise((resolve,reject)=>{const image=new Image();image.referrerPolicy='no-referrer';if(remote){image.crossOrigin='anonymous';}
  let timer=setTimeout(()=>{image.onload=image.onerror=null;reject(new Error('Imagem indisponível.'));},timeout);image.onload=()=>{clearTimeout(timer);resolve(image)};image.onerror=()=>{clearTimeout(timer);reject(new Error('Imagem indisponível.'))};image.src=src;});}
function sample(image,rotation=0,scale=1,aspect=.68,offsetX=0,offsetY=0){
  const canvas=document.createElement('canvas');canvas.width=9;canvas.height=12;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas indisponível');
  const w=image.naturalWidth,h=image.naturalHeight,rotated=rotation%180!==0,ratio=rotated?1/aspect:aspect;
  let cw=w,ch=w/ratio;if(ch>h){ch=h;cw=h*ratio;}cw*=scale;ch*=scale;
  ctx.translate(4.5,6);ctx.rotate(rotation*Math.PI/180);
  const sx=Math.max(0,Math.min(w-cw,(w-cw)/2+offsetX*cw)),sy=Math.max(0,Math.min(h-ch,(h-ch)/2+offsetY*ch));
  ctx.drawImage(image,sx,sy,cw,ch,rotated?-6:-4.5,rotated?-4.5:-6,rotated?12:9,rotated?9:12);
  const {data}=ctx.getImageData(0,0,9,12),bits=[],colors=[];let variance=0;
  const lum=i=>data[i]*.299+data[i+1]*.587+data[i+2]*.114;
  for(let y=0;y<12;y++)for(let x=0;x<8;x++){const i=(y*9+x)*4,v=lum(i),next=lum(i+4);bits.push(v>next?1:0);variance+=Math.abs(v-next);}
  for(let i=0;i<data.length;i+=4)colors.push([data[i],data[i+1],data[i+2]]);
  return {bits,colors,variance:variance/bits.length};
}
export function visualSimilarity(a,b){
  if(!a||!b||a.bits.length!==b.bits.length||a.variance<13||b.variance<13)return 0;
  const hash=1-a.bits.reduce((n,x,i)=>n+(x!==b.bits[i]?1:0),0)/a.bits.length;
  const color=1-a.colors.reduce((n,x,i)=>n+x.reduce((m,c,j)=>m+Math.abs(c-b.colors[i][j]),0),0)/(a.colors.length*3*255);
  return Math.min(hash,color*.98+.02);
}
export async function comparePhoto(photo,url){
  if(!photo||!coverURL(url)||typeof document==='undefined')return 0;
  try{const [original,target]=await Promise.all([loadImage(photo),loadImage(url,{remote:true})]);if(target.naturalWidth<50||target.naturalHeight<70)return 0;
    const aspect=target.naturalWidth/target.naturalHeight;if(aspect<.35||aspect>1.1)return 0;
    const expected=sample(target,0,1,aspect);let best=0;
    for(const angle of [0,90,180,270])for(const scale of [1,.9,.8,.7,.6,.5])for(const [dx,dy] of [[0,0],[-.12,0],[.12,0],[0,-.12],[0,.12]])best=Math.max(best,visualSimilarity(expected,sample(original,angle,scale,aspect,dx,dy)));
    return best;
  }catch{return 0;} // Cross-origin canvas restrictions are not bypassed.
}
export async function visualRank(book,rows,photo,limit=2){
  const ranked=rankCovers(book,rows);
  if(!photo)return ranked;
  await Promise.all(ranked.filter(x=>!x.blocking&&x.score>=8).slice(0,limit).map(async item=>{item.visualSimilarity=await comparePhoto(photo,item.url);}));
  return rankCovers(book,ranked);
}

// Validate image bytes via the browser before saving a URL as a cover.
export async function validCover(candidate){
  try{const image=await loadImage(candidate.url,{timeout:7000});return image.naturalWidth>=40&&image.naturalHeight>=55&&image.naturalWidth/image.naturalHeight>=.32&&image.naturalWidth/image.naturalHeight<=1.12;}catch{return false;}
}
export async function resolveAutomatic(book,rows,photo='',limit=3){
  let ranked=photo?await visualRank(book,rows,photo,limit):rankCovers(book,rows);
  const eligible=ranked.filter(c=>c.autoEligible).slice(0,5);
  if(!eligible.length)return {ranked,selected:null};
  const verified=await Promise.all(eligible.map(async c=>({c,ok:await validCover(c)})));
  const bad=new Set(verified.filter(x=>!x.ok).map(x=>x.c.url));
  ranked=ranked.filter(c=>!bad.has(c.url));
  const checked=new Set(verified.filter(x=>x.ok).map(x=>x.c.url));
  const checkedRanked=ranked.filter(c=>!c.autoEligible||checked.has(c.url));
  let selected=chooseAutomatic(book,checkedRanked);
  if(!selected){
    const top=checkedRanked.find(c=>c.autoEligible),others=checkedRanked.filter(c=>c.autoEligible&&c!==top&&Math.abs(c.score-top.score)<=5);
    if(top&&others.length&&others.length<=4){try{const a=await loadImage(top.url,{remote:true});const aHash=sample(a,0,1,a.naturalWidth/a.naturalHeight);
      for(const c of others){try{const b=await loadImage(c.url,{remote:true});c.sameArtworkAsTop=visualSimilarity(aHash,sample(b,0,1,b.naturalWidth/b.naturalHeight))>=.97;}catch{}}
      selected=chooseAutomatic(book,checkedRanked);
    }catch{}}
  }
  return {ranked,selected};
}

// OCR returns only candidate bibliographic text. The photograph is kept in
// memory and is never included in any catalogue request.
export function isbnFromOCR(raw){
  const printed=text(raw).replace(/[–—]/g,'-');
  for(const m of printed.matchAll(/(?<!\d)(?:97[89])(?:[ -]*\d){10}(?![ -]*\d)/g)){const isbn=canonicalISBN(m[0]);if(isbn)return isbn;}
  for(const m of printed.matchAll(/ISBN(?:[ -]*10)?[ :\-]*((?:\d[ -]*){9}[\dXx])(?![ -]*\d)/gi)){const isbn=canonicalISBN(m[1]);if(isbn)return isbn;}
  return '';
}
export function titleFromOCR(raw){
  const lines=text(raw).split(/\r?\n/).map(x=>x.replace(/[|_]+/g,' ').trim()).filter(x=>x.length>=3&&x.length<=90&&!containsEmail(x)&&/[a-zÀ-ÿ]{3}/i.test(x)&&!/(?:ISBN|www\.|https?:|copyright|editora |edição |best.?seller|todos os direitos|^\d)/i.test(x));
  if(!lines.length)return '';
  const main=lines[0],second=lines[1];return main.length<6&&second?main+' '+second:main;
}
async function nativeBarcode(file){
  if(!globalThis.BarcodeDetector||!globalThis.createImageBitmap)return '';
  let bitmap;try{
    const supported=await BarcodeDetector.getSupportedFormats();if(!supported.includes('ean_13'))return '';
    bitmap=await createImageBitmap(file);const detector=new BarcodeDetector({formats:['ean_13']});
    for(const item of await detector.detect(bitmap)){const isbn=canonicalISBN(item.rawValue);if(isbn)return isbn;}
  }catch{}finally{bitmap?.close();}return '';
}
// Tesseract.js runs in an opaque-origin iframe, so the OCR dependency cannot
// access the library, account, IndexedDB or localStorage. Only the asset
// hosts needed for the pinned engine and language packs are permitted.
async function localOCR(file,{signal,onProgress}={}){
  const nonce=globalThis.crypto?.randomUUID?.()||String(Math.random());
  const script=function(){
    window.addEventListener('message',async function start(e){
      if(e.source!==parent||!e.data?.nonce||!e.data?.file)return;
      window.removeEventListener('message',start);const nonce=e.data.nonce;
      const tell=(type,payload)=>parent.postMessage({nonce,type,payload},'*');
      let worker=null,bitmap=null;
      try{
        tell('progress','Carregando reconhecimento local (português e inglês)…');
        worker=await Tesseract.createWorker(['por','eng'],1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0_best_int',cacheMethod:'none',logger:x=>{if(x?.status==='recognizing text')tell('progress','Reconhecendo texto da imagem… '+Math.round((x.progress||0)*100)+'%');}});
        bitmap=await createImageBitmap(e.data.file);
        const factor=Math.min(1,1400/Math.max(bitmap.width,bitmap.height)),w=Math.max(1,Math.round(bitmap.width*factor)),h=Math.max(1,Math.round(bitmap.height*factor));
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');let best={text:'',confidence:0,score:0};
        for(const angle of [0,90,270,180]){
          const rotated=angle%180!==0;canvas.width=rotated?h:w;canvas.height=rotated?w:h;
          ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180);ctx.drawImage(bitmap,-w/2,-h/2,w,h);
          const {data}=await worker.recognize(canvas,{rotateAuto:angle===0});
          const score=(Number(data.confidence)||0)+Math.min(20,(data.text?.replace(/\s/g,'').length||0)/4);
          if(score>best.score)best={text:data.text||'',confidence:data.confidence||0,score};
          if(data.confidence>=77&&data.text?.trim().length>=10)break;
        }tell('done',best);
      }catch(e){tell('error','Reconhecimento local indisponível: '+String(e?.message||e).slice(0,180));}
      finally{bitmap?.close();if(worker)await worker.terminate();}
    });
    parent.postMessage({type:'ready'},'*');
  };
  return new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
    let timer,ready=false;const clean=()=>{clearTimeout(timer);window.removeEventListener('message',receive);signal?.removeEventListener('abort',abort);frame.remove();};
    const abort=()=>{clean();reject(new Error('Reconhecimento cancelado.'));};
    function receive(e){if(e.source!==frame.contentWindow)return;if(e.data?.type==='ready'&&!ready){ready=true;frame.contentWindow.postMessage({nonce,file},'*');return;}if(e.data?.nonce!==nonce)return;
      if(e.data.type==='progress'){onProgress?.(text(e.data.payload));return;}
      clean();if(e.data.type==='done')resolve(e.data.payload);else reject(new Error(text(e.data.payload)||'Reconhecimento indisponível.'));}
    window.addEventListener('message',receive);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
    timer=setTimeout(()=>{clean();reject(new Error('O reconhecimento demorou demais. Informe o título ou ISBN.'));},120000);
    frame.srcdoc='<!doctype html><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos; &apos;wasm-unsafe-eval&apos; https://cdn.jsdelivr.net blob:; worker-src blob: https://cdn.jsdelivr.net; connect-src https://cdn.jsdelivr.net https://tessdata.projectnaptha.com blob:; img-src data: blob:; base-uri &apos;none&apos;; form-action &apos;none&apos;"><script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"><\/script><script>('+script.toString()+')();<\/script>';
    document.body.append(frame);
  });
}
export async function recognizeBibliography(file,options={}){
  if(!file||!/^image\/(?:jpeg|png|webp|avif|gif)$/i.test(file.type)||file.size>12*1024*1024)throw new Error('Selecione uma imagem de ficha válida.');
  return localOCR(file,options);
}
export async function recognizeCover(file,options={}){
  if(!file||!/^image\/(?:jpeg|png|webp|avif|gif)$/i.test(file.type)||file.size>12*1024*1024)throw new Error('Escolha uma imagem JPEG, PNG ou WebP de até 12 MB.');
  const isbn=await nativeBarcode(file);if(isbn)return {isbn,title:'',text:'',confidence:100,method:'Código de barras'};
  const result=await localOCR(file,options);return {isbn:isbnFromOCR(result.text),title:titleFromOCR(result.text),text:result.text,confidence:result.confidence,method:'OCR local'};
}

export function selectedCover(candidate,mode='auto'){
  return {url:coverURL(candidate.url),source:text(candidate.source),page:coverURL(candidate.page),mode,isbns:array(candidate.isbns).slice(0,4),title:text(candidate.title),evidence:array(candidate.evidence).slice(0,10),score:Number(candidate.score)||0,visualSimilarity:Number(candidate.visualSimilarity)||0,selectedAt:new Date().toISOString()};
}

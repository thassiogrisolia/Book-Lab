/** Cover discovery for a private, user-initiated library. No photographs are transmitted. */
import { normalizeISBN } from './data.js?v=0.5';

const text = x => x == null ? '' : String(x).trim();
const norm = x => text(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const array = x => Array.isArray(x)?x:x==null||x===''?[]:[x];
const unique = a => [...new Set(a.filter(Boolean))];
const canonicalISBN = x => normalizeISBN(x).valid ? normalizeISBN(x).isbn13 : '';
export function coverURL(value) {
  try {const u=new URL(text(value));if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||/^(?:\d+\.|localhost\b|127\.|169\.254\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i.test(u.hostname)||/\.(?:local|internal|lan)$/i.test(u.hostname))return '';return u.href;}catch{return '';}
}
function titleOf(b){return text(b?.work?.title||b?.titulo);}
function authorsOf(b){return array(b?.work?.authors||b?.autor_ou_credito).map(text).filter(Boolean);}
export function knownISBN(book) {
  const all=unique([book?.edition?.isbn13,book?.edition?.isbn10,book?.edition?.isbnReference,book?.isbn_referencia].map(canonicalISBN));
  return all.length===1?all[0]:'';
}
const yearOf = v => text(v).match(/\b(?:18|19|20)\d{2}\b/)?.[0]||'';
const titleMatch = (a,b) => {
  const x=norm(a),y=norm(b);if(!x||!y)return 0;if(x===y)return 1;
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
export function scoreCover(book,candidate) {
  const expected=knownISBN(book),ids=unique(array(candidate?.isbns).map(canonicalISBN));
  const exact=!!expected&&ids.includes(expected),different=!!expected&&ids.length>0&&!exact;
  const title=titleMatch(titleOf(book),candidate?.title),author=authorsMatch(authorsOf(book),candidate?.authors);
  const pub=company(book?.edition?.publisher),pubs=array(candidate?.publishers).map(company).filter(Boolean);
  const publisher=!!pub&&pubs.some(x=>x===pub||x.length>3&&pub.includes(x)||pub.length>3&&x.includes(pub));
  const publisherConflict=!!pub&&pubs.length>0&&!publisher;
  const year=yearOf(book?.edition?.year),years=unique(array(candidate?.years).map(yearOf)),yearMatch=!!year&&years.includes(year);
  const yearConflict=!!year&&years.length>0&&!yearMatch;
  const language=languagesMatch(book?.work?.language,candidate?.languages);
  const blocking=different||publisherConflict||yearConflict||language===false||isbnConflict(book)||candidate?.rejected===true;
  const evidence=[];
  if(exact)evidence.push('ISBN do exemplar coincide');if(title>=.9)evidence.push('Título compatível');if(author)evidence.push('Autoria compatível');if(publisher)evidence.push('Editora compatível');if(yearMatch)evidence.push('Ano compatível');
  if(different)evidence.push('ISBN diferente');if(publisherConflict)evidence.push('Editora divergente');if(yearConflict)evidence.push('Ano divergente');if(language===false)evidence.push('Idioma divergente');if(isbnConflict(book))evidence.push('Conflito bibliográfico pendente');
  const visual=Number(candidate?.visualSimilarity)||0;if(visual>.85)evidence.push('Semelhança visual local');
  const trusted=!!candidate?.editionSpecific && !blocking && exact && title>=.85 && (author||publisher||title>=.97||candidate?.source==='Pesquisa anterior');
  // A title alone, a work-level image or a researched/candidate ISBN is never sufficient.
  const visualStrong=(!!candidate?.editionSpecific||candidate?.source==='Pesquisa anterior')&&!blocking&&visual>=.965&&title>=.98&&author&&(publisher||yearMatch||candidate?.source==='Pesquisa anterior');
  const score=(exact?55:0)+title*22+(author?10:0)+(publisher?8:0)+(yearMatch?5:0)+visual*18-(different?65:0)-(publisherConflict?22:0)-(yearConflict?12:0)-(language===false?25:0)-(isbnConflict(book)?18:0)-(candidate?.editionSpecific?0:12);
  return {...candidate,score:Math.round(score),titleSimilarity:title,exactISBN:exact,blocking,autoEligible:trusted||visualStrong,evidence};
}
function dedupe(rows){const map=new Map();for(const row of rows){const url=coverURL(row?.url);if(!url)continue;const prev=map.get(url);if(!prev||prev.score<row.score)map.set(url,{...row,url});}return [...map.values()].sort((a,b)=>b.score-a.score);}
export function rankCovers(book,rows) {return dedupe(rows.map(c=>scoreCover(book,c))).filter(c=>c.exactISBN||c.titleSimilarity>=.50&&c.score>=8||c.source==='Pesquisa anterior');}
export function chooseAutomatic(book,rows) {
  const ranked=rankCovers(book,rows),top=ranked.find(x=>x.autoEligible);if(!top)return null;
  // Different covers for the same exact ISBN may be different printings/art: leave ambiguity to the owner
  const ambiguous=ranked.some(x=>x.url!==top.url&&x.autoEligible&&x.exactISBN===top.exactISBN&&Math.abs(x.score-top.score)<=5);
  if(ambiguous&&!(top.visualSimilarity>=.94&&ranked.filter(x=>x.url!==top.url&&x.autoEligible).every(x=>(x.visualSimilarity||0)<.9)))return null;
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
  return {url,source:'Pesquisa anterior',page:coverURL(media.candidatePage||book?.candidate?.page||book?.pagina_imagem_candidata),title:titleOf(book),authors:authorsOf(book),isbns:isbn?[isbn]:[],publishers:[],years:[],languages:[],editionSpecific:!!isbn&&(norm(v.urlValidation)==='imagem visualizada'||(urlISBN.length===1&&urlISBN[0]===isbn&&isbn===knownISBN(book)&&!!coverURL(media.candidatePage||book?.candidate?.page))),rejected};
}
const quote=x=>'"'+text(x).replace(/[\\"]/g,' ').slice(0,180)+'"';
export function lookupKey(book){return JSON.stringify([knownISBN(book),titleOf(book),authorsOf(book),book?.edition?.publisher,book?.edition?.year,book?.work?.language,book?.work?.volume]);}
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
  const params=new URLSearchParams({q,lang:'pt',limit:String(Math.min(50,Math.max(8,books.length*3))),fields:'key,title,author_name,cover_i,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publisher,editions.publish_date,editions.publish_year,editions.language'});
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
  return {url:cover?'https://covers.openlibrary.org/b/id/'+Number(cover)+'-M.jpg?default=false':'https://covers.openlibrary.org/b/olid/'+id+'-M.jpg?default=false',source:'Open Library',page:id?'https://openlibrary.org/books/'+id:'',title:text(data.title),authors:[],isbns:[...array(data.isbn_10),...array(data.isbn_13)],publishers:array(data.publishers),years:array(data.publish_date),languages:array(data.languages).map(x=>text(x?.key||x).split('/').pop()),editionSpecific:true,coverKnown:!!cover};
}
export function brazilRow(data) {
  const url=coverURL(text(data?.cover_url).replace(/^http:\/\//i,'https://'));if(!url)return null;
  return {url,source:'BrasilAPI · '+text(data.provider||'ISBN'),page:'https://brasilapi.com.br/docs#tag/ISBN',title:text(data.title),authors:array(data.authors),isbns:array(data.isbn),publishers:array(data.publisher),years:array(data.year),languages:[],editionSpecific:!!canonicalISBN(data.isbn)};
}
let lastRequest=0;
const cache=new Map();
export async function jsonLookup(url,{signal,fetcher=fetch}={}) {
  if(!url)return {};
  if(cache.has(url))return cache.get(url);
  const wait=Math.max(0,1200-(Date.now()-lastRequest));if(wait)await new Promise(r=>setTimeout(r,wait));if(signal?.aborted)throw new Error('Busca cancelada.');
  lastRequest=Date.now();
  const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,15000);
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const response=await fetcher(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'default'});
    if(response.status===429||response.status===403){const e=new Error('Fonte limitou as consultas. Pause a busca e tente mais tarde.');e.rateLimited=true;throw e;}
    if(response.status===404)return {};
    if(!response.ok)throw new Error('Fonte indisponível ('+response.status+').');
    const data=await response.json();if(cache.size>200)cache.clear();cache.set(url,data);return data;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
export async function batchLookup(books,options={}) {return openLibraryRows(await jsonLookup(batchURL(books),options));}
export async function brazilLookup(book,options={}){const isbn=knownISBN(book);if(!/^978(?:85|65)/.test(isbn))return null;return brazilRow(await jsonLookup('https://brasilapi.com.br/api/isbn/v1/'+isbn+'?providers=mercado-editorial,google-books',options));}
export async function singleLookup(book,options={}) {
  const rows=[];const errors=[];const isbn=knownISBN(book);
  const trySource=async fn=>{try{const value=await fn();if(value)rows.push(...(Array.isArray(value)?value:[value]));}catch(e){if(e.rateLimited||options.signal?.aborted)throw e;errors.push(e.message);}};
  if(isbn)await trySource(async()=>exactEditionRow(await jsonLookup('https://openlibrary.org/isbn/'+isbn+'.json',options),book));
  if(isbn&&/^978(?:85|65)/.test(isbn))await trySource(async()=>brazilLookup(book,options));
  await trySource(async()=>openLibraryRows(await jsonLookup(batchURL([book],{alsoTitle:true}),options)));
  return {rows,errors};
}
function loadImage(src,{remote=false,timeout=4500}={}){return new Promise((resolve,reject)=>{const image=new Image();if(remote){image.crossOrigin='anonymous';image.referrerPolicy='no-referrer';}
  let timer=setTimeout(()=>{image.onload=image.onerror=null;reject(new Error('Imagem indisponível.'));},timeout);image.onload=()=>{clearTimeout(timer);resolve(image)};image.onerror=()=>{clearTimeout(timer);reject(new Error('Imagem indisponível.'))};image.src=src;});}
function sample(image,rotation=0,scale=1,aspect=.68){
  const canvas=document.createElement('canvas');canvas.width=9;canvas.height=12;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas indisponível');
  const w=image.naturalWidth,h=image.naturalHeight,rotated=rotation%180!==0,ratio=rotated?1/aspect:aspect;
  let cw=w,ch=w/ratio;if(ch>h){ch=h;cw=h*ratio;}cw*=scale;ch*=scale;
  ctx.translate(4.5,6);ctx.rotate(rotation*Math.PI/180);
  ctx.drawImage(image,(w-cw)/2,(h-ch)/2,cw,ch,rotated?-6:-4.5,rotated?-4.5:-6,rotated?12:9,rotated?9:12);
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
    for(const angle of [0,90,180,270])for(const scale of [1,.9,.8,.7,.6])best=Math.max(best,visualSimilarity(expected,sample(original,angle,scale,aspect)));
    return best;
  }catch{return 0;} // Cross-origin canvas restrictions are not bypassed.
}
export async function visualRank(book,rows,photo,limit=2){
  const ranked=rankCovers(book,rows);
  if(!photo)return ranked;
  await Promise.all(ranked.filter(x=>!x.blocking&&(x.editionSpecific||x.source==='Pesquisa anterior')&&x.score>=18).slice(0,limit).map(async item=>{item.visualSimilarity=await comparePhoto(photo,item.url);}));
  return rankCovers(book,ranked);
}
export function selectedCover(candidate,mode='auto'){
  return {url:coverURL(candidate.url),source:text(candidate.source),page:coverURL(candidate.page),mode,isbns:array(candidate.isbns).slice(0,4),title:text(candidate.title),evidence:array(candidate.evidence).slice(0,10),score:Number(candidate.score)||0,visualSimilarity:Number(candidate.visualSimilarity)||0,selectedAt:new Date().toISOString()};
}

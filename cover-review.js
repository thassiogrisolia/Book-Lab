import {coverURL,knownISBN,lookupKey,priorCover,rankCovers,selectedCover,scoreCover} from './covers.js?v=0.7.0';
const texts=v=>Array.isArray(v)?v.map(String).filter(Boolean):v?[String(v)]:[];
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const id=b=>String(b?.id||b?.codigo||'');
export function reviewCandidates(book){
  const media=book?.media||{},cached=media.coverSearch;
  const rejected=new Set(texts(media.rejectedCoverUrls).map(coverURL));
  const rows=[priorCover(book),...(cached?.key===lookupKey(book)&&Array.isArray(cached.candidates)?cached.candidates:[])].filter(Boolean);
  return rankCovers(book,rows).filter(row=>!row.rejected&&!rejected.has(row.url));
}
export function reviewEligible(book,hasCover){
  return !book?.workflow?.trashedAt&&!hasCover(book)&&!book?.media?.cleanCoverData&&book?.media?.digitalCover?.mode!=='manual';
}
export function reviewConfidence(row){
  return row.blocking?'divergent':row.autoEligible?'strong':row.exactISBN?'isbn':'suggestion';
}
export function reviewQueue(books,hasCover,{query='',confidence='',isbnOnly=false,skipped=new Set()}={}){
  const q=norm(query),compact=q.replace(/[^0-9x]/g,'');
  const entries=[];
  for(const b of books){
    if(!reviewEligible(b,hasCover)||skipped.has(id(b)))continue;
    const isbn=knownISBN(b),hay=norm([b.work?.title,b.titulo,...texts(b.work?.authors),b.autor_ou_credito,b.work?.collection,b.work?.universe,b.colecao,b.edition?.publisher,isbn,id(b)].join(' '));
    if(q&&!hay.includes(q)&&!(compact.length>=10&&isbn===compact))continue;
    if(isbnOnly&&!isbn)continue;
    const all=reviewCandidates(b),rows=confidence?all.filter(row=>reviewConfidence(row)===confidence):all;
    if(rows.length)entries.push({id:id(b),book:b,rows});
  }
  const priority=e=>Math.max(...e.rows.map(r=>({strong:4,isbn:3,suggestion:2,divergent:1})[reviewConfidence(r)]));
  return entries.sort((a,b)=>priority(b)-priority(a)||String(a.book.work?.title||a.book.titulo||'').localeCompare(String(b.book.work?.title||b.book.titulo||''),'pt-BR')||a.id.localeCompare(b.id));
}
export function reviewMismatch(book,row){
  if(!String(row?.title||'').trim())return 'Título da sugestão não identificado';
  const scored=scoreCover(book,row);
  if(norm(book?.work?.title||book?.titulo)!==norm(row.title)&&scored.titleSimilarity<.85)return 'Título incompatível com a ficha';
  if(scored.evidence.includes('Volume divergente'))return 'Volume incompatível com a ficha';
  return '';
}
export function reviewCoverEdit(book,candidate,action,hasCover){
  if(!reviewEligible(book,hasCover))throw new Error('Esta ficha já possui capa protegida ou não está disponível.');
  const row=reviewCandidates(book).find(r=>r.url===candidate.url);
  if(!row)throw new Error('Esta alternativa não está mais disponível.');
  const next=JSON.parse(JSON.stringify(book));next.media={...next.media};
  if(action==='reject'){
    next.media.rejectedCoverUrls=[...new Set([...texts(next.media.rejectedCoverUrls),row.url])];
    return next;
  }
  if(action!=='approve')throw new Error('Ação inválida.');
  const mismatch=reviewMismatch(book,row);if(mismatch)throw new Error(mismatch+'; confira pela ficha completa.');
  next.media.digitalCover={...selectedCover(row,'manual'),lookupKey:lookupKey(book),reviewOrigin:'sequential'};
  next.media.coverStatus='Capa digital selecionada';next.media.coverType='Capa digital';next.media.coverSource=row.source||'Fonte informada';
  next.workflow={...next.workflow,coverApproval:'Aprovado'};
  return next;
}

export function recentCoverSelections(books,limit=19){
 return books.flatMap(book=>{
   const d=book?.media?.digitalCover;
   if(book?.workflow?.trashedAt||book?.media?.cleanCoverData||d?.mode!=='manual'||!coverURL(d.url)||!Number.isFinite(Date.parse(d.selectedAt)))return [];
   const row=reviewCandidates(book).find(c=>c.url===coverURL(d.url))||{...d,title:d.title,isbns:d.isbns};
   return [{id:id(book),book,selectedAt:d.selectedAt,url:coverURL(d.url),candidateTitle:d.title||row.title||'',mismatch:reviewMismatch(book,{...row,title:d.title||row.title}),reviewOrigin:d.reviewOrigin||''}];
 }).sort((a,b)=>Date.parse(b.selectedAt)-Date.parse(a.selectedAt)||a.id.localeCompare(b.id)).slice(0,Math.max(0,limit));
}
export function undoRecentCover(book,selection,now=new Date().toISOString()){
 const d=book?.media?.digitalCover;
 if(id(book)!==selection.id||book?.workflow?.trashedAt||book?.media?.cleanCoverData||d?.mode!=='manual'||!coverURL(d.url)||coverURL(d.url)!==selection.url||d.selectedAt!==selection.selectedAt)
   throw new Error('A capa de '+id(book)+' mudou desde a conferência; nada foi desfeito.');
 // Retain the former selection as evidence. Never reject or erase research results.
 const history=Array.isArray(book.media.coverUndoHistory)?book.media.coverUndoHistory:[];
 const media={...book.media,digitalCover:null,coverStatus:'Pendente',coverType:'',coverSource:'',coverReview:'Pendente',coverUndoHistory:[...history,{...d,undoneAt:now}].slice(-5)};
 const workflow={...book.workflow,coverApproval:'Pendente',updatedAt:now,userEdits:[...new Set([...texts(book.workflow?.userEdits),'media.digitalCover','media.coverStatus','media.coverType','media.coverSource','media.coverReview','media.coverUndoHistory','workflow.coverApproval'])]};
 return {...book,media,workflow,tipo_de_capa:'',capa_status:'Pendente',capa_aprovacao:'Pendente'};
}
export function planCoverUndos(books,selections){
 const targets=new Map(selections.map(s=>[s.id,s]));
 if(targets.size!==selections.length||selections.some(s=>!books.some(b=>id(b)===s.id)))throw new Error('A lista contém fichas alteradas ou duplicadas.');
 return books.map(b=>targets.has(id(b))?undoRecentCover(b,targets.get(id(b))):b);
}

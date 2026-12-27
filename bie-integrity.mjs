import {normalizeISBN,isTrashed} from './data.js';
import {lookupKey,coverURL,bibliographicText} from './covers.js';
export const INTEGRITY_POLICY='1.0-draft';
export const PRIORITIES=Object.freeze(['critical','high','medium','low']);
const priorities=new Map(PRIORITIES.map((p,i)=>[p,i]));
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const obj=v=>plain(v)?v:{};
const list=v=>Array.isArray(v)?v:[];
const text=v=>typeof v==='string'?v.trim():typeof v==='number'&&Number.isFinite(v)?String(v):'';
const present=v=>Array.isArray(v)?v.some(present):!!text(v);
const norm=v=>text(v).normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu,'$1').normalize('NFC').toLowerCase().replace(/\s+/g,' ');
const own=(o,k,fallback)=>Object.hasOwn(o,k)?o[k]:fallback;
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const validISBN=v=>normalizeISBN(text(v)).isbn13||null;
const isbnLength=v=>text(v).replace(/^ISBN(?:[- ]?(?:10|13))?\s*[:：]?\s*/i,'').replace(/[\s.-]/g,'').length;
const approved=v=>['aprovado','aprovada','approved','confirmed'].includes(norm(v));
const safeLabel=v=>bibliographicText(text(v)).slice(0,240);
const numeric=v=>typeof v==='number'||typeof v==='string'&&/^[+-]?\d+(?:\.\d+)?$/.test(v.trim());
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const reportKinds=new Set(['search','classification','relations','rarity','cover','cover-validation','dataset']);
export function auditIntegrity(input,{asOf=new Date().toISOString().slice(0,10),reports=[],includeTrash=false,simulation=false}={}){
 const books=Array.isArray(input)?input:input?.books;
 if(!Array.isArray(books)||!Array.isArray(reports)||!dateOK(asOf))throw new TypeError('Invalid integrity input');
 const queue=[],subjects=[],ids=new Map(),isbnGroups=new Map(),coverage={};
 const add=(priority,category,code,message,records=[],detailCount=1,origin='catalogue')=>{
  const refs=records.map(r=>r.key);
  queue.push({id:JSON.stringify([origin,code,refs,queue.length+1]),priority,category,code,message,recordKeys:refs,detailCount,origin,writeAllowed:false,automaticApproval:false});
 };
 let skippedTrash=0;
 for(const [index,raw] of books.entries()){
  if(!plain(raw)){add('critical','identity','invalid-record','Registro não é um objeto válido.');continue;}
  if(!includeTrash&&isTrashed(raw)){skippedTrash++;continue;}
  const w=obj(raw.work),e=obj(raw.edition),o=obj(raw.ownership),m=obj(raw.media),wf=obj(raw.workflow),p=obj(raw.provenance),loan=obj(o.loan);
  const id=text(raw.id??raw.codigo??raw.code),title=own(w,'title',raw.titulo??raw.title),author=own(w,'authors',raw.autores??raw.autor_ou_credito??raw.author);
  const rec={key:'row-'+(index+1),id:safeLabel(id),title:safeLabel(title)};
  subjects.push(rec);
  const flag=(priority,category,code,message,n=1)=>add(priority,category,code,message,[rec],n);
  if(!id||id.length>200||['__proto__','prototype','constructor'].includes(id))flag('critical','identity','invalid-id','Código da ficha ausente ou inválido.');
  else{if(!ids.has(id))ids.set(id,[]);ids.get(id).push(rec);}
  if(!present(title))flag('high','identity','missing-title','Título ausente.');
  if(!present(author))flag('medium','metadata','missing-author','Autor ou crédito não registrado.');
  for(const [field,value,label] of [
   ['publisher',own(e,'publisher',raw.editora??raw.publisher),'Editora'],
   ['year',own(e,'year',raw.ano??raw.year),'Ano da edição'],
   ['pages',own(e,'pages',raw.paginas??raw.pages),'Paginação'],
   ['language',own(w,'language',raw.idioma_referencia??raw.idioma),'Idioma']
  ])if(!present(value))flag('medium','metadata','missing-'+field,label+' não registrado.');
  for(const [field,value,label] of [
   ['cdd',own(e,'cdd',raw.cdd??raw.CDD),'CDD'],
   ['cdu',own(e,'cdu',raw.cdu??raw.CDU),'CDU'],
   ['subjects',own(w,'subjects',raw.assuntos??raw.temas),'Assuntos'],
   ['genres',own(w,'genres',raw.generos??raw.categorias),'Gêneros']
  ])if(!present(value))flag('low','classification','missing-'+field,label+' não registrado; avaliar se aplicável.');
  const entries=[
   ['isbn10',own(e,'isbn10',raw.isbn10),10],
   ['isbn13',own(e,'isbn13',raw.isbn13_normalizado??raw.isbn13),13],
   ['isbnReference',own(e,'isbnReference',raw.isbn_referencia??raw.isbn_anotado_original),null]
  ];
  const valid=[];
  for(const [field,value,length] of entries){
   if(!present(value))continue;
   const isbn=validISBN(value);
   if(!isbn){flag(length?'high':'medium','isbn','invalid-'+field,length?'ISBN declarado inválido: confira a transcrição e o dígito verificador.':'Referência original de ISBN precisa de conferência.');continue;}
   if(length&&isbnLength(value)!==length)flag('medium','isbn','wrong-length-'+field,'Notação válida em campo de comprimento diferente.');
   valid.push(isbn);
  }
  const isbnSet=[...new Set(valid)];
  if(isbnSet.length>1)flag('critical','isbn','conflicting-isbns','A ficha contém ISBNs válidos de identidades diferentes.');
  else if(isbnSet.length===1){const code=isbnSet[0];if(!isbnGroups.has(code))isbnGroups.set(code,[]);isbnGroups.get(code).push(rec);}
  if(!entries.some(([,v])=>present(v))&&!present(own(e,'issn',raw.issn??raw.ISSN)))flag('low','isbn','no-identifier','ISBN/ISSN não informado; pode não se aplicar à obra.');
  const originalYear=own(w,'originalYear',raw.ano_original),year=own(e,'year',raw.ano??raw.year);
  if(/^\d{4}$/.test(text(originalYear))&&/^\d{4}$/.test(text(year))&&Number(originalYear)>Number(year))flag('medium','metadata','year-order','Ano declarado da obra posterior ao da edição; conferir as datas.');
  const pages=own(e,'pages',raw.paginas??raw.pages);
  if(numeric(pages)&&(!Number.isSafeInteger(Number(pages))||Number(pages)<=0))flag('medium','metadata','invalid-page-count','Paginação numérica não positiva ou fracionária.');
  const quantity=own(o,'quantity',raw.quantidade??raw.exemplares),status=norm(own(o,'status',raw.status_posse)),loanStatus=norm(loan.status);
  if(!present(quantity))flag('medium','inventory','missing-quantity','Quantidade de exemplares não registrada.');
  else if(!numeric(quantity)||!Number.isSafeInteger(Number(quantity))||Number(quantity)<=0)flag('high','inventory','invalid-quantity','Quantidade de exemplares deve ser conferida.');
  if(!status)flag('medium','inventory','missing-ownership-status','Situação de posse não registrada.');
  if((status==='no acervo'&&loanStatus==='emprestado')||(status==='emprestado'&&loanStatus==='no acervo'))flag('high','inventory','loan-status-conflict','Situação de posse e empréstimo divergem.');
  if(Number(quantity)>1&&['emprestado','ausente'].includes(status))flag('medium','inventory','multi-copy-status','Ficha com vários exemplares e situação de ausência/empréstimo: conferir cada exemplar.');
  if(dateOK(loan.loanDate)&&dateOK(loan.dueDate)&&loan.dueDate<loan.loanDate)flag('medium','inventory','loan-date-order','Data de devolução prevista anterior à data do empréstimo.');
  const digital=obj(m.digitalCover),coverStatus=norm(own(m,'coverStatus',raw.capa_status)),coverApproved=approved(wf.coverApproval)||approved(m.coverReview)||approved(raw.capa_aprovacao)||['edicao exata confirmada','recriacao aprovada'].includes(coverStatus);
  const photoRef=own(m,'frontPhotoRef',raw.foto_frontal);
  const hasPhoto=present(photoRef)&&text(photoRef)!=='900';
  const hasImage=present(m.coverData)||hasPhoto||!!coverURL(digital.url);
  if(!hasImage)flag(coverApproved?'high':'low','cover',coverApproved?'approved-cover-without-reference':'missing-cover-reference',coverApproved?'Capa consta homologada, mas não há referência de imagem registrada.':'Sem referência de capa registrada; não indica incompatibilidade.');
  if(present(digital.url)&&!coverURL(digital.url))flag('medium','cover','invalid-cover-url','Endereço da capa digital não atende ao validador local.');
  const coverIsbns=[...new Set(list(digital.isbns).map(validISBN).filter(Boolean))];
  if(isbnSet.length===1&&coverIsbns.length&&!coverIsbns.includes(isbnSet[0]))flag('high','cover','cover-isbn-mismatch','ISBN(s) associados à capa não incluem o ISBN da ficha; revisar associação, não a imagem automaticamente.');
  if(present(digital.lookupKey)&&plain(raw.work)&&plain(raw.edition)&&digital.lookupKey!==lookupKey(raw))flag('medium','cover','cover-lookup-changed','Dados usados na seleção da capa mudaram; conferir vínculo.');
  const resolved=new Set(list(wf.resolvedConflictKeys));
  const outstanding=list(p.conflicts).filter(c=>plain(c)&&!resolved.has(JSON.stringify([c.field,c.original,c.newValue,c.options,c.note])));
  if(outstanding.length)flag('high','metadata','unresolved-catalogue-conflicts','Há divergências de cadastro não resolvidas.',outstanding.length);
 }
 for(const [,rows] of ids)if(rows.length>1)add('critical','identity','duplicate-record-id','Código de ficha repetido; revisar antes de qualquer mesclagem.',rows);
 for(const [,rows] of isbnGroups)if(rows.length>1)add('medium','isbn','repeated-isbn','ISBN presente em várias fichas; pode representar exemplares legítimos.',rows);
 // Module reports are imported snapshots, never treated as live authoritative data.
 for(const item of reports){
  if(!plain(item)||!reportKinds.has(item.kind)||!plain(item.report)){add('medium','reports','invalid-module-report','Relatório de mecanismo desconhecido ou incompleto.');continue;}
  const {kind,report:r}=item;
  if(r.simulation===true&&simulation!==true){
   add('low','reports','simulation-report','Relatório fictício ignorado na auditoria do acervo real.',[],1,kind);continue;
  }
  const mapped=present(item.recordId)?ids.get(text(item.recordId))||[]:[];
  const refs=mapped.length===1?mapped:[];
  if(present(item.recordId)&&refs.length!==1)add('medium','reports','unlinked-module-report','Relatório não associado a uma ficha única.');
  const emit=(priority,category,code,message,n=1)=>{if(n>0)add(priority,category,code,message,refs,n,kind);};
  let recognized=false;
  if(kind==='search'&&plain(r.assessment)&&Array.isArray(r.assessment.identityConflicts)&&Array.isArray(r.assessment.conflicts)){
   recognized=true;emit('high','identity','search-identity-conflicts','BIE Search reportou conflitos de identidade.',r.assessment.identityConflicts.length);
   emit('medium','metadata','search-field-conflicts','BIE Search reportou divergências bibliográficas.',r.assessment.conflicts.length);
   emit('low','reports','search-source-errors','Consulta parcial: fontes indisponíveis.',list(r.assessment.errors).length);
  }else if(kind==='classification'&&Array.isArray(r.fields)){
   recognized=true;emit('medium','classification','classification-conflicts','BIE Classification reportou campos divergentes.',r.fields.filter(f=>f?.conflicting===true||f?.state==='review-conflict').length);
  }else if(kind==='relations'&&Array.isArray(r.issues)&&Array.isArray(r.decisions)&&Array.isArray(r.collections)){
   recognized=true;emit('high','relations','relation-graph-conflicts','BIE Relations reportou inconsistências em vínculos registrados.',r.issues.length);
   emit('medium','relations','relation-review-conflicts','BIE Relations reportou vínculos a revisar.',r.decisions.filter(d=>d?.conflicting===true||d?.state==='review-conflict').length);
   emit('medium','relations','relation-duplicate-hints','BIE Relations reportou grupos de possíveis duplicidades.',list(r.duplicateHints).length);
   emit('low','collections','relation-documented-gaps','Volumes não localizados no inventário declarado pelo relatório.',r.collections.reduce((n,c)=>n+list(c?.slots).filter(s=>s?.state==='not-in-declared-inventory').length,0));
   emit('medium','relations','relation-unresolved-exemplars','Exemplares sem vínculo confirmado com obra.',list(r.unresolvedExemplars).length);
  }else if(kind==='rarity'&&plain(r.decision)&&typeof r.conflicting==='boolean'){
   recognized=true;emit('medium','rarity','rarity-conflicting-evidence','BIE Rarity reportou evidência de raridade divergente.',r.conflicting?1:0);
  }else if(kind==='cover'&&plain(r.decision)&&['preserve','select-digital','select-reconstruction','request-photo','request-reconstruction','review-reconstruction'].includes(r.decision.state)){
   recognized=true;emit('low','cover','cover-review-pending','BIE Cover solicita referência ou revisão física.',r.decision.state.startsWith('request-')||r.decision.state==='review-reconstruction'?1:0);
  }else if(kind==='cover-validation'&&plain(r.overall)&&typeof r.readyForManualReview==='boolean'){
   recognized=true;emit('medium','cover','cover-geometric-review','Validação geométrica de capa fora da tolerância; não comprova erro de arte.',count(r.overall.outsideTolerance));
   emit('low','cover','cover-validation-pending','Lote de validação física ainda não pronto para revisão manual.',r.readyForManualReview?0:1);
  }else if(kind==='dataset'&&plain(r.errors)&&plain(r.warnings)&&typeof r.readyForBenchmark==='boolean'){
   recognized=true;emit('medium','reports','dataset-errors','BIE Gold reportou erros no conjunto de avaliação.',Object.values(r.errors).reduce((n,v)=>n+count(v),0));
   emit('low','reports','dataset-warnings','BIE Gold reportou avisos no conjunto de avaliação.',Object.values(r.warnings).reduce((n,v)=>n+count(v),0));
  }
  if(!recognized){emit('medium','reports','unrecognized-report-shape','Formato do relatório não reconhecido; sem inferência de qualidade.');continue;}
  coverage[kind]=(coverage[kind]||0)+1;
  if(r.simulation===true)emit('low','reports','simulation-report','Relatório de simulação; não representa constatação no acervo real.');
 }
 queue.sort((a,b)=>priorities.get(a.priority)-priorities.get(b.priority)||a.category.localeCompare(b.category)||a.code.localeCompare(b.code)||a.id.localeCompare(b.id));
 const counts=Object.fromEntries(PRIORITIES.map(p=>[p,queue.filter(q=>q.priority===p).length]));
 return {policy:INTEGRITY_POLICY,asOf,simulation:simulation===true,records:subjects,summary:{inputRecords:books.length,reviewedRecords:subjects.length,skippedTrash,findings:queue.length,affectedRecords:new Set(queue.flatMap(q=>q.recordKeys)).size,counts,moduleReports:coverage},queue,writeAllowed:false,automaticApproval:false,mergeAllowed:false};
}

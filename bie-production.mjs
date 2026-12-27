import {normalizeBook,isTrashed} from './data.js';
import {knownISBN,bibliographicText} from './covers.js';
import {assessClassification,CLASSIFICATION_FIELDS} from './bie-classification.mjs';
import {assessRarity,recordRarityReview,RARITY_CLASSES} from './bie-rarity.mjs';
import {assessRelations} from './bie-relations.mjs';
export const PRODUCTION_POLICY='1.0';
export const READING_STATES=Object.freeze(['Lido','Não lido','Não informado']);
export const RARITY_LABELS=Object.freeze(Object.fromEntries(RARITY_CLASSES.map(x=>[x.id,x.label])));
const arr=x=>Array.isArray(x)?x:[];
const text=x=>typeof x==='string'?x.trim():typeof x==='number'&&Number.isFinite(x)?String(x):'';
const clone=x=>x==null?null:JSON.parse(JSON.stringify(x));
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const now=()=>new Date().toISOString();
const today=()=>now().slice(0,10);
const present=x=>Array.isArray(x)?x.some(present):!!text(x);
const pathGet=(b,p)=>p.split('.').reduce((v,k)=>v?.[k],b)??null;
const pathSet=(b,p,v)=>{const [k,f]=p.split('.');b[k]={...b[k],[f]:clone(v)};};
const bookId=b=>text(b?.id);
const identity=b=>JSON.stringify([bookId(b),text(b?.work?.title),arr(b?.work?.authors),text(b?.work?.originalTitle),text(b?.work?.volume),text(b?.edition?.isbn13),text(b?.edition?.isbn10),text(b?.edition?.isbnReference),text(b?.edition?.publisher),text(b?.edition?.year),text(b?.edition?.edition),text(b?.edition?.printing),text(b?.edition?.pages)]);
const paths=new Set(['work.title','work.language','work.subjects','work.subsubjects','work.genres','work.collection','work.universe','work.volume','edition.publisher','edition.year','edition.pages','edition.cdd','edition.cdu','work.bieReading','edition.bieRarity']);
const searchFields={title:'work.title',publisher:'edition.publisher',date:'edition.year',pages:'edition.pages',language:'work.language'};
const classificationFields=Object.fromEntries(CLASSIFICATION_FIELDS.map(f=>[f.id,(f.level==='edition'?'edition.':'work.')+f.id]));
const listPaths=new Set(['work.subjects','work.subsubjects','work.genres']);
function current(books,id){const matches=books.filter(b=>!isTrashed(b)&&bookId(b)===id);if(matches.length!==1)throw Error('Ficha não localizada de forma inequívoca.');return matches[0];}
export function readingGroup(book){
 const r=book?.work?.bieReading;
 return r&&typeof r.groupId==='string'&&r.groupId.trim()&&READING_STATES.includes(r.status)?r.groupId:'record:'+bookId(book);
}
export function readingStatus(book,books=null){
 const r=book?.work?.bieReading, status=READING_STATES.includes(r?.status)?r.status:'Não informado';
 if(books){
  const states=new Set(books.filter(b=>!isTrashed(b)&&readingGroup(b)===readingGroup(book)).map(b=>READING_STATES.includes(b?.work?.bieReading?.status)?b.work.bieReading.status:'Não informado'));
  if(states.size>1)return 'A conferir';
 }
 return status;
}
export function readingSummary(books){
 const live=books.filter(b=>!isTrashed(b)),groups=new Map();
 for(const b of live){const k=readingGroup(b);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
 const counts={'Lido':0,'Não lido':0,'Não informado':0,'A conferir':0};
 for(const group of groups.values()){const states=new Set(group.map(b=>readingStatus(b)));counts[states.size===1?[...states][0]:'A conferir']++;}
 return {works:groups.size,counts};
}
export function rarityClass(book){
 const r=book?.edition?.bieRarity;
 return r?.approved===true&&r.identity===identity(book)&&Object.hasOwn(RARITY_LABELS,r.classification)?r.classification:'not-assessed';
}
export const inRaritatum=book=>['rare','very-rare','exceptional'].includes(rarityClass(book));
function change(book,path,value,source='manual'){
 if(!paths.has(path))throw Error('Campo não permitido.');
 return {recordId:bookId(book),identity:identity(book),path,before:clone(pathGet(book,path)),after:clone(value),source};
}
function plan(type,changes){return {policy:PRODUCTION_POLICY,type,changes:changes.filter(c=>!same(c.before,c.after))};}
export function planReading(books,recordIds,status){
 if(!Array.isArray(recordIds)||!recordIds.length||!READING_STATES.includes(status))throw Error('Selecione uma obra e situação válida.');
 const selected=recordIds.map(id=>current(books,id)), groups=new Set(selected.map(readingGroup));
 const members=books.filter(b=>!isTrashed(b)&&groups.has(readingGroup(b)));
 const groupId=readingGroup(selected[0]);
 return plan('reading',members.map(b=>change(b,'work.bieReading',{groupId,status},'Confirmação de vínculo pelo usuário')));
}
export function planUnlinkReading(books,id){
 const b=current(books,id),group=readingGroup(b);
 if(!books.some(other=>!isTrashed(other)&&bookId(other)!==id&&readingGroup(other)===group))throw Error('Ficha já independente.');
 const status=readingStatus(b);
 return plan('reading',[change(b,'work.bieReading',{groupId:'separate:'+id+':'+now(),status},'Desvinculação explícita de obra')]);
}
function typedValue(path,v){
 if(listPaths.has(path)){const clean=arr(v).map(x=>bibliographicText(text(x))).filter(Boolean);return [...new Set(clean)].slice(0,40);}
 return bibliographicText(text(v)).slice(0,400);
}
function proposal(book,path,value,source){
 const after=typedValue(path,value),before=pathGet(book,path);
 // Homologated and manually populated fields are not overwritten by a bibliographic proposal.
 if(!present(after)||present(before))return null;
 if((path==='edition.cdd'&&book?.edition?.cddStatus==='Não consta na edição')||(path==='edition.cdu'&&book?.edition?.cduStatus==='Não consta na edição'))return null;
 return change(book,path,after,source);
}
export function searchProposals(book,report){
 if(!report||report.writeAllowed!==false||report.automaticApproval!==false||report.assessment?.identityConflicts?.length)return [];
 return arr(report.agreements).flatMap((a,i)=>{
  const d=report.decisions?.[i],path=searchFields[a?.field];
  if(!path||d?.state!=='propose'||d.field!==a.field||d.writeAllowed!==false||d.automaticApproval!==false)return [];
  // Edition values must belong to the known ISBN, as reviewed by Search.
  if(path.startsWith('edition.')&&!knownISBN(book))return [];
  const c=proposal(book,path,a.value,'BIE Search: '+arr(a.sourceFamilies).map(text).join(', '));
  return c?[c]:[];
 });
}
export function classificationProposals(book,report){
 if(!report||report.simulation===true||report.policy!=='1.0-draft'||!Array.isArray(report.eligibleEvidence))throw Error('Relatório Classification não reconhecido.');
 const workId=bookId(book),editionId=bookId(book),targets=report.targets;
 if((targets?.work?.id&&targets.work.id!==workId)||(targets?.edition?.id&&targets.edition.id!==editionId))throw Error('Use o código exato desta ficha no laboratório para obra/edição.');
 if(!targets?.work?.id&&!targets?.edition?.id)throw Error('Identidade ausente.');
 const currentValues=Object.fromEntries(Object.entries(classificationFields).map(([f,p])=>[f,pathGet(book,p)]));
 const evidence=report.eligibleEvidence.map(e=>({...e,sourceFamily:e.family,verified:true}));
 const assessed=assessClassification({workId:targets.work?.id||'',editionId:targets.edition?.id||'',workIdentityVerified:targets.work?.verified===true,editionIdentityVerified:targets.edition?.verified===true,asOf:report.asOf,evidence,current:currentValues});
 if(assessed.asOf>today())throw Error('Data futura.');
 return assessed.fields.flatMap(f=>{
  const path=classificationFields[f.field];
  if(!path||f.conflicting||!f.proposed.length)return [];
  const val=listPaths.has(path)?f.proposed:f.proposed[0];
  const c=proposal(book,path,val,'BIE Classification: evidência documentada e revisada');return c?[c]:[];
 });
}
export function planMetadata(book,changes){
 if(!Array.isArray(changes)||!changes.length)throw Error('Nenhuma proposta selecionada.');
 const seen=new Set();
 for(const c of changes){
  if(c.recordId!==bookId(book)||c.identity!==identity(book)||!paths.has(c.path)||['work.bieReading','edition.bieRarity'].includes(c.path)||seen.has(c.path)||present(c.before)||!same(pathGet(book,c.path),c.before))throw Error('Proposta desatualizada ou incompatível.');
  seen.add(c.path);
 }
 return plan('reconciliation',changes);
}
export function planRarity(book,payload){
 if(!payload||payload.simulation===true||payload.assessment?.simulation===true||!payload.review||!Array.isArray(payload.evidence)||payload.assessment?.editionId!==bookId(book))throw Error('Parecer não corresponde ao código desta ficha.');
 const a=payload.assessment,r=payload.review;
 if(a.asOf>today()||r.reviewedAt>today()||a.editionIdentityVerified!==true||r.editionId!==bookId(book))throw Error('Identidade/data não confirmada.');
 const fresh=assessRarity({editionId:bookId(book),editionIdentityVerified:true,evidence:payload.evidence,asOf:a.asOf});
 const reviewed=recordRarityReview(fresh,{classification:r.classification,reviewedAt:r.reviewedAt,justification:r.justification,evidenceIds:r.evidenceIds});
 if(r.approved!==true||rarityClass(book)!=='not-assessed')throw Error('Parecer não aprovado ou edição já avaliada; rever a classificação existente explicitamente.');
 const evidence=payload.evidence.filter(e=>reviewed.evidenceIds.includes(e.id)).map(e=>({id:e.id,source:text(e.source).slice(0,300),sourceFamily:text(e.sourceFamily).slice(0,200),reference:text(e.reference).slice(0,500),finding:text(e.finding).slice(0,1000),observedAt:e.observedAt,kind:e.kind,classSupport:e.classSupport,verified:e.verified===true,scope:e.scope,editionId:e.editionId}));
 return plan('rarity',[change(book,'edition.bieRarity',{...reviewed,identity:identity(book),evidence},'BIE Rarity: parecer humano')]);
}
export function planUndo(book){
 const last=arr(book?.workflow?.bieHistory).at(-1);
 if(!last||last.kind==='undo'||!Array.isArray(last.changes))throw Error('Nenhuma alteração BIE disponível para reversão imediata.');
 const changes=last.changes.map(c=>{
  if(!paths.has(c.path)||!same(pathGet(book,c.path),c.after))throw Error('A ficha mudou depois desta operação; revise manualmente.');
  return change(book,c.path,c.before,'Reversão explícita');
 });
 if(changes.some(c=>c.path==='work.bieReading'))throw Error('Para preservar a leitura por obra, altere a situação de leitura no vínculo completo.');
 return plan('undo',changes);
}
export function applyProductionPlan(books,p,{timestamp=now()}={}){
 if(!p||p.policy!==PRODUCTION_POLICY||!['reading','reconciliation','rarity','undo'].includes(p.type)||!Array.isArray(p.changes)||!p.changes.length)throw Error('Plano vazio ou inválido.');
 const groups=new Map(),keys=new Set();
 for(const c of p.changes){
  const b=current(books,c.recordId),key=JSON.stringify([c.recordId,c.path]);
  if(keys.has(key)||!paths.has(c.path)||identity(b)!==c.identity||!same(pathGet(b,c.path),c.before))throw Error('O cadastro mudou; refaça a conferência.');
  keys.add(key);
  if(!groups.has(c.recordId))groups.set(c.recordId,[]);groups.get(c.recordId).push(c);
 }
 return books.map(b=>{
  const changes=groups.get(bookId(b));if(!changes)return b;
  const edit=clone(b);for(const c of changes)pathSet(edit,c.path,c.after);
  const history={kind:p.type,at:timestamp,changes:changes.map(c=>({path:c.path,before:clone(c.before),after:clone(c.after),source:text(c.source).slice(0,500)}))};
  edit.workflow={...edit.workflow,updatedAt:timestamp,userEdits:[...new Set([...arr(edit.workflow?.userEdits),...changes.map(c=>c.path),'workflow.bieHistory'])],bieHistory:[...arr(edit.workflow?.bieHistory),history].slice(-12)};
  return normalizeBook(edit);
 });
}
export function relationGapSuggestions(books,input){
 if(input?.simulation===true)throw Error('Simulação não é evidência para o acervo.');
 const r=assessRelations(input);
 const byId=new Map(r.nodes.map(n=>[n.id,n]));
 const known=new Set(books.filter(b=>!isTrashed(b)).map(b=>text(b?.work?.collection)).filter(Boolean));
 const suggestions=[];
 for(const c of r.collections){
  const collection=byId.get(c.collectionId)?.label;
  if(!c.verified||!known.has(collection))continue;
  const values=c.slots.filter(s=>s.state==='not-in-declared-inventory'&&/^\d+$/.test(s.id)&&Number(s.id)>0).map(s=>s.id+' — '+s.label);
  if(values.length)suggestions.push({collection,scope:'collection',not_recorded_in_inventory:values,status:'Lacuna documentada; conferir posse',source:c.source+' — '+c.reference,note:'Lista conferida em '+c.observedAt+'; confirmar posição e abrangência do inventário.'});
 }
 return {relations:r,suggestions};
}

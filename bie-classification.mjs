import {decideField} from './bie-core.mjs';

export const CLASSIFICATION_POLICY='1.0-draft';
export const CLASSIFICATION_FIELDS=Object.freeze([
 {id:'cdd',label:'CDD',level:'edition',multiple:false},
 {id:'cdu',label:'CDU',level:'edition',multiple:false},
 {id:'subjects',label:'Assuntos',level:'work',multiple:true},
 {id:'subsubjects',label:'Subassuntos (experimental)',level:'work',multiple:true},
 {id:'genres',label:'Gêneros',level:'work',multiple:true},
 {id:'collection',label:'Coleção / série',level:'work',multiple:false},
 {id:'universe',label:'Universo / saga',level:'work',multiple:false},
 {id:'volume',label:'Volume',level:'work',multiple:false}
].map(Object.freeze));
export const SOURCE_FAMILIES=Object.freeze([
 {id:'google-books',label:'Google Books'},
 {id:'open-library',label:'Open Library'},
 {id:'cbl',label:'CBL (inclusive por BrasilAPI)'},
 {id:'mercado-editorial',label:'Mercado Editorial (inclusive por BrasilAPI)'},
 {id:'biblioteca-nacional',label:'Biblioteca Nacional'},
 {id:'library-of-congress',label:'Library of Congress'},
 {id:'publisher',label:'Editora responsável'},
 {id:'other-institution',label:'Outra instituição (uma família conservadora)'},
 {id:'physical',label:'Documento físico da obra / edição'}
].map(Object.freeze));
const families=new Set(SOURCE_FAMILIES.map(f=>f.id));
const specs=new Map(CLASSIFICATION_FIELDS.map(f=>[f.id,f]));
const text=v=>typeof v==='string'?v.trim().normalize('NFC'):'';
const canon=v=>text(v).toLocaleLowerCase('pt-BR').replace(/\s+/gu,' ');
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const present=v=>text(v).length>0;
const safeValue=(field,v)=>present(v)&&text(v).length<=240&&!/[\p{Cc}\p{Cf}]/u.test(text(v))&&
 (!['cdd','cdu'].includes(field)||/\d/u.test(v));
const values=v=>Array.isArray(v)?v:present(v)||typeof v==='number'?[String(v)]:[];
const dedupe=list=>[...new Map(list.map(v=>[canon(v),v])).values()];
const qualifiedKinds=new Set(['catalog','publisher-document','physical-document','bibliographic-study']);
function qualify(e,targets,asOf){
 const spec=specs.get(e.field);
 if(!spec)return 'unknown-field';
 if(e.scope!==spec.level||!targets[spec.level].id||e.targetId!==targets[spec.level].id)return 'different-scope-or-identity';
 if(!targets[spec.level].verified)return 'identity-not-verified';
 if(!qualifiedKinds.has(e.kind))return 'context-only';
 if(e.verified!==true)return 'unverified-evidence';
 if(!dateOK(e.observedAt)||e.observedAt>asOf)return 'invalid-evidence-date';
 if(!present(e.source)||!present(e.reference)||!present(e.finding)||!safeValue(e.field,e.value))return 'incomplete-evidence';
 if(!families.has(e.sourceFamily))return 'unknown-source-family';
 if((e.sourceFamily==='physical')!==(e.kind==='physical-document'))return 'inconsistent-physical-evidence';
 if(!['support','contradict'].includes(e.stance))return 'unknown-stance';
 return null;
}
export function assessClassification({workId='',editionId='',workIdentityVerified=false,editionIdentityVerified=false,current={},evidence=[],asOf=new Date().toISOString().slice(0,10)}={}){
 if(!dateOK(asOf)||(!present(workId)&&!present(editionId))||!Array.isArray(evidence)||!current||typeof current!=='object')throw new TypeError('Invalid classification assessment');
 const targets={work:{id:text(workId),verified:workIdentityVerified===true},edition:{id:text(editionId),verified:editionIdentityVerified===true}};
 const eligible=[],excluded=[],ids=new Set();
 for(const e of evidence){
  if(!e||!present(e.id)||ids.has(e.id))throw Error('Missing or duplicate evidence ID');
  ids.add(e.id);
  const reason=qualify(e,targets,asOf);
  if(reason){excluded.push({id:e.id,reason});continue;}
  eligible.push({id:e.id,field:e.field,scope:e.scope,targetId:e.targetId,value:text(e.value),family:e.sourceFamily,kind:e.kind,stance:e.stance,source:text(e.source),reference:text(e.reference),finding:text(e.finding),observedAt:e.observedAt});
 }
 const fields=CLASSIFICATION_FIELDS.map(spec=>{
  const retained=dedupe(values(current[spec.id]).map(text).filter(Boolean));
  const entries=eligible.filter(e=>e.field===spec.id);
  const groups=new Map();
  for(const item of entries){
   const key=canon(item.value);
   if(!groups.has(key))groups.set(key,{value:item.value,support:[],contradict:[]});
   groups.get(key)[item.stance].push(item);
  }
  const supported=[...groups.values()].filter(g=>g.support.length);
  const fieldConflict=!spec.multiple&&supported.length>1;
  const candidates=[...groups.values()].map(g=>{
   const independentFamilies=[...new Set(g.support.map(e=>e.family))];
   const physical=g.support.some(e=>e.kind==='physical-document');
   const conflict=fieldConflict||g.contradict.length>0;
   const sufficient=physical||independentFamilies.length>=2;
   const decision=decideField({field:spec.id,level:spec.level,current:retained.length?{approved:true}:undefined,candidate:g.value,
    confidence:{state:sufficient?'strong-candidate':'insufficient'},conflicts:conflict?[{level:spec.level,field:spec.id}]:[]});
   return {value:g.value,independentFamilies,evidenceIds:[...g.support,...g.contradict].map(e=>e.id),physical,conflict,decision};
  });
  const proposed=retained.length?[]:candidates.filter(c=>c.decision.state==='propose').map(c=>c.value);
  return {field:spec.id,level:spec.level,current:retained,proposed,candidates,conflicting:fieldConflict||candidates.some(c=>c.conflict),state:retained.length?'preserve':fieldConflict||candidates.some(c=>c.conflict)?'review-conflict':proposed.length?'propose':'insufficient'};
 });
 // Shelf suggestions are labels only. They do not infer a classification code or placement.
 const shelfSuggestions=[];
 for(const field of ['universe','collection','genres','subjects','subsubjects']){
  const row=fields.find(f=>f.field===field);
  for(const value of row.current)shelfSuggestions.push({field,value,basis:'existing'});
  for(const value of row.proposed)shelfSuggestions.push({field,value,basis:'proposal'});
 }
 return {policy:CLASSIFICATION_POLICY,asOf,targets,fields,eligibleEvidence:eligible,excludedEvidence:excluded,shelfSuggestions,writeAllowed:false,automaticApproval:false};
}

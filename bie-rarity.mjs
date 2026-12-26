import {decideField} from './bie-core.mjs';

export const RARITY_POLICY='1.0-draft';
export const RARITY_CLASSES=Object.freeze([
 {id:'not-assessed',label:'Não avaliado'},
 {id:'common',label:'Comum'},
 {id:'uncommon',label:'Incomum'},
 {id:'scarce',label:'Escasso'},
 {id:'rare',label:'Raro'},
 {id:'very-rare',label:'Muito raro'},
 {id:'exceptional',label:'Excepcional'}
]);
export const EVIDENCE_KINDS=Object.freeze([
 {id:'bibliographic-study',label:'Estudo bibliográfico'},
 {id:'institutional-catalog',label:'Catálogo institucional'},
 {id:'documented-print-run',label:'Tiragem documentada'},
 {id:'expert-assessment',label:'Parecer especializado'},
 {id:'edition-document',label:'Documento da edição'},
 {id:'market-record',label:'Registro comercial'},
 {id:'negative-search',label:'Busca sem resultados'},
 {id:'historical-context',label:'Contexto histórico'}
]);
export const SINGULARITY_KINDS=Object.freeze(['dedication','annotation','provenance','binding','association','numbered-copy','other']);
const classes=new Set(RARITY_CLASSES.map(x=>x.id));
const positive=new Set(['bibliographic-study','institutional-catalog','documented-print-run','expert-assessment','edition-document']);
const expertKinds=new Set(['bibliographic-study','expert-assessment']);
const present=x=>typeof x==='string'&&x.trim().length>0;
const text=x=>typeof x==='string'?x.trim():'';
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&
  Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const today=()=>new Date().toISOString().slice(0,10);
const normalize=x=>text(x).normalize('NFD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function canonicalEvidenceFamily(value){
  const n=normalize(value);
  if(!n)return null;
  if(n.includes('google books'))return 'google-books';
  if(n.includes('open library'))return 'open-library';
  if(/\bcbl\b/.test(n)||n.includes('camara brasileira do livro'))return 'cbl';
  if(n.includes('mercado editorial'))return 'mercado-editorial';
  // A gateway or a generic search is not a distinct bibliographic source.
  if(n.includes('brasilapi')||n==='google'||n==='internet'||n==='web')return null;
  return n;
}
function qualify(e,editionId,asOf){
  if(e.scope!=='edition'||e.editionId!==editionId)return 'different-scope-or-edition';
  if(!positive.has(e.kind))return 'context-only';
  if(e.verified!==true)return 'unverified-evidence';
  if(!dateOK(e.observedAt)||e.observedAt>asOf)return 'invalid-evidence-date';
  if(!present(e.source)||!present(e.reference)||!present(e.finding))return 'incomplete-evidence';
  if(!canonicalEvidenceFamily(e.sourceFamily))return 'unknown-source-family';
  if(!classes.has(e.classSupport)||e.classSupport==='not-assessed')return 'no-explicit-class-support';
  return null;
}
function enough(grade,items){
  const independent=new Set(items.map(e=>e.family)).size;
  return independent>=(grade==='exceptional'?3:2)&&
    (grade!=='exceptional'||items.some(e=>expertKinds.has(e.kind)));
}

export function assessRarity({editionId,editionIdentityVerified=false,evidence=[],current=null,asOf=today()}={}){
  if(!present(editionId)||!dateOK(asOf)||!Array.isArray(evidence))throw new TypeError('Invalid rarity assessment');
  const ids=new Set(),eligible=[],excluded=[];
  for(const e of evidence){
    if(!e||!present(e.id)||ids.has(e.id))throw new Error('Missing or duplicate evidence ID');
    ids.add(e.id);
    const reason=qualify(e,editionId,asOf);
    if(reason)excluded.push({id:e.id,reason});
    else eligible.push({id:e.id,family:canonicalEvidenceFamily(e.sourceFamily),kind:e.kind,classSupport:e.classSupport});
  }
  const groups=new Map();
  for(const e of eligible){
    if(!groups.has(e.classSupport))groups.set(e.classSupport,[]);
    groups.get(e.classSupport).push(e);
  }
  const conflicting=groups.size>1;
  const sole=groups.size===1?[...groups.keys()][0]:null;
  const proposedClass=editionIdentityVerified===true&&sole&&enough(sole,eligible)?sole:null;
  const preserved=current?.approved===true&&current.editionId===editionId&&classes.has(current.classification);
  const decision=decideField({
    field:'rarity.classification',level:'edition',
    current:preserved?{approved:true}:null,
    candidate:proposedClass||(conflicting?'conflicting-evidence':null),
    confidence:{state:proposedClass?'strong-candidate':'insufficient'},
    conflicts:conflicting?[{level:'edition',field:'rarity.classification'}]:[]
  });
  return {
    policy:RARITY_POLICY,editionId,asOf,editionIdentityVerified:editionIdentityVerified===true,
    classification:preserved?current.classification:'not-assessed',
    proposedClass:decision.state==='propose'?proposedClass:null,
    conflicting,
    evidenceCount:evidence.length,qualifyingEvidence:eligible,excludedEvidence:excluded,
    independentFamilies:new Set(eligible.map(e=>e.family)).size,
    decision,writeAllowed:false,automaticApproval:false
  };
}
export function recordRarityReview(assessment,{classification,reviewedAt,justification,evidenceIds}={}){
  if(!assessment||assessment.policy!==RARITY_POLICY||assessment.decision?.state!=='propose'||
    assessment.proposedClass!==classification||!classes.has(classification)||classification==='not-assessed'||
    !dateOK(reviewedAt)||reviewedAt<assessment.asOf||!present(justification)||
    !Array.isArray(evidenceIds)||new Set(evidenceIds).size!==evidenceIds.length)
    throw new Error('Invalid manual rarity review');
  const chosen=assessment.qualifyingEvidence.filter(e=>evidenceIds.includes(e.id)&&e.classSupport===classification);
  if(chosen.length!==evidenceIds.length||!enough(classification,chosen))throw new Error('Insufficient supporting evidence for review');
  return {policy:RARITY_POLICY,editionId:assessment.editionId,classification,approved:true,
    reviewedAt,justification:justification.trim(),evidenceIds:[...evidenceIds],
    automaticApproval:false,writeAllowed:false};
}

export function buildExemplarProfile({exemplarId,historicalValue='',sentimentalValue='',commercialObservations='',condition='',singularities=[]}={}){
  if(!present(exemplarId)||!Array.isArray(singularities))throw new TypeError('Invalid exemplar profile');
  const ids=new Set(),allowed=new Set(SINGULARITY_KINDS);
  const notes=singularities.map(s=>{
    if(!s||!present(s.id)||ids.has(s.id)||!allowed.has(s.kind)||!present(s.description)||
      !present(s.evidence)||!dateOK(s.observedAt))throw new Error('Invalid exemplar singularity');
    ids.add(s.id);return {id:s.id,kind:s.kind,description:text(s.description),evidence:text(s.evidence),observedAt:s.observedAt,verified:s.verified===true};
  });
  return {exemplarId:exemplarId.trim(),historicalValue:text(historicalValue),sentimentalValue:text(sentimentalValue),
    commercialObservations:text(commercialObservations),condition:text(condition),singularities:notes,
    affectsEditionRarity:false,writeAllowed:false};
}

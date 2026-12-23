import {canonicalISBN} from './bie-benchmark.mjs';
export const CONFIDENCE_POLICY='1.1';
export function assessField({field,value,physicalVerified=false,identityCompatible=false,isbnCompatible=false,sourceFamilies=[],conflicts=[],level='edition'}={}){
 if(!['work','expression','edition','printing','exemplar'].includes(level))throw Error('Invalid bibliographic level');
 if(!Array.isArray(sourceFamilies)||!Array.isArray(conflicts))throw Error('Invalid evidence arrays');
 const families=[...new Set(sourceFamilies.filter(s=>typeof s==='string'&&s.trim()).map(s=>s.trim().toLowerCase()))];
 const reasons=[];
 if(value==null||String(value).trim()==='')return {field,level,score:0,state:'insufficient',reasons:['Missing value'],automaticApproval:false};
 if(/^isbn(?:[-_]?1[03])?$/i.test(field)&&!canonicalISBN(value))reasons.push('Invalid ISBN checksum or format');
 // Conflict arbitration belongs to Core, not the evidence score.
 if(reasons.length)return {field,level,score:0,state:'blocked',reasons,automaticApproval:false};
 let score=0;
 if(physicalVerified){score+=40;reasons.push('Physical evidence verified by reviewer');}
 if(identityCompatible){score+=20;reasons.push('Compatible identity');}
 if(isbnCompatible&&level==='edition'){score+=20;reasons.push('Compatible edition ISBN');}
 if(families.length){score+=10;reasons.push('Known source family');}
 if(families.length>=2){score+=10;reasons.push('Multiple known source families');}
 if(!physicalVerified&&['printing','exemplar'].includes(level)){score=Math.min(score,30);reasons.push('Physical evidence required for this level');}
 if(!identityCompatible&&!physicalVerified){score=Math.min(score,30);reasons.push('Identity not established');}
 if(conflicts.length)reasons.push('Conflict reported to Core');
 const state=physicalVerified?'physical-evidence':score>=(level==='work'?40:60)?'strong-candidate':score>=40?'candidate':'insufficient';
 return {field,level,score,state,reasons,sourceFamilies:families,automaticApproval:false};
}
export function assessAgreements(assessment){
 return [...(assessment.agreements||[]),...(assessment.workAgreements||[])].map(a=>assessField({
  field:a.field,value:a.value,level:a.level||'edition',identityCompatible:true,isbnCompatible:(a.level||'edition')==='edition',
  sourceFamilies:a.sourceFamilies||[],
  conflicts:[...(assessment.conflicts||[]).filter(c=>c.field===a.field),...(assessment.identityConflicts||[])]
 }));
}

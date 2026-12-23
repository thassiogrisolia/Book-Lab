export const CORE_POLICY='2.1-draft';
const levels=new Set(['work','expression','edition','printing','exemplar']);
export function decideField({field,level,current,candidate,confidence,conflicts=[]}={}){
 if(!levels.has(level)||typeof field!=='string'||!field.trim()||!Array.isArray(conflicts))throw Error('Invalid decision input');
 const result=(state,reason)=>({field,level,state,reason,writeAllowed:false,automaticApproval:false});
 if(current?.approved===true)return result('preserve','Approved catalogue value requires explicit human revision');
 if(candidate==null||String(candidate).trim()==='')return result('insufficient','Missing candidate');
 // Unknown scope is conservative. A conflict at a parent level affects descendants.
 const order=['work','expression','edition','printing','exemplar'];
 const relevant=conflicts.some(c=>{
  if(!c||!levels.has(c.level))return true;
  if(c.field&&c.field!==field)return false;
  return order.indexOf(c.level)<=order.indexOf(level);
 });
 if(relevant||confidence?.state==='blocked')return result('review-conflict','Relevant unresolved conflict');
 if(confidence?.state==='physical-evidence'||confidence?.state==='strong-candidate')return result('propose','Candidate for human review');
 return result('insufficient','Evidence below proposal threshold');
}
export function decideBenchmarkAgreement(agreement,confidence,assessment){
 // Edition agreements are not proof of a printing or individual copy.
 const level=agreement.level||'edition';
 const conflicts=[
 ...(assessment.conflicts||[]).map(c=>({level:'edition',field:c.field})),
 ...(assessment.identityConflicts||[]).map(()=>({level:'edition'}))
 ];
 return decideField({field:agreement.field,level,candidate:agreement.value,confidence,conflicts});
}

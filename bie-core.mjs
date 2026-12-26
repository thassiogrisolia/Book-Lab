import {assessAgreements} from './bie-confidence.mjs';
export const CORE_POLICY='2.3-draft';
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

/** Select a representation, not a bibliographic approval. No persistence here. */
export function decideCover({current,physical,digital=[],reconstruction}={}){
 if(!Array.isArray(digital))throw Error('Invalid cover candidates');
 const result=(state,representation,reason)=>({state,representation,reason,writeAllowed:false,automaticApproval:false});
 if(current?.approved===true)return result('preserve',current,'Existing approved cover');
 const usable=x=>typeof x?.image==='string'&&x.image.trim().length>0&&x.qualityVerified===true;
 const eligible=digital.filter(x=>usable(x)&&x.image.trim()!==physical?.image?.trim?.()&&x.equivalenceVerified===true&&x.conflict===false&&x.ambiguous===false&&typeof x.artworkId==='string'&&x.artworkId.trim());
 const artworks=new Set(eligible.map(x=>x.artworkId));
 if(artworks.size===1){
  const best=[...eligible].sort((a,b)=>(Number(b.pixelCount)||0)-(Number(a.pixelCount)||0))[0];
  return result('select-digital',best,'Verified equivalent artwork');
 }
 if(!usable(physical)||physical.associationVerified!==true||physical.fidelityVerified!==true)
  return result('request-photo',null,'A reliable private reference is required');
 if(!reconstruction)return result('request-reconstruction',null,'Recreate artwork from private evidence');
 const r=reconstruction;
 if(!usable(r)||r.image.trim()===physical.image.trim()||r.fidelityVerified!==true||
    r.textVerified!==true||r.conflict!==false||r.bookId!==physical.bookId||
    typeof physical.referenceId!=='string'||!physical.referenceId.trim()||
    r.referenceId!==physical.referenceId)
  return result('review-reconstruction',null,'Check source, text and artwork fidelity');
 return result('select-reconstruction',r,'Verified digital reconstruction');
}

export function decideBibliography(assessment) {
    const agreements = [
        ...(assessment.agreements || []),
        ...(assessment.workAgreements || [])
    ];

    const confidence = assessAgreements(assessment);
    const decisions = agreements.map((agreement, index) =>
        decideBenchmarkAgreement(
            agreement, confidence[index], assessment
        )
    );

    return {agreements, confidence, decisions};
}

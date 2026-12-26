// Geometric validation only. A good contour does not prove identical artwork or faithful text.
export const COVER_VALIDATION_POLICY='1.0';
export const COVER_CONDITIONS=Object.freeze(['clean','reflection','shadow','occlusion','other']);
const validNumber=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const ratio=(a,b)=>b?a/b:null;
const validIndex=x=>Number.isSafeInteger(x)&&x>0;
const tagsAllowed=new Set(COVER_CONDITIONS);

export function summarizeCoverValidation(report,{annotations=[],target=20,tolerance=.05}={}){
  if(!report||![1,2].includes(report.version)||!Array.isArray(report.rows)||
    !Number.isSafeInteger(target)||target<1||!validNumber(tolerance)||tolerance>1||!Array.isArray(annotations))
    throw new TypeError('Invalid cover validation input');
  const rows=report.rows,ids=new Set();
  for(const row of rows){
    if(!row||!validIndex(row.index)||ids.has(row.index)||
      !(row.error===null||validNumber(row.error))||typeof row.method!=='string')
      throw new TypeError('Invalid diagnostic row');
    ids.add(row.index);
  }
  if(report.version===2&&(!Number.isSafeInteger(report.distinctPhotos)||report.distinctPhotos!==rows.length||
    !Number.isSafeInteger(report.duplicateSelections)||report.duplicateSelections<0))
    throw new TypeError('Invalid distinct-photo metadata');
  const labels=new Map();
  for(const a of annotations){
    if(!a||!ids.has(a.index)||labels.has(a.index)||!Array.isArray(a.tags)||
      a.tags.some(t=>!tagsAllowed.has(t))||new Set(a.tags).size!==a.tags.length||
      (a.tags.includes('clean')&&a.tags.length!==1))throw new TypeError('Invalid manual annotation');
    labels.set(a.index,a.tags);
  }
  const annotated=rows.filter(r=>(labels.get(r.index)||[]).length).length;
  function geometry(list){
    const measured=list.filter(r=>validNumber(r.error));
    const within=measured.filter(r=>r.error<=tolerance).length;
    const abstained=list.filter(r=>r.error===null&&['review','none'].includes(r.method)).length;
    return {total:list.length,measured:measured.length,withinTolerance:within,
      outsideTolerance:measured.length-within,abstained,
      unmeasurable:list.length-measured.length-abstained,
      measurementCoverage:ratio(measured.length,list.length),
      geometricAgreement:ratio(within,measured.length)};
  }
  const conditions=Object.fromEntries(COVER_CONDITIONS.map(tag=>[tag,geometry(rows.filter(r=>(labels.get(r.index)||[]).includes(tag)))]));
  const distinctPhotos=report.version===2?report.distinctPhotos:null;
  return {policy:COVER_VALIDATION_POLICY,target,tolerance,distinctPhotos,
    duplicateSelections:report.version===2?report.duplicateSelections:null,
    annotated,conditions,overall:geometry(rows),
    readyForManualReview:distinctPhotos!==null&&distinctPhotos>=target&&annotated>=target,
    automaticApproval:false,writeAllowed:false};
}

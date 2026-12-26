import {canonicalISBN} from './bie-isbn.mjs';

export const DATASET_POLICY='1.0';
export const DEFAULT_GOLD_FIELDS=Object.freeze(['title','authors','isbn','publisher','date','pages','language']);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const present=x=>typeof x==='string'&&x.trim().length>0;
const isbnField=k=>/^isbn(?:[-_]?1[03])?$/i.test(k);
const safeValue=v=>typeof v==='string'?present(v):typeof v==='number'?Number.isFinite(v):typeof v==='boolean';
const validValue=(field,v)=>isbnField(field)?!!canonicalISBN(v):
  Array.isArray(v)?v.length>0&&v.every(x=>typeof x!=='boolean'&&safeValue(x)):safeValue(v);
const evidenceOK=e=>present(e)||plain(e)&&present(e.source)&&present(e.reference);
const goldStatuses=new Set(['verified','pending','candidate','unverified','rejected','review']);
const inputKeys=new Set(['id','title','author','isbn','group']);
const queryReady=r=>present(r?.title)||present(r?.isbn);
const projection=r=>({id:r.id,title:r.title||'',author:r.author||'',isbn:r.isbn||''});
const order=(a,b)=>a<b?-1:a>b?1:0;

export function auditDataset(inputs,gold){
  const errors={},warnings={};
  const add=(bucket,key)=>{bucket[key]=(bucket[key]||0)+1;};
  const inputMap=new Map(),refMap=new Map(),verifiedById=new Map(),fields={};
  if(!Array.isArray(inputs))add(errors,'invalid-input-array');
  if(!plain(gold)||!Array.isArray(gold.references))add(errors,'invalid-gold-references');
  for(const row of Array.isArray(inputs)?inputs:[]){
    if(!plain(row)||!present(row.id)){add(errors,'invalid-input-id');continue;}
    if(inputMap.has(row.id)){add(errors,'duplicate-input-id');continue;}
    inputMap.set(row.id,row);
    if(['title','author','isbn','group'].some(k=>row[k]!=null&&typeof row[k]!=='string'))add(errors,'invalid-input-field-type');
    if(!queryReady(row))add(warnings,'input-without-search-key');
    if(present(row.isbn)&&!canonicalISBN(row.isbn))add(warnings,'unconfirmed-input-isbn');
    if(Object.keys(row).some(k=>!inputKeys.has(k)))add(warnings,'extra-input-properties-ignored');
  }
  for(const row of Array.isArray(gold?.references)?gold.references:[]){
    if(!plain(row)||!present(row.id)){add(errors,'invalid-gold-id');continue;}
    if(refMap.has(row.id)){add(errors,'duplicate-gold-id');continue;}
    refMap.set(row.id,row);
    if(!plain(row.fields)){add(errors,'invalid-gold-fields');continue;}
    let verified=0;
    for(const [field,entry] of Object.entries(row.fields)){
      if(!present(field)||!plain(entry)||!present(entry.status)){add(errors,'invalid-gold-entry');continue;}
      if(!goldStatuses.has(entry.status))add(warnings,'unknown-gold-status');
      if(entry.status!=='verified')continue;
      if(!validValue(field,entry.value)){add(errors,'invalid-verified-value');continue;}
      if(!evidenceOK(entry.evidence)){add(errors,'missing-verified-evidence');continue;}
      if(typeof entry.evidence==='string')add(warnings,'legacy-text-evidence');
      verified++;
      if(inputMap.has(row.id)&&queryReady(inputMap.get(row.id))){
        // Prevent special object property names from being evaluated as counters.
        if(!Object.hasOwn(fields,field))Object.defineProperty(fields,field,{value:0,writable:true,enumerable:true});
        fields[field]++;
      }
    }
    verifiedById.set(row.id,verified);
    if(!verified)add(warnings,'gold-without-verified-field');
  }
  const matched=[...inputMap.keys()].filter(id=>refMap.has(id));
  const eligible=matched.filter(id=>queryReady(inputMap.get(id))&&(verifiedById.get(id)||0)>0);
  const unmatchedInputs=inputMap.size-matched.length,unmatchedReferences=refMap.size-matched.length;
  if(unmatchedInputs)warnings['unmatched-input']=unmatchedInputs;
  if(unmatchedReferences)warnings['unmatched-gold']=unmatchedReferences;
  const verifiedFields=Object.values(fields).reduce((a,b)=>a+b,0);
  return {policy:DATASET_POLICY,inputs:inputMap.size,references:refMap.size,matched:matched.length,
    eligible:eligible.length,unmatchedInputs,unmatchedReferences,verifiedFields,fields,
    errors,warnings,readyForBenchmark:Object.keys(errors).length===0&&eligible.length>0};
}

export function createGoldDraft(inputs,fields=DEFAULT_GOLD_FIELDS){
  if(!Array.isArray(inputs)||!Array.isArray(fields)||!fields.length||
    fields.some(f=>!present(f))||new Set(fields).size!==fields.length)throw new TypeError('Invalid draft inputs or fields');
  const ids=new Set();
  const references=inputs.map(row=>{
    if(!plain(row)||!present(row.id)||ids.has(row.id))throw new Error('Invalid or duplicate input ID');
    ids.add(row.id);
    return {id:row.id,fields:Object.fromEntries(fields.map(field=>[field,{status:'pending',value:null,evidence:null}]))};
  });
  return {policy:DATASET_POLICY,references};
}
const identity=v=>String(v||'').normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu,'$1')
  .normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
function hash(value){
  let h=2166136261;
  for(const c of value){h^=c.codePointAt(0);h=Math.imul(h,16777619);}
  return h>>>0;
}
function groupRecords(rows,refs){
  const parent=rows.map((_,i)=>i),seen=new Map();
  const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  for(let i=0;i<rows.length;i++){
    const row=rows[i],keys=[];
    const title=identity(row.title),isbn=canonicalISBN(row.isbn);
    if(title)keys.push('title:'+title);
    if(isbn)keys.push('isbn:'+isbn);
    if(present(row.group))keys.push('group:'+identity(row.group));
    for(const [field,entry] of Object.entries(refs.get(row.id)?.fields||{})){
      if(entry?.status!=='verified')continue;
      if(field==='title'&&present(entry.value)){const value=identity(entry.value);if(value)keys.push('title:'+value);}
      if(isbnField(field)){const value=canonicalISBN(entry.value);if(value)keys.push('isbn:'+value);}
    }
    for(const key of keys){if(seen.has(key))parent[root(i)]=root(seen.get(key));else seen.set(key,i);}
  }
  const groups=new Map();
  for(let i=0;i<rows.length;i++){const key=root(i);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(rows[i]);}
  return [...groups.values()].map(group=>group.sort((a,b)=>order(a.id,b.id)));
}

export function splitEvaluation(inputs,gold,{seed='bie-1',holdoutFraction=.2}={}){
  if(!present(seed)||typeof holdoutFraction!=='number'||!Number.isFinite(holdoutFraction)||holdoutFraction<=0||holdoutFraction>=1)
    throw new TypeError('Invalid split configuration');
  const audit=auditDataset(inputs,gold);
  if(!audit.readyForBenchmark)throw new Error('Dataset audit did not pass');
  const refs=new Map(gold.references.map(r=>[r.id,r]));
  const eligible=inputs.filter(r=>queryReady(r)&&refs.has(r.id)&&Object.values(refs.get(r.id).fields)
    .some(e=>e?.status==='verified'));
  const eligibleIds=new Set(eligible.map(r=>r.id));
  const groups=groupRecords(inputs,refs).map(rows=>rows.filter(r=>eligibleIds.has(r.id))).filter(rows=>rows.length).map(rows=>{
    const key=JSON.stringify(rows.map(r=>r.id));
    return {rows,key,rank:hash(seed+'\u0000'+key)};
  }).sort((a,b)=>a.rank-b.rank||order(a.key,b.key));
  const holdoutCount=groups.length<2?0:Math.min(groups.length-1,Math.max(1,Math.round(groups.length*holdoutFraction)));
  const pack=groups=>{const rows=groups.flatMap(g=>g.rows).sort((a,b)=>order(a.id,b.id));return {
    inputs:rows.map(projection),
    gold:{policy:DATASET_POLICY,references:rows.map(r=>({id:r.id,fields:structuredClone(refs.get(r.id).fields)}))}
  };};
  const holdout=pack(groups.slice(0,holdoutCount)),calibration=pack(groups.slice(holdoutCount));
  return {policy:DATASET_POLICY,seed,holdoutFraction,summary:{
    eligible:eligible.length,excluded:inputs.length-eligible.length,independentGroups:groups.length,
    calibrationGroups:groups.length-holdoutCount,holdoutGroups:holdoutCount,
    calibrationCases:calibration.inputs.length,holdoutCases:holdout.inputs.length,
    readyForHoldout:holdoutCount>0
  },calibration,holdout};
}

// Private reference data is supplied at runtime, never committed.
export function canonicalISBN(value) {
  if(typeof value!=='string') return null;
  const s=value.replace(/[\s.-]/g,'').toUpperCase();
  if(/^\d{9}[\dX]$/.test(s)){
    if([...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11) return null;
    const base='978'+s.slice(0,9);
    return base+((10-[...base].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10);
  }
  if(!/^97[89]\d{10}$/.test(s)) return null;
  return [...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0?s:null;
}
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const missing=v=>v==null||typeof v==='string'&&!v.trim()||Array.isArray(v)&&!v.length;
const isbnField=k=>/^isbn(?:[-_]?1[03])?$/i.test(k);
const norm=v=>String(v).normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
function normalize(k,v){
  if(isbnField(k)) return canonicalISBN(v);
  if(Array.isArray(v)){
    if(v.some(x=>typeof x!=='string'&&typeof x!=='number')) return null;
    return JSON.stringify([...new Set(v.map(norm))].sort());
  }
  return typeof v==='string'||typeof v==='number'||typeof v==='boolean'?norm(v):null;
}
function index(rows,label){
  if(!Array.isArray(rows)) throw new TypeError(label+' must be an array');
  const map=new Map();
  for(const row of rows){
    if(!plain(row)||typeof row.id!=='string'||!row.id.trim()||map.has(row.id)) throw new Error('Missing or duplicate '+label+' ID');
    if(row.fields!==undefined&&!plain(row.fields)) throw new TypeError('Invalid fields');
    map.set(row.id,row);
  }
  return map;
}
export function evaluateBenchmark(references,predictions){
  const refs=index(references,'reference'), byId=index(predictions,'prediction');
  const counts=new Map(), cases=[], excluded=[], invalidPredictions=[];
  const unmatchedPredictionIds=[...byId.keys()].filter(id=>!refs.has(id));
  for(const [id,r] of refs){
    const p=byId.get(id), results=new Map();
    for(const [field,e] of Object.entries(r.fields||{})){
      if(!plain(e)||e.status!=='verified'||!e.evidence||missing(e.value)) continue;
      const expected=normalize(field,e.value);
      if(expected===null){excluded.push({id,field,reason:'invalid-reference-value'});continue;}
      let actual=p?.fields&&Object.hasOwn(p.fields,field)?p.fields[field]:undefined;
      // Equivalent ISBN forms may be supplied under different field names.
      if(isbnField(field)&&missing(actual)&&p?.fields){
        const alternatives=Object.entries(p.fields).filter(([k,v])=>isbnField(k)&&!missing(v)).map(([,v])=>v);
        if(alternatives.length&&alternatives.every(v=>canonicalISBN(v)&&canonicalISBN(v)===canonicalISBN(alternatives[0]))) actual=alternatives[0];
      }
      const normalized=missing(actual)?null:normalize(field,actual);
      const status=missing(actual)?'inconclusive':normalized!==null&&normalized===expected?'correct':'incorrect';
      if(!missing(actual)&&normalized===null) invalidPredictions.push({id,field,reason:'invalid-prediction-value'});
      results.set(field,status);
      if(!counts.has(field)) counts.set(field,{correct:0,incorrect:0,inconclusive:0});
      counts.get(field)[status]++;
    }
    cases.push({id,results:Object.fromEntries(results)});
  }
  const totals={correct:0,incorrect:0,inconclusive:0};
  function metrics(c){const attempted=c.correct+c.incorrect,total=attempted+c.inconclusive;return {...c,precision:attempted?c.correct/attempted:null,coverage:total?attempted/total:null};}
  for(const [k,c] of counts){for(const s of Object.keys(totals)) totals[s]+=c[s];counts.set(k,metrics(c));}
  return {referenceCount:refs.size,fields:Object.fromEntries(counts),cases,excluded,invalidPredictions,unmatchedPredictionIds,overall:metrics(totals)};
}

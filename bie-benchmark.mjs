// BIE benchmark: private reference data is supplied at runtime, never committed.
export function evaluateBenchmark(references, predictions) {
  const byId = new Map();
  for (const p of predictions) {
    if (!p.id || byId.has(p.id)) throw new Error('Missing or duplicate prediction ID');
    byId.set(p.id,p);
  }
  const seen = new Set(), fields = {}, cases = [];
  for (const r of references) {
    if (!r.id || seen.has(r.id)) throw new Error('Missing or duplicate reference ID');
    seen.add(r.id);
    const p = byId.get(r.id);
    const results = {};
    for (const [field,e] of Object.entries(r.fields || {})) {
      if (e.status !== 'verified' || !e.evidence || e.value == null || e.value === '') continue;
      const expected = normalize(field,e.value);
      const actual = p?.fields?.[field];
      const status = actual == null || actual === '' ? 'inconclusive' : normalize(field,actual) === expected ? 'correct' : 'incorrect';
      results[field] = status;
      const counts = fields[field] ||= {correct:0,incorrect:0,inconclusive:0};
      counts[status]++;
    }
    cases.push({id:r.id,results});
  }
  for (const c of Object.values(fields)) {
    const attempted=c.correct+c.incorrect, total=attempted+c.inconclusive;
    c.precision=attempted?c.correct/attempted:null;
    c.coverage=total?attempted/total:null;
  }
  return {referenceCount:references.length,fields,cases};
}
function normalize(field,value) {
  if (field==='isbn') return String(value).replace(/[\s.-]/g,'').toUpperCase();
  return String(value).normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
}

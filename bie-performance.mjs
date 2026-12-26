// Aggregate private BIE runner reports without retaining bibliographic data.
export const PERFORMANCE_POLICY='1.0';
const ratio=(n,d)=>d?n/d:null;
const round=n=>Math.round(n*10)/10;
const count=n=>Number.isSafeInteger(n)&&n>=0;
const validMs=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const modes=new Set(['full','isbn','title']);
const probeNames=new Set(['Open Library ISBN','Open Library Search','BrasilAPI','Google Books']);

export function qualityMetrics(value){
  if(!value||!['correct','incorrect','inconclusive'].every(k=>count(value[k])))
    throw new TypeError('Invalid benchmark counts');
  const {correct,incorrect,inconclusive}=value;
  const attempted=correct+incorrect,total=attempted+inconclusive;
  if(!Number.isSafeInteger(total))throw new TypeError('Benchmark counts exceed safe range');
  return {correct,incorrect,inconclusive,attempted,verified:total,
    precision:ratio(correct,attempted),coverage:ratio(attempted,total)};
}
export function latencyMetrics(values){
  const a=values.filter(validMs).sort((x,y)=>x-y),n=a.length;
  if(!n)return {sampleCount:0,meanMs:null,medianMs:null,p95Ms:null};
  return {sampleCount:n,meanMs:round(a.reduce((s,x)=>s+x,0)/n),
    medianMs:round((a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2),
    p95Ms:a[Math.ceil(n*.95)-1]};
}
export function summarizePerformance(report){
  if(!report||!modes.has(report.mode)||!report.benchmark||!Array.isArray(report.details))
    throw new TypeError('Expected BIE runner report');
  const quality=qualityMetrics(report.benchmark.overall);
  const fields=Object.entries(report.benchmark.fields||{}).map(([field,value])=>({
    field, ...qualityMetrics(value)
  }));
  const totals=fields.reduce((acc,row)=>({
    correct:acc.correct+row.correct,incorrect:acc.incorrect+row.incorrect,
    inconclusive:acc.inconclusive+row.inconclusive
  }),{correct:0,incorrect:0,inconclusive:0});
  if(['correct','incorrect','inconclusive'].some(k=>totals[k]!==quality[k]))
    throw new TypeError('Field counts do not reconcile with benchmark overall');
  const details=report.details;
  const sourceProbes=(report.diagnostic?.results||[]).filter(p=>probeNames.has(p?.source))
    .map(p=>({source:p.source,status:Number.isInteger(p.status)?p.status:null,
      usable:p.outcome==='usable',latencyMs:validMs(p.ms)?p.ms:null}));
  const sourceUsable=sourceProbes.filter(p=>p.usable).length;
  const cases={
    processed:details.length,
    failed:details.filter(d=>d.error).length,
    withSourceErrors:details.filter(d=>d.assessment?.errors?.length).length,
    withIdentityConflicts:details.filter(d=>d.assessment?.identityConflicts?.length).length,
    withFieldConflicts:details.filter(d=>d.assessment?.conflicts?.length).length,
    withPartialEvidence:details.filter(d=>d.assessment?.partialEditionEvidence?.length||d.assessment?.singleSource?.length).length,
    blockedFields:details.reduce((n,d)=>n+(d.decisions||[]).filter(x=>x.state==='review-conflict').length,0)
  };
  return {policy:PERFORMANCE_POLICY,mode:report.mode,
    corePolicy:typeof report.corePolicy==='string'?report.corePolicy:null,
    confidencePolicy:typeof report.confidencePolicy==='string'?report.confidencePolicy:null,
    quality,fields,cases,latency:latencyMetrics(details.map(d=>d.ms)),
    successfulLatency:latencyMetrics(details.filter(d=>!d.error).map(d=>d.ms)),
    sources:{probes:sourceProbes,usable:sourceUsable,total:sourceProbes.length,
      availability:ratio(sourceUsable,sourceProbes.length)}};
}
const delta=(a,b)=>a==null||b==null?null:b-a;
const validCohort=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function comparePerformance(before,after){
  const a=summarizePerformance(before),b=summarizePerformance(after);
  if(a.mode!==b.mode||!validCohort(before.cohortFingerprint)||
    before.cohortFingerprint!==after.cohortFingerprint)
    return {comparable:false,reason:'Same evaluation inputs, mode and gold were not verified'};
  return {comparable:true,precisionDelta:delta(a.quality.precision,b.quality.precision),
    coverageDelta:delta(a.quality.coverage,b.quality.coverage),
    medianLatencyDeltaMs:delta(a.latency.medianMs,b.latency.medianMs),
    note:'Latency is observational; execution environment and source availability may differ'};
}

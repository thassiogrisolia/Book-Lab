import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {researchExpanded,crossValidateBibliography} from './bibliography.js';
import {evaluateBenchmark,canonicalISBN} from './bie-benchmark.mjs';
import {assessAgreements,CONFIDENCE_POLICY} from './bie-confidence.mjs';
import {diagnose} from './bie-diagnostic.mjs';
import {decideBenchmarkAgreement,CORE_POLICY} from './bie-core.mjs';
import {createHash} from 'node:crypto';
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function run(inputs,references,{research=researchExpanded,mode='full',checkpoint=null,diagnostic=null,retryFailed=false,onProgress=async()=>{}}={}){
 if(!['full','isbn','title'].includes(mode))throw Error('Invalid mode');
 if(!Array.isArray(inputs)||!Array.isArray(references))throw Error('Expected arrays');
 const ids=new Set();
 for(const x of inputs){if(!x.id||ids.has(x.id))throw Error('Duplicate or missing input ID');ids.add(x.id);}
 const fingerprint=digest({version:6,corePolicy:CORE_POLICY,confidencePolicy:CONFIDENCE_POLICY,mode,inputs,references});
 if(checkpoint&&checkpoint.fingerprint!==fingerprint)throw Error('Checkpoint does not match inputs, gold or mode');
 const predictions=checkpoint?.predictions?.slice()||[],details=checkpoint?.details?.slice()||[];
 const completed=new Set(predictions.map(p=>p.id));
 if(completed.size!==predictions.length||predictions.some(p=>!ids.has(p.id))||details.length!==predictions.length||details.some((d,i)=>d.id!==predictions[i].id))throw Error('Invalid checkpoint');

 if(retryFailed){
  for(let i=details.length-1;i>=0;i--){
   if(details[i].error||details[i].assessment?.errors?.length){
    completed.delete(details[i].id);details.splice(i,1);predictions.splice(i,1);
   }
  }
 }
 // No reference field is supplied to the research engine.
 for(const input of inputs){
  if(completed.has(input.id))continue;
  const record={title:mode==='isbn'?'':String(input.title||''),author:mode==='isbn'?'':String(input.author||''),isbn:mode==='title'?'':String(input.isbn||'')};
  const start=Date.now();
  try{
   const result=await research(record);
   const assessed=crossValidateBibliography(record,result);
   const fields={};
   const confidence=assessAgreements(assessed);
   const agreements=[...assessed.agreements,...(assessed.workAgreements||[])];
   const decisions=agreements.map(a=>decideBenchmarkAgreement(a,confidence.find(c=>c.field===a.field&&c.level===(a.level||'edition')),assessed));
   const accepted=new Set(decisions.filter(c=>c.state==='propose').map(c=>c.level+':'+c.field));
   // Only edition-compatible, cross-source agreements are accepted.
   for(const a of agreements){
    const k={pages:'pages',title:'title',publisher:'publisher',language:'language'}[a.field];
    if(k&&accepted.has((a.level||'edition')+':'+a.field))fields[k]=a.value;
   }
   // Input ISBN is confirmation, not a discovered identifier.
   const confirmedInputISBN=accepted.has('edition:title')?canonicalISBN(record.isbn):null;
   predictions.push({id:input.id,fields});
   details.push({id:input.id,ms:Date.now()-start,assessment:assessed,confidence,decisions,confirmedInputISBN});
  }catch(e){predictions.push({id:input.id,fields:{}});details.push({id:input.id,error:e.name,ms:Date.now()-start});}
  await onProgress({fingerprint,predictions:predictions.slice(),details:details.slice(),completed:predictions.length,total:inputs.length});
 }
 return {fingerprint,mode,corePolicy:CORE_POLICY,confidencePolicy:CONFIDENCE_POLICY,diagnostic,summary:{processed:details.length,failed:details.filter(d=>d.error).length,withSourceErrors:details.filter(d=>d.assessment?.errors?.length).length,blockedFields:details.reduce((n,d)=>n+(d.decisions||[]).filter(c=>c.state==='review-conflict').length,0)},timestamp:new Date().toISOString(),predictions,details,benchmark:evaluateBenchmark(references,predictions)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [inputPath,goldPath,outputPath,mode='full']=process.argv.slice(2);
 if(!inputPath||!goldPath||!outputPath)throw Error('Usage: node bie-runner.mjs inputs.json gold.json report.json [full|isbn|title]');
 const inputs=JSON.parse(await readFile(inputPath,'utf8'));
 const gold=JSON.parse(await readFile(goldPath,'utf8'));
 const checkpointPath=outputPath+'.checkpoint.json';
 let checkpoint=null;
 try{checkpoint=JSON.parse(await readFile(checkpointPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const diagnostic=await diagnose();
 console.error(JSON.stringify(diagnostic));
 const report=await run(inputs,gold.references,{mode,checkpoint,diagnostic,retryFailed:process.argv.includes('--retry-failed'),onProgress:async state=>{
  await writeFile(checkpointPath+'.tmp',JSON.stringify(state,null,2));
  await rename(checkpointPath+'.tmp',checkpointPath);
  console.error('BIE '+state.completed+'/'+state.total);
 }});
 await writeFile(outputPath,JSON.stringify(report,null,2),{flag:'wx'});
 console.log(JSON.stringify(report.benchmark.overall));
}

import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {run} from './bie-runner.mjs';
import {diagnose} from './bie-diagnostic.mjs';
import {canonicalISBN} from './bie-isbn.mjs';
import {evaluateBenchmark} from './bie-benchmark.mjs';
import {summarizePerformance} from './bie-performance.mjs';
const present=v=>typeof v==='string'&&v.trim().length>0;
export function planSuite(inputs,references){
 if(!Array.isArray(inputs)||!Array.isArray(references))throw Error('Expected arrays');
 for(const rows of [inputs,references])if(rows.some(r=>!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Missing or duplicate ID');
 const ids=new Set(references.map(r=>r.id));
 const matched=inputs.filter(r=>ids.has(r.id));
 const modes=[
 ['full','full',r=>present(r.title)||present(r.isbn),r=>r],
 ['identity','title',r=>present(r.title)&&present(r.author),r=>({...r,isbn:''})],
 ['title-only','title',r=>present(r.title),r=>({...r,author:'',isbn:''})],
 ['isbn','isbn',r=>!!canonicalISBN(r.isbn),r=>({...r,title:'',author:''})]
 ];
 return {unmatchedInputs:inputs.filter(r=>!ids.has(r.id)).map(r=>r.id),unmatchedReferences:references.filter(r=>!matched.some(i=>i.id===r.id)).map(r=>r.id),modes:modes.map(([name,mode,eligible,project])=>{const selected=matched.filter(eligible).map(project);const keys=new Set(selected.map(r=>r.id));return {name,mode,inputs:selected,references:references.filter(r=>keys.has(r.id))};})};
}
export async function runSuite(inputs,references,{runner=run,diagnostic=null,checkpointFor=async()=>null,onProgress=async()=>{},onMode=async()=>{},retryFailed=false}={}){
 const plan=planSuite(inputs,references),reports=[];
 for(const m of plan.modes){
  const report=await runner(m.inputs,m.references,{mode:m.mode,diagnostic,retryFailed,checkpoint:await checkpointFor(m.name),onProgress:s=>onProgress(m.name,s)});
  reports.push({name:m.name,eligible:m.inputs.length,report});
  await onMode(m.name,report);
 }
 const common=plan.modes[0].inputs.map(r=>r.id).filter(id=>plan.modes.every(m=>m.inputs.some(r=>r.id===id)));
 const commonSet=new Set(common),gold=references.filter(r=>commonSet.has(r.id));
 return {timestamp:new Date().toISOString(),diagnostic,unmatchedInputs:plan.unmatchedInputs,unmatchedReferences:plan.unmatchedReferences,commonCohortSize:common.length,modes:reports.map(({name,eligible,report})=>({name,eligible,overall:report.benchmark.overall,commonCohort:common.length?evaluateBenchmark(gold,report.predictions.filter(p=>commonSet.has(p.id))).overall:null,summary:report.summary,performance:Array.isArray(report.details)?summarizePerformance(report):null}))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [inputPath,goldPath,outDir]=process.argv.slice(2);
 if(!inputPath||!goldPath||!outDir)throw Error('Usage: node bie-suite.mjs dataset.json gold.json private-output-dir [--retry-failed]');
 const inputs=JSON.parse(await readFile(inputPath,'utf8')),gold=JSON.parse(await readFile(goldPath,'utf8'));
 await mkdir(outDir,{recursive:true});
 const save=async(name,data)=>{const path=join(outDir,name);await writeFile(path+'.tmp',JSON.stringify(data,null,2));await rename(path+'.tmp',path);};
 const diagnostic=await diagnose();await save('diagnostic.json',diagnostic);
 const report=await runSuite(inputs,gold.references,{diagnostic,retryFailed:process.argv.includes('--retry-failed'),checkpointFor:async name=>{try{return JSON.parse(await readFile(join(outDir,name+'.checkpoint.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}},onProgress:async(name,state)=>{await save(name+'.checkpoint.json',state);console.error(name+' '+state.completed+'/'+state.total);},onMode:(name,r)=>save(name+'.report.json',r)});
 await save('suite-summary.json',report);console.log(JSON.stringify(report,null,2));
}

import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {researchExpanded,crossValidateBibliography} from './bibliography.js';
import {evaluateBenchmark,canonicalISBN} from './bie-benchmark.mjs';
import {diagnose} from './bie-diagnostic.mjs';
const list=v=>Array.isArray(v)?v:[];
export async function run(inputs,references,{research=researchExpanded,mode='full'}={}){
 if(!['full','isbn','title'].includes(mode))throw Error('Invalid mode');
 if(!Array.isArray(inputs)||!Array.isArray(references))throw Error('Expected arrays');
 const ids=new Set();
 for(const x of inputs){if(!x.id||ids.has(x.id))throw Error('Duplicate or missing input ID');ids.add(x.id);}
 const predictions=[],details=[];
 // No reference field is supplied to the research engine.
 for(const input of inputs){
  const record={title:mode==='isbn'?'':String(input.title||''),author:mode==='isbn'?'':String(input.author||''),isbn:mode==='title'?'':String(input.isbn||'')};
  const start=Date.now();
  try{
   const result=await research(record);
   const assessed=crossValidateBibliography(record,result);
   const fields={};
   // Only edition-compatible, cross-source agreements are accepted.
   for(const a of assessed.agreements){
    const k={date:'editionYear',pages:'pages',title:'title',publisher:'publisher',language:'language'}[a.field];
    if(k)fields[k]=a.value;
   }
   if(assessed.agreements.some(a=>a.field==='title')&&canonicalISBN(record.isbn))fields.isbn=canonicalISBN(record.isbn);
   predictions.push({id:input.id,fields});
   details.push({id:input.id,ms:Date.now()-start,assessment:assessed});
  }catch(e){predictions.push({id:input.id,fields:{}});details.push({id:input.id,error:e.name,ms:Date.now()-start});}
 }
 return {mode,timestamp:new Date().toISOString(),predictions,details,benchmark:evaluateBenchmark(references,predictions)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [inputPath,goldPath,outputPath,mode='full']=process.argv.slice(2);
 if(!inputPath||!goldPath||!outputPath)throw Error('Usage: node bie-runner.mjs inputs.json gold.json report.json [full|isbn|title]');
 const inputs=JSON.parse(await readFile(inputPath,'utf8'));
 const gold=JSON.parse(await readFile(goldPath,'utf8'));
 const report=await run(inputs,gold.references,{mode});
 await writeFile(outputPath,JSON.stringify(report,null,2),{flag:'wx'});
 console.log(JSON.stringify(report.benchmark.overall));
}

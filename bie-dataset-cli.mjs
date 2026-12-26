import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {auditDataset,createGoldDraft,splitEvaluation} from './bie-dataset.mjs';

const [command,inputPath,second,third,seed='bie-1']=process.argv.slice(2);
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const save=(p,value)=>writeFile(p,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
if(!inputPath||!second||!['audit','draft','split'].includes(command))
  throw Error('Usage: audit inputs.json gold.json | draft inputs.json new-gold.json | split inputs.json gold.json new-private-dir [seed]');
const inputs=await read(inputPath);
if(command==='draft'){
  const d=createGoldDraft(inputs);await save(second,d);console.log(JSON.stringify({pendingReferences:d.references.length}));
}else{
  const gold=await read(second);
  if(command==='audit'){
    const r=auditDataset(inputs,gold);console.log(JSON.stringify(r,null,2));
    if(!r.readyForBenchmark)process.exitCode=1;
  }else{
    if(!third)throw Error('Specify a new private output directory');
    const r=splitEvaluation(inputs,gold,{seed});
    await mkdir(third);
    for(const name of ['calibration','holdout']){
      await save(join(third,name+'.inputs.json'),r[name].inputs);
      await save(join(third,name+'.gold.json'),r[name].gold);
    }
    await save(join(third,'split-summary.json'),{policy:r.policy,seed:r.seed,holdoutFraction:r.holdoutFraction,...r.summary});
    console.log(JSON.stringify(r.summary,null,2));
  }
}

import {auditDataset,createGoldDraft,splitEvaluation} from './bie-dataset.mjs';
const $=id=>document.getElementById(id);
const output=$('outputs'),status=$('status');
const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
async function read(id){
 const file=$(id).files[0];if(!file||file.size>50*1024*1024)throw Error('Selecione um JSON de até 50 MB em cada campo necessário.');
 return JSON.parse(await file.text());
}
function download(name,value){
 const button=el('button','Baixar '+name);button.className='secondary';
 button.onclick=()=>{
   const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 };
 output.append(button);
}
const labels={'invalid-input-array':'Dataset inválido','invalid-gold-references':'Gold inválido','duplicate-input-id':'ID duplicado no Dataset','duplicate-gold-id':'ID duplicado no Gold','missing-verified-evidence':'Campo verificado sem evidência','invalid-verified-value':'Valor verificado inválido','legacy-text-evidence':'Evidência textual legada','unconfirmed-input-isbn':'ISBN de pesquisa não confirmado','unmatched-input':'Registro sem Gold','unmatched-gold':'Gold sem registro','gold-without-verified-field':'Gold sem campo verificado','extra-input-properties-ignored':'Propriedades extras ignoradas','input-without-search-key':'Registro sem título/ISBN'};
function list(title,values){if(!Object.keys(values).length)return;output.append(el('h3',title));const items=el('ul','');for(const [key,n] of Object.entries(values))items.append(el('li',(labels[key]||key)+': '+n));output.append(items);}
function showAudit(r){
 output.append(el('h2','Auditoria'),el('p',r.inputs+' entradas · '+r.references+' referências · '+r.eligible+' casos elegíveis · '+r.verifiedFields+' campos verificados informados'));
 list('Erros',r.errors);list('Observações',r.warnings);
 const note=el('p',r.readyForBenchmark?'Estrutura apta para o Benchmark; a veracidade das evidências depende da revisão humana.':'A base ainda não está apta para o Benchmark.');note.className=r.readyForBenchmark?'ok':'warn';output.append(note);
}
async function action(kind){
 const buttons=['audit','draft','split'].map($);buttons.forEach(b=>b.disabled=true);output.replaceChildren();status.textContent='Processando...';
 try{
   const inputs=await read('dataset');
   if(kind==='draft'){
     const draft=createGoldDraft(inputs);output.append(el('h2','Gold vazio'),el('p',draft.references.length+' referências pendentes. Nenhum dado do Dataset foi adotado como verdade.'));
     download('gold-draft.json',draft);
   }else{
     const gold=await read('gold'),audit=auditDataset(inputs,gold);showAudit(audit);
     if(kind==='split'&&audit.readyForBenchmark){
       const r=splitEvaluation(inputs,gold,{seed:$('seed').value});
       output.append(el('h2','Divisão de avaliação'),el('p',r.summary.calibrationCases+' casos de calibração · '+r.summary.holdoutCases+' casos reservados · '+r.summary.independentGroups+' grupos detectados'));
       if(!r.summary.readyForHoldout)output.append(el('p','Não há grupos independentes suficientes para reservar uma avaliação.'));
       for(const name of ['calibration','holdout']){
         download(name+'.inputs.json',r[name].inputs);download(name+'.gold.json',r[name].gold);
       }
     }
   }
   status.textContent='Concluído. Nenhum arquivo foi enviado.';
 }catch{status.textContent='Não foi possível processar. Confira o formato dos arquivos e a semente.';}
 finally{buttons.forEach(b=>b.disabled=false);}
}
$('audit').onclick=()=>action('audit');$('draft').onclick=()=>action('draft');$('split').onclick=()=>action('split');

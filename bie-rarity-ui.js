import {RARITY_CLASSES,EVIDENCE_KINDS,SINGULARITY_KINDS,assessRarity,recordRarityReview,buildExemplarProfile} from './bie-rarity.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const names=Object.fromEntries(RARITY_CLASSES.map(c=>[c.id,c.label]));
const singularNames={dedication:'Dedicatória',annotation:'Anotação',provenance:'Procedência',binding:'Encadernação',association:'Associação', 'numbered-copy':'Exemplar numerado',other:'Outra'};
const reasons={'different-scope-or-edition':'Outra edição ou nível bibliográfico','context-only':'Somente contextual','unverified-evidence':'Não conferida','invalid-evidence-date':'Data inválida','incomplete-evidence':'Evidência incompleta','unknown-source-family':'Família de fonte não identificada','no-explicit-class-support':'Sem apoio explícito a uma classe'};
let seq=0,assessment=null,review=null;
const date=new Date().toISOString().slice(0,10);$('date').value=date;
function invalidate(){assessment=null;review=null;$('result').hidden=true;$('export').disabled=true;$('status').textContent='';}
function field(parent,label,key,{options,type='text',value=''}={}){
 const wrapper=el('label',label),input=el(options?'select':type==='textarea'?'textarea':'input');
 input.dataset.key=key;
 if(options){for(const o of options){const entry=el('option',o.label);entry.value=o.id;input.append(entry);}}
 else if(type!=='textarea')input.type=type;
 if(type==='checkbox')input.checked=false;else if(value)input.value=value;
 wrapper.append(input);parent.append(wrapper);
}
function addEvidence(){
 const box=el('fieldset'),id='e'+(++seq);box.dataset.id=id;box.append(el('legend','Evidência '+seq));
 const grid=el('div',null,'grid');
 field(grid,'Tipo','kind',{options:EVIDENCE_KINDS});
 field(grid,'Nível','scope',{options:[{id:'edition',label:'Edição'},{id:'work',label:'Obra'},{id:'exemplar',label:'Exemplar'}]});
 field(grid,'Edição documentada','editionId',{value:$('edition').value});
 field(grid,'Fonte','source');
 field(grid,'Família original da fonte','sourceFamily');
 field(grid,'Referência / documento','reference');
 field(grid,'Data da evidência','observedAt',{type:'date',value:$('date').value||date});
 field(grid,'Classe sustentada','classSupport',{options:RARITY_CLASSES});
 box.append(grid);
 field(box,'Achado e justificativa do apoio à classe','finding',{type:'textarea'});
 field(box,'Conferi esta evidência','verified',{type:'checkbox'});
 const remove=el('button','Remover','secondary');remove.type='button';remove.onclick=()=>{box.remove();invalidate();};box.append(remove);box.addEventListener('input',invalidate);
 $('evidences').append(box);invalidate();
}
function addSingularity(){
 const box=el('fieldset'),id='s'+(++seq);box.dataset.id=id;box.append(el('legend','Singularidade'));
 field(box,'Tipo','kind',{options:SINGULARITY_KINDS.map(id=>({id,label:singularNames[id]}))});
 field(box,'Descrição','description',{type:'textarea'});field(box,'Evidência','evidence');
 field(box,'Data','observedAt',{type:'date',value:$('date').value||date});field(box,'Conferida','verified',{type:'checkbox'});
 const remove=el('button','Remover','secondary');remove.onclick=()=>box.remove();box.append(remove);$('singularities').append(box);
}
function values(box){
 const r={id:box.dataset.id};
 for(const input of box.querySelectorAll('[data-key]'))r[input.dataset.key]=input.type==='checkbox'?input.checked:input.value.trim();
 return r;
}
const evidence=()=>[...$('evidences').querySelectorAll('fieldset')].map(values);
function evaluate(){
 try{
  const data=assessRarity({editionId:$('edition').value.trim(),editionIdentityVerified:$('identity').checked,asOf:$('date').value,evidence:evidence()});
  assessment=data;review=null;$('result').hidden=false;$('review').hidden=!data.proposedClass;
  const metrics=$('metrics');metrics.replaceChildren(el('p','Classificação registrada: '+names[data.classification]),el('h3',data.proposedClass?'Proposta: '+names[data.proposedClass]:'Sem proposta suficiente',data.proposedClass?'ok':'warn'),
    el('p',data.qualifyingEvidence.length+' evidências qualificadas · '+data.independentFamilies+' famílias independentes'));
  if(!data.editionIdentityVerified)metrics.append(el('p','Identidade da edição ainda não conferida.','warn'));
  if(data.conflicting)metrics.append(el('p','As evidências sustentam classes divergentes. A revisão é obrigatória.','warn'));
  if(data.excludedEvidence.length){const list=el('ul');for(const e of data.excludedEvidence)list.append(el('li',e.id+': '+(reasons[e.reason]||e.reason)));metrics.append(list);}
  $('export').disabled=false;$('status').textContent='Avaliação concluída. Nenhum dado alterado.';
 }catch{$('status').textContent='Confira o identificador da edição, datas e evidências.';}
}
$('add').onclick=addEvidence;$('add-singularity').onclick=addSingularity;$('evaluate').onclick=evaluate;
for(const id of ['edition','identity','date'])$(id).addEventListener('input',invalidate);
$('record').onclick=()=>{
 try{
   review=recordRarityReview(assessment,{classification:assessment.proposedClass,reviewedAt:$('date').value,
     justification:$('reason').value,evidenceIds:assessment.qualifyingEvidence.map(e=>e.id)});
   $('status').textContent='Parecer manual registrado para exportação. Não gravado no catálogo.';
 }catch{$('status').textContent='Informe uma justificativa válida para o parecer.';}
};
$('reason').addEventListener('input',()=>{review=null;});
$('export').onclick=()=>{
 if(!assessment)return;
 try{
  const exemplarId=$('exemplar').value.trim();
  const singularities=[...$('singularities').querySelectorAll('fieldset')].map(values);
  const hasProfile=exemplarId||singularities.length||['history','sentiment','market','condition'].some(k=>$(k).value.trim());
  const profile=hasProfile?buildExemplarProfile({exemplarId,historicalValue:$('history').value,sentimentalValue:$('sentiment').value,
    commercialObservations:$('market').value,condition:$('condition').value,singularities}):null;
  const data={assessment,evidence:evidence(),review,exemplarProfile:profile};
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=el('a');a.href=url;a.download='bie-rarity-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 }catch{$('status').textContent='Confira o identificador e as evidências do perfil do exemplar.';}
};
addEvidence();

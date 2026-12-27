import {CLASSIFICATION_FIELDS,SOURCE_FAMILIES,assessClassification} from './bie-classification.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const labels=Object.fromEntries(CLASSIFICATION_FIELDS.map(f=>[f.id,f.label]));
const statusLabels={preserve:'Preservar cadastro',propose:'Proposta para revisão','review-conflict':'Conflito — revisar',insufficient:'Evidência insuficiente'};
const reasons={'unknown-field':'Campo desconhecido','different-scope-or-identity':'Identidade ou nível diferente','identity-not-verified':'Identidade não conferida','context-only':'Evidência contextual','unverified-evidence':'Evidência não conferida','invalid-evidence-date':'Data inválida','incomplete-evidence':'Evidência incompleta','unknown-source-family':'Origem não identificada','inconsistent-physical-evidence':'Tipo físico inconsistente','unknown-stance':'Posição não reconhecida'};
let seq=0,report=null,demo=false;
$('asOf').value=new Date().toISOString().slice(0,10);
function invalidate(){report=null;$('result').hidden=true;$('export').disabled=true;$('status').textContent='';}
function field(parent,label,key,{options,type='text',value=''}={}){
 const wrap=el('label',label),input=el(options?'select':type==='textarea'?'textarea':'input');
 input.dataset.key=key;
 if(options)for(const o of options){const option=el('option',o.label);option.value=o.id;input.append(option);}
 else if(type!=='textarea')input.type=type;
 if(type==='checkbox')input.checked=value===true;else input.value=value|| (options?options[0].id:'');
 wrap.append(input);parent.append(wrap);return input;
}
for(const f of CLASSIFICATION_FIELDS)field($('current'),f.label,f.id);
function addEvidence(v={}){
 const box=el('fieldset',null,'controls');box.dataset.id='e'+(++seq);box.append(el('legend','Evidência '+seq));
 const grid=el('div',null,'form-grid'),spec=CLASSIFICATION_FIELDS.find(f=>f.id===v.field)||CLASSIFICATION_FIELDS[0];
 const select=field(grid,'Campo','field',{options:CLASSIFICATION_FIELDS,value:spec.id});
 const scope=field(grid,'Nível documentado','scope',{options:[{id:'edition',label:'Edição'},{id:'work',label:'Obra'}],value:v.scope||spec.level});
 const target=field(grid,'Identificador documentado','targetId',{value:v.targetId||$(spec.level+'Id').value});
 select.onchange=()=>{const f=CLASSIFICATION_FIELDS.find(x=>x.id===select.value);scope.value=f.level;target.value='';};
 field(grid,'Valor explícito','value',{value:v.value});
 field(grid,'Origem da fonte','sourceFamily',{options:SOURCE_FAMILIES,value:v.sourceFamily});
 field(grid,'Tipo','kind',{options:[{id:'catalog',label:'Catálogo'},{id:'publisher-document',label:'Documento da editora'},{id:'physical-document',label:'Documento físico'},{id:'bibliographic-study',label:'Estudo bibliográfico'},{id:'context',label:'Apenas contextual'}],value:v.kind});
 field(grid,'Fonte','source',{value:v.source});field(grid,'Referência','reference',{value:v.reference});
 field(grid,'Data','observedAt',{type:'date',value:v.observedAt||$('asOf').value});
 field(grid,'Posição','stance',{options:[{id:'support',label:'Sustenta o valor'},{id:'contradict',label:'Contradiz o valor'}],value:v.stance});
 box.append(grid);
 field(box,'Achado documentado','finding',{type:'textarea',value:v.finding});
 field(box,'Conferi a evidência e sua origem','verified',{type:'checkbox',value:v.verified});
 const remove=el('button','Remover evidência');remove.type='button';remove.onclick=()=>{box.remove();invalidate();};box.append(remove);
 $('evidence').append(box);invalidate();
}
function values(parent){return Object.fromEntries([...parent.querySelectorAll('[data-key]')].map(input=>[input.dataset.key,input.type==='checkbox'?input.checked:input.value.trim()]));}
$('add').onclick=()=>addEvidence();
$('example').onclick=()=>{
 if(($('evidence').children.length||$('workId').value||$('editionId').value||Object.values(values($('current'))).some(Boolean))&&!window.confirm('Substituir o ensaio atual por dados fictícios?'))return;
 demo=true;$('demo').hidden=false;
 $('workId').value='DEMO-OBRA';$('editionId').value='DEMO-EDICAO';$('workVerified').checked=$('editionVerified').checked=true;
 for(const input of $('current').querySelectorAll('input'))input.value='';
 $('current').querySelector('[data-key="cdd"]').value='000';
 $('evidence').replaceChildren();
 for(const sourceFamily of ['open-library','cbl'])addEvidence({field:'genres',scope:'work',targetId:'DEMO-OBRA',value:'Fantasia',sourceFamily,kind:'catalog',source:'Fonte fictícia — '+sourceFamily,reference:'SIMULAÇÃO — não é registro real',finding:'Exemplo sintético de concordância entre famílias.',stance:'support',verified:true});
 addEvidence({field:'cdd',scope:'edition',targetId:'DEMO-EDICAO',value:'999',sourceFamily:'physical',kind:'physical-document',source:'Ficha fictícia',reference:'SIMULAÇÃO',finding:'Valor fictício para demonstrar preservação.',stance:'support',verified:true});
};
$('clear').onclick=()=>{
 if(!window.confirm('Limpar os dados deste ensaio?'))return;
 demo=false;$('demo').hidden=true;
 $('workId').value=$('editionId').value='';
 $('workVerified').checked=$('editionVerified').checked=false;
 for(const input of $('current').querySelectorAll('input'))input.value='';
 $('evidence').replaceChildren();invalidate();
};
document.addEventListener('input',invalidate);
$('evaluate').onclick=()=>{
 try{
  const current=values($('current'));
  for(const f of CLASSIFICATION_FIELDS)if(f.multiple)current[f.id]=current[f.id].split(';').map(v=>v.trim()).filter(Boolean);
  report=assessClassification({workId:$('workId').value,editionId:$('editionId').value,workIdentityVerified:$('workVerified').checked,editionIdentityVerified:$('editionVerified').checked,asOf:$('asOf').value,current,evidence:[...$('evidence').children].map(box=>({id:box.dataset.id,...values(box)}))});
  report.simulation=demo;
  $('decisions').replaceChildren();
  for(const row of report.fields){
   const item=el('div',null,'controls');item.append(el('strong',labels[row.field]+' — '+statusLabels[row.state]));
   if(row.current.length)item.append(el('p','Cadastro preservado: '+row.current.join('; ')));
   if(row.proposed.length)item.append(el('p','Proposta: '+row.proposed.join('; ')));
   if(row.conflicting)item.append(el('p','Evidências divergentes. Revisão humana necessária.'));
   for(const c of row.candidates)item.append(el('p',c.value+' — '+statusLabels[c.decision.state]+' · '+c.independentFamilies.length+' família(s) · evidências '+c.evidenceIds.join(', '),'field-help'));
   $('decisions').append(item);
  }
  $('shelves').replaceChildren(...(report.shelfSuggestions.length?report.shelfSuggestions.map(s=>el('p',labels[s.field]+': '+s.value+' — '+(s.basis==='existing'?'cadastro':'proposta'))):[el('p','Nenhuma sugestão.')]));
  $('excluded').replaceChildren(...(report.excludedEvidence.length?report.excludedEvidence.map(e=>el('p',e.id+' — '+reasons[e.reason])):[el('p','Nenhuma evidência excluída.')]));
  $('result').hidden=false;$('export').disabled=false;$('status').textContent='Avaliação concluída. Nenhum dado gravado.';
 }catch(e){invalidate();$('status').textContent='Não foi possível avaliar. Confira os identificadores, datas e evidências.';}
};
$('export').onclick=()=>{
 if(!report)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
 const a=el('a');a.href=url;a.download='bie-classification-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};

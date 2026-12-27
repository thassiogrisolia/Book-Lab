import {assessRelations,RELATION_TYPES,NODE_TYPES} from './bie-relations.mjs';
import {exampleRelations} from './bie-relations-fixtures.mjs';
import {SOURCE_FAMILIES} from './bie-classification.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const types={'expression-of':'Expressão de','edition-of':'Edição de','printing-of':'Impressão de','exemplar-of':'Exemplar de','title-of':'Título de','translation-of':'Tradução de','follows':'Continuação de','member-of':'Membro de','in-universe':'Pertence ao universo','possible-duplicate':'Possível duplicidade','distinct-copy':'Exemplar distinto de'};
const states={preserve:'Preservar vínculo',propose:'Proposta para revisão','review-conflict':'Conflito — revisar','review-duplicate':'Possível duplicidade — revisar',insufficient:'Evidência insuficiente'};
const slots={present:'Presente (inclusive empréstimo)','not-in-declared-inventory':'Não localizado no inventário declarado',unconfirmed:'Situação não confirmada'};
const why={'invalid-endpoints-or-type':'Tipo ou identidade incompatível','identity-unverified':'Identidade não conferida','unverified-evidence':'Evidência não conferida','invalid-date':'Data inválida','context-only':'Somente contextual','unknown-source-family':'Origem não identificada','physical-source-mismatch':'Origem física incompatível','incomplete-evidence':'Evidência incompleta','invalid-stance':'Posição inválida','invalid-existing-edge':'Vínculo registrado inválido','existing-parent-conflict':'Múltiplos vínculos de identidade registrados','existing-cycle':'Ciclo registrado','contradictory-evidence':'Evidência contraditória','multiple-parents':'Múltiplos vínculos de identidade','opposed-copy-relations':'Evidência de duplicidade e distinção incompatíveis','cycle':'Ciclo na relação','physical-distinction-and-confirmed-edition-required':'Requer distinção física e edição confirmada','same-isbn-not-proof-of-duplicate':'ISBN igual não prova duplicidade'};
let report=null,demo=false,loadGeneration=0;
$('types').textContent='Tipos de nó: '+NODE_TYPES.join(', ')+'. Tipos de vínculo: '+Object.keys(RELATION_TYPES).join(', ')+'. Famílias de fonte: '+SOURCE_FAMILIES.map(f=>f.id).join(', ')+'.';
function invalidate(){report=null;$('result').hidden=true;$('export').disabled=true;$('status').textContent='';}
function setData(data,simulation=false){loadGeneration++;demo=simulation;$('demo').hidden=!demo;$('input').value=JSON.stringify(data,null,2);invalidate();}
function blank(){return {asOf:new Date().toISOString().slice(0,10),inventoryComplete:false,nodes:[],existing:[],evidence:[],manifests:[]};}
$('example').onclick=()=>{if(window.confirm('Substituir a entrada atual pelo exemplo fictício?'))setData(exampleRelations(),true);};
$('clear').onclick=()=>{if(window.confirm('Limpar a entrada atual?'))setData(blank());};
$('input').oninput=()=>{loadGeneration++;invalidate();};
$('file').onchange=async()=>{
 const file=$('file').files[0],generation=++loadGeneration;
 try{
  if(!file)return;
  if(file.size>2*1024*1024)throw Error('size');
  const data=JSON.parse(await file.text());if(generation!==loadGeneration)return;
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('object');
  setData(data,data.simulation===true);
 }catch{if(generation===loadGeneration)$('status').textContent='Arquivo inválido ou acima de 2 MiB.';}
 finally{$('file').value='';}
};
function render(){
 const names=new Map(report.nodes.map(n=>[n.id,n.label]));
 const name=id=>names.get(id)||String(id);
 const describe=e=>name(e.from)+' — '+(types[e.type]||e.type)+' → '+name(e.to);
 const rows=(id,items,fallback)=>$(id).replaceChildren(...(items.length?items:[el('p',fallback,'field-help')]));
 rows('metrics',[[report.nodes.length,'Entidades'],[report.preserved.length,'Vínculos registrados'],[report.decisions.filter(d=>d.state==='propose').length,'Propostas'],[report.duplicateHints.length,'Grupos de ISBN em revisão']].map(([n,label])=>{const x=el('div',null,'controls');x.append(el('h2',String(n)),el('p',label));return x;}),'Sem dados.');
 rows('graph',report.preserved.map(e=>el('p',describe(e)+' — '+(e.verified&&e.reference?'registrado como conferido':'não conferido'))),'Nenhum vínculo registrado.');
 rows('decisions',report.decisions.map(d=>{const panel=el('div',null,'controls');panel.append(el('strong',describe(d)),el('p',states[d.state]+(d.conflicting?' · divergência':'')+' · '+(why[d.reason]||d.reason)),el('p',d.independentFamilies.length+' família(s) de apoio','field-help'));for(const evidence of [...d.support,...d.contradict])panel.append(el('p',evidence.source+' — '+evidence.reference+' — '+evidence.finding,'field-help'));return panel;}),'Nenhuma proposta documentada.');
 rows('duplicates',report.duplicateHints.map(d=>el('p',d.isbn+' — '+d.editionIds.map(name).join(' / ')+' — verificar, não mesclar')),'Nenhum grupo de ISBN repetido.');
 rows('collections',report.collections.map(c=>{const panel=el('div',null,'controls');panel.append(el('strong',name(c.collectionId)),el('p',c.manifestComplete?'Lista declarada completa e conferida':'Lista parcial ou não conferida','field-help'));for(const s of c.slots)panel.append(el('p',s.id+' — '+s.label+' — '+slots[s.state]+(s.copies.length?' ('+s.copies.length+' exemplar(es))':'')));return panel;}),'Nenhuma lista documentada.');
 rows('issues',[...report.issues.map(x=>el('p',(why[x.reason]||x.reason)+(x.edge?' — '+describe(x.edge):''))),...report.excludedEvidence.map(x=>el('p',x.id+' — '+(why[x.reason]||x.reason))),...report.unresolvedExemplars.map(id=>el('p','Exemplar sem vínculo de obra confirmado: '+name(id))),...(!report.inventoryComplete?[el('p','Inventário não declarado completo: nenhuma ausência será inferida.')]:[])],'Nenhum alerta.');
}
$('evaluate').onclick=()=>{
 try{const data=JSON.parse($('input').value);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('object');report=assessRelations(data);report.simulation=demo||data.simulation===true;render();$('result').hidden=false;$('export').disabled=false;$('status').textContent='Avaliação concluída. Nenhum dado gravado.';}
 catch{invalidate();$('status').textContent='Entrada inválida: confira IDs únicos, tipos, datas e estrutura JSON.';}
};
$('export').onclick=()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='bie-relations-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
setData(blank());

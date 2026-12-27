import {auditIntegrity,PRIORITIES} from './bie-integrity.mjs';
import {integrityExample} from './bie-integrity-fixtures.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const labels={critical:'Crítica',high:'Alta',medium:'Média',low:'Baixa'};
const cats={identity:'Identidade',metadata:'Metadados',classification:'Classificação',isbn:'ISBN',inventory:'Inventário',cover:'Capas',relations:'Relações',collections:'Coleções',rarity:'Raridade',reports:'Relatórios'};
let books=null,reports=[],demo=false,result=null,limit=60,bookGeneration=0,reportGeneration=0,busyBooks=false,busyReports=false;
const resetResult=()=>{result=null;$('result').hidden=true;$('export').disabled=true;$('status').textContent='';$('audit').disabled=books===null||busyBooks||busyReports;};
function setDemo(v){demo=v;$('demo').hidden=!v;}
function clear(){bookGeneration++;reportGeneration++;busyBooks=busyReports=false;books=null;reports=[];setDemo(false);$('books').value=$('reports').value='';$('book-status').textContent='Nenhum arquivo carregado.';$('report-status').textContent='Nenhum relatório carregado.';resetResult();}
async function loadFile(input,kind){
 const file=input.files[0];if(!file)return;
 const isBooks=kind==='books',generation=isBooks?++bookGeneration:++reportGeneration;
 if(isBooks){busyBooks=true;books=null;reports=[];reportGeneration++;busyReports=false;$('reports').value='';$('report-status').textContent='Nenhum relatório carregado.';setDemo(false);}
 else{busyReports=true;reports=[];}
 const status=$(isBooks?'book-status':'report-status');status.textContent='Lendo arquivo local…';resetResult();
 const current=()=>generation===(isBooks?bookGeneration:reportGeneration);
 try{
  if(file.size>(isBooks?110*1024*1024:12*1024*1024))throw Error('size');
  const parsed=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  const items=isBooks?(Array.isArray(parsed)?parsed:parsed?.books):parsed;
  if(!Array.isArray(items))throw Error('format');
  if(!current())return;
  if(isBooks){books=items;setDemo(parsed?.simulation===true);status.textContent=items.length+' fichas carregadas.';}
  else{reports=items;status.textContent=items.length+' relatórios carregados.';}
 }catch{if(current())status.textContent='Arquivo inválido ou acima do limite de tamanho.';}
 finally{if(current()){if(isBooks)busyBooks=false;else busyReports=false;input.value='';resetResult();}}
}
$('books').onchange=()=>loadFile($('books'),'books');
$('reports').onchange=()=>loadFile($('reports'),'reports');
$('example').onclick=()=>{if((books!==null||busyBooks||busyReports||reports.length)&&!confirm('Substituir dados atuais pelo exemplo fictício?'))return;clear();const data=integrityExample();books=data.books;reports=data.reports;setDemo(true);$('book-status').textContent=books.length+' fichas fictícias.';$('report-status').textContent=reports.length+' relatório fictício.';resetResult();};
$('clear').onclick=()=>{if(confirm('Limpar dados locais do ensaio?'))clear();};
$('trash').onchange=resetResult;
function renderQueue(){
 if(!result)return;
 const map=new Map(result.records.map(r=>[r.key,r]));
 const term=$('query').value.trim().toLocaleLowerCase('pt-BR'),priority=$('priority').value,category=$('category').value;
 const rows=result.queue.filter(q=>(!priority||q.priority===priority)&&(!category||q.category===category)&&(!term||[q.message,q.code,...q.recordKeys.map(k=>{const r=map.get(k);return (r?.id||'')+' '+(r?.title||'');})].join(' ').toLocaleLowerCase('pt-BR').includes(term)));
 $('match').textContent=rows.length+' alertas correspondentes.';
 $('queue').replaceChildren(...rows.slice(0,limit).map(q=>{
  const box=el('div',null,'controls');box.append(el('strong',labels[q.priority]+' · '+(cats[q.category]||q.category)),el('p',q.message));
  if(q.recordKeys.length)box.append(el('p',q.recordKeys.map(k=>{const r=map.get(k);return (r?.id||k)+(r?.title?' — '+r.title:'');}).join(' / '),'field-help'));
  box.append(el('p','Origem: '+q.origin+(q.detailCount>1?' · '+q.detailCount+' ocorrências no alerta':''),'field-help'));return box;
 }));
 $('more').hidden=rows.length<=limit;
}
function render(){
 const s=result.summary;
 $('metrics').replaceChildren(...PRIORITIES.map(p=>{const card=el('div',null,'module');card.append(el('strong',String(s.counts[p])),el('p',labels[p]));return card;}));
 $('scope').textContent=s.reviewedRecords+' fichas analisadas · '+s.affectedRecords+' com alertas · '+s.skippedTrash+' na lixeira ignoradas · '+Object.values(s.moduleReports).reduce((a,b)=>a+b,0)+' relatórios reconhecidos.';
 $('category').replaceChildren(el('option','Todas'));
 $('category').firstChild.value='';
 for(const c of [...new Set(result.queue.map(q=>q.category))]){const option=el('option',cats[c]||c);option.value=c;$('category').append(option);}
 $('priority').value='';$('query').value='';limit=60;renderQueue();
}
for(const id of ['priority','category','query'])$(id).addEventListener('input',()=>{limit=60;renderQueue();});
$('more').onclick=()=>{limit+=60;renderQueue();};
$('audit').onclick=()=>{
 try{result=auditIntegrity(books,{reports,includeTrash:$('trash').checked,simulation:demo});result.simulation=demo;render();$('result').hidden=false;$('export').disabled=false;$('status').textContent='Auditoria concluída. Nenhum dado alterado.';}
 catch{resetResult();$('status').textContent='Não foi possível auditar os dados locais.';}
};
$('export').onclick=()=>{if(!result)return;const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='bie-integrity-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

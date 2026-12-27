import {auditIntegrity,PRIORITIES} from './bie-integrity.mjs';
import {buildBiePanel} from './bie-panel.js';
import {knownISBN,bibliographicText} from './covers.js';
import {READING_STATES,RARITY_LABELS,readingStatus,readingSummary,rarityClass,readingGroup,planReading,planUnlinkReading,searchProposals,classificationProposals,planMetadata,planRarity,planUndo,relationGapSuggestions} from './bie-production.mjs';
import {LAB_MODULES} from './bie-lab-registry.mjs';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=String(text);if(cls)e.className=cls;return e;};
const button=(label,fn)=>{const b=el('button',label,'button button-outline');b.type='button';b.onclick=fn;return b;};
const section=(label,description)=>{const s=el('section',null,'bie-work-section');s.append(el('h3',label));if(description)s.append(el('p',description,'field-help'));return s;};
const labels={critical:'Crítica',high:'Alta',medium:'Média',low:'Baixa'};
const fieldLabels={'work.title':'Título','work.language':'Idioma','work.subjects':'Assuntos','work.subsubjects':'Subassuntos','work.genres':'Gêneros','work.collection':'Coleção','work.universe':'Universo','work.volume':'Volume','edition.publisher':'Editora','edition.year':'Ano','edition.pages':'Páginas','edition.cdd':'CDD','edition.cdu':'CDU','work.bieReading':'Leitura','edition.bieRarity':'Raridade'};
const text=x=>Array.isArray(x)?x.join('; '):x==null?'—':typeof x==='object'?x.status||RARITY_LABELS[x.classification]||'registro':String(x);
const name=b=>(b?.work?.title||'Título a conferir')+' · '+b.id;
function selectLabel(label,control){const box=el('label',label,'editor-field');box.append(control);return box;}
function option(select,value,label){const o=el('option',label);o.value=value;select.append(o);}
function download(report){const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='book-lab-integrity.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function buildBieWorkspace({getBooks,getMeta,active,commit,commitGaps,commitRelations,openBook,initialId=''}){
 const root=el('div',null,'bie-workspace'),status=el('p','','field-help');status.setAttribute('aria-live','polite');
 let disposed=false,panel=null,report=null,proposalRows=[],busy=false,request=0;
 const live=()=>!disposed&&active(),books=()=>getBooks().filter(b=>!b.workflow?.trashedAt),book=()=>books().find(b=>b.id===choose.value);
 const say=s=>{if(!disposed)status.textContent=s;};
 const selectSection=section('Obra e edição em revisão','Selecione uma ficha. As alterações exigem confirmação e são sincronizadas pelo Book Lab.');
 const choose=el('select');option(choose,'','Selecione uma ficha…');
 for(const b of [...books()].sort((a,b)=>name(a).localeCompare(name(b),'pt-BR',{numeric:true})))option(choose,b.id,name(b));
 if(books().some(b=>b.id===initialId))choose.value=initialId;
 selectSection.append(selectLabel('Ficha',choose),button('Abrir ficha completa',()=>{if(live()&&book())openBook(book().id);}));
 const audit=section('Auditoria do acervo','Diagnóstico local, sem consultas às fontes nem transmissão do catálogo.');
 const auditOutput=el('div'),auditPriority=el('select');option(auditPriority,'','Todas as prioridades');for(const p of PRIORITIES)option(auditPriority,p,labels[p]);
 const auditSearch=el('input');auditSearch.type='search';auditSearch.placeholder='Título, código ou alerta';
 const auditMore=button('Mostrar mais',()=>{auditLimit+=50;drawAudit();});auditMore.hidden=true;
 let auditLimit=50;
 const exportButton=button('Exportar relatório',()=>{if(live()&&report)download(report);});exportButton.disabled=true;
 function drawAudit(){
  if(!report||!live())return;
  const map=new Map(report.records.map(r=>[r.key,r])),q=auditSearch.value.trim().toLocaleLowerCase('pt-BR');
  const rows=report.queue.filter(r=>(!auditPriority.value||r.priority===auditPriority.value)&&(!q||[r.message,...r.recordKeys.map(k=>{const b=map.get(k);return (b?.title||'')+' '+(b?.id||'');})].join(' ').toLocaleLowerCase('pt-BR').includes(q)));
  auditOutput.replaceChildren(el('p',report.summary.reviewedRecords+' fichas · '+report.summary.affectedRecords+' com alertas · '+rows.length+' alertas no filtro','field-help'));
  const counts=el('div',null,'bie-work-metrics');for(const p of PRIORITIES){const card=el('div',null,'bie-metric');card.append(el('strong',report.summary.counts[p]),el('span',labels[p]));counts.append(card);}auditOutput.append(counts);
  for(const r of rows.slice(0,auditLimit)){
   const line=el('article',null,'bie-work-row');line.append(el('strong',labels[r.priority]+' · '+r.message));
   for(const k of r.recordKeys){const b=map.get(k);if(!b)continue;const a=button((b.title||'Ficha')+' · '+b.id,()=>{if(live()&&books().some(x=>x.id===b.id)){choose.value=b.id;refreshSelection();selectSection.scrollIntoView({block:'start'});}});line.append(a);}auditOutput.append(line);
  }
  if(!rows.length)auditOutput.append(el('p','Nenhum alerta no filtro. Ausência de alertas não certifica a exatidão.','field-help'));
  auditMore.hidden=rows.length<=auditLimit;
 }
 audit.append(button('Auditar acervo atual',()=>{if(!live())return;report=auditIntegrity(getBooks(),{reports:[]});auditLimit=50;exportButton.disabled=false;drawAudit();}),exportButton,selectLabel('Prioridade',auditPriority),selectLabel('Buscar alerta',auditSearch),auditOutput,auditMore);
 auditPriority.onchange=()=>{auditLimit=50;drawAudit();};auditSearch.oninput=()=>{auditLimit=50;drawAudit();};

 const reading=section('Gestão de leitura','Vínculos entre fichas são manuais. Não agrupamos obras somente pelo título ou pelo ISBN.');
 const readingCounts=el('p','','field-help'),readingCurrent=el('p','','field-help'),readingStatusInput=el('select');
 for(const state of READING_STATES)option(readingStatusInput,state,state);
 const readingFind=el('input');readingFind.type='search';readingFind.placeholder='Pesquisar outra edição ou exemplar para vincular';
 const readingMatches=el('div'),selected=new Set();
 function drawReading(){
  const all=books(),b=book(),s=readingSummary(all);
  readingCounts.textContent=s.works+' grupos de leitura (fichas não vinculadas contam separadamente) · '+s.counts.Lido+' lidos · '+s.counts['Não lido']+' não lidos · '+s.counts['Não informado']+' não informados · '+s.counts['A conferir']+' a conferir';
  readingCurrent.textContent=b?'Situação: '+readingStatus(b,all)+' · vínculo '+readingGroup(b):'Selecione a ficha de uma obra.';
  const term=readingFind.value.trim().toLocaleLowerCase('pt-BR');
  const others=term?all.filter(x=>x.id!==b?.id&&name(x).toLocaleLowerCase('pt-BR').includes(term)).slice(0,40):[];
  readingMatches.replaceChildren();
  if(selected.size)readingMatches.append(el('p','Outras fichas selecionadas: '+[...selected].map(id=>{const x=all.find(b=>b.id===id);return x?name(x):id;}).join(' / '),'field-help'));
  for(const x of others){const check=el('input');check.type='checkbox';check.checked=selected.has(x.id);check.onchange=()=>{if(check.checked)selected.add(x.id);else selected.delete(x.id);drawReading();};const l=el('label',null,'bie-checkbox');l.append(check,document.createTextNode(name(x)));readingMatches.append(l);}
 }
 readingFind.oninput=drawReading;
 reading.append(readingCounts,readingCurrent,selectLabel('Situação da obra',readingStatusInput),selectLabel('Vincular outros registros confirmados da mesma obra (opcional)',readingFind),readingMatches,button('Salvar leitura',async()=>{
  if(!live()||busy||!book())return;
  try{const p=planReading(getBooks(),[book().id,...selected],readingStatusInput.value);if(!p.changes.length){say('Nenhuma mudança necessária.');return;}
   const ids=p.changes.map(c=>c.recordId);
   if(!confirm('Registrar '+readingStatusInput.value+' para '+ids.length+' ficha(s) do vínculo de obra confirmado? Nenhuma ficha será mesclada.'))return;
   await apply(p);
  }catch(e){say(e.message);}
 }));
 reading.append(button('Desvincular esta ficha da obra',async()=>{if(!live()||busy||!book())return;try{const p=planUnlinkReading(getBooks(),book().id);if(confirm('Desvincular esta ficha dos demais registros de leitura?'))await apply(p);}catch(e){say(e.message);}}));
 const search=section('Pesquisa bibliográfica','Somente título, autor e ISBN são consultados após a sua ação. Propostas nunca substituem campos preenchidos.');
 const searchPanel=el('div'),proposals=el('div');
 function drawProposals(rows,source){
  proposalRows=rows;proposals.replaceChildren(el('h4',source));
  if(!rows.length){proposals.append(el('p','Nenhuma proposta para preenchimento seguro.','field-help'));return;}
  const chosen=new Set();
  for(const [i,c] of rows.entries()){
   const check=el('input');check.type='checkbox';check.onchange=()=>{if(check.checked)chosen.add(i);else chosen.delete(i);};
   const label=el('label',null,'bie-checkbox');label.append(check,document.createTextNode((fieldLabels[c.path]||c.path)+': '+text(c.before)+' → '+text(c.after)+' · '+c.source));proposals.append(label);
  }
  proposals.append(button('Aplicar propostas selecionadas',async()=>{
   if(!live()||busy||!book()||!chosen.size)return;
   try{const plan=planMetadata(book(),rows.filter((_,i)=>chosen.has(i)));if(!confirm('Aplicar '+plan.changes.length+' preenchimento(s) conferido(s), com histórico de reversão?'))return;await apply(plan);}catch(e){say(e.message);}
  }));
 }
 search.append(searchPanel,proposals);
 const imports=section('Classificação, raridade e relações','Use os laboratórios vinculados. Para Classification e Rarity, informe exatamente o código da ficha selecionada. Relatórios fictícios não são aceitos.');
 const reportType=el('select');for(const [v,l] of [['classification','BIE Classification — relatório JSON'],['rarity','BIE Rarity — parecer JSON'],['relations','BIE Relations — entrada JSON documentada']])option(reportType,v,l);
 const reportFile=el('input');reportFile.type='file';reportFile.accept='.json,application/json';
 const importResult=el('div');const savedRelations=getMeta()?.bieRelationsReviews||[];imports.append(el('p',savedRelations.length+' revisões relacionais registradas neste acervo.','field-help'));imports.append(selectLabel('Tipo',reportType),selectLabel('Arquivo privado',reportFile),importResult);
 reportType.onchange=()=>{request++;importResult.replaceChildren();reportFile.value='';};
 reportFile.onchange=async()=>{
  const file=reportFile.files?.[0],generation=++request,selectedId=choose.value,kind=reportType.value;reportFile.value='';importResult.replaceChildren();
  if(!file||!live())return;
  try{
   if(file.size>8*1024*1024)throw Error('Arquivo acima de 8 MiB.');
   const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));if(!live()||generation!==request||selectedId!==choose.value)return;
   if(kind==='relations'){
    const result=relationGapSuggestions(getBooks(),data);
    importResult.append(el('p',result.relations.decisions.length+' decisões · '+result.relations.issues.length+' alertas · '+result.suggestions.length+' coleções com lacunas documentadas.'));
    const approved=new Set();
    for(const [i,d] of result.relations.decisions.entries()){
     const row=el('label',null,'bie-checkbox'),check=el('input');check.type='checkbox';check.disabled=d.state!=='propose';check.onchange=()=>{if(check.checked)approved.add(i);else approved.delete(i);};
     const title=id=>result.relations.nodes.find(n=>n.id===id)?.label||id;
     row.append(check,document.createTextNode(title(d.from)+' — '+d.type+' → '+title(d.to)+' · '+d.state));importResult.append(row);
    }
    if(commitRelations)importResult.append(button('Registrar revisão de relações',async()=>{
     if(!live()||busy||generation!==request)return;
     if(!confirm('Registrar o grafo documentado e os vínculos selecionados? Isso não mescla fichas nem altera a posse.'))return;
     try{await commitRelations({policy:result.relations.policy,asOf:result.relations.asOf,nodes:result.relations.nodes,existing:result.relations.preserved,approved:[...approved].map(i=>result.relations.decisions[i]),issues:result.relations.issues});say('Revisão de relações registrada.');}catch(e){say(e.message);}
    }));
    for(const s of result.suggestions)importResult.append(el('p',s.collection+': '+s.not_recorded_in_inventory.join('; ')+' · '+s.source,'field-help'));
    if(result.suggestions.length)importResult.append(button('Registrar lacunas documentadas na biblioteca',async()=>{
     if(!live()||busy||generation!==request)return;
     if(!confirm('Registrar as lacunas exibidas? Confirme a lista, a coleção e que o inventário do relatório corresponde ao acervo atual. As referências anteriores serão preservadas.'))return;
     try{const fresh=relationGapSuggestions(getBooks(),data);if(JSON.stringify(fresh.suggestions)!==JSON.stringify(result.suggestions))throw Error('O acervo mudou. Recarregue o documento.');await commitGaps(fresh.suggestions);say('Lacunas registradas.');}catch(e){say(e.message);}
    }));
    return;
   }
   const b=book();if(!b)throw Error('Selecione a ficha correspondente.');
   if(kind==='classification'){drawProposals(classificationProposals(b,data),'Propostas de classificação');importResult.append(el('p','Confira as propostas na seção Pesquisa bibliográfica.','field-help'));return;}
   const p=planRarity(b,data);
   importResult.append(el('p','Parecer: '+RARITY_LABELS[p.changes[0].after.classification]+' · '+p.changes[0].after.justification));
   importResult.append(button('Registrar parecer de raridade',async()=>{if(!live()||busy||generation!==request)return;if(confirm('Confirmar a classificação desta edição com as evidências apresentadas?'))await apply(p);}));
  }catch(e){if(live()&&generation===request)importResult.append(el('p',e.message,'field-help'));}
 };
 const history=section('Histórico e reversão','Restabelece a última alteração bibliográfica quando seus campos não tiveram novas edições. Leitura é alterada no vínculo completo.');
 const historyOutput=el('div');
 history.append(historyOutput,button('Reverter última alteração BIE',async()=>{
  if(!live()||busy||!book())return;
  try{const p=planUndo(book());if(confirm('Restaurar os valores anteriores desta operação?'))await apply(p);}catch(e){say(e.message);}
 }));
 const labs=section('Ferramentas de validação','Painéis independentes. Nenhuma ficha ou foto privada é enviada a eles automaticamente.');
 const labLinks=el('div',null,'bie-work-links');
 for(const mod of LAB_MODULES.filter(m=>m.id!=='integrity')){
  const a=el('a',mod.title,'button button-outline');a.href='./'+mod.href;a.target='_blank';a.rel='noopener noreferrer';labLinks.append(a);
 }
 labs.append(labLinks);
 async function apply(p){
  if(!live()||busy)return;
  busy=true;try{await commit(p);say('Alteração salva. Sincronização privada programada.');}catch(e){say(e.message||'Não foi possível salvar.');}finally{busy=false;}
 }
 function refreshSelection(){
  request++;panel?.cancel();panel=null;proposalRows=[];proposals.replaceChildren();searchPanel.replaceChildren();importResult.replaceChildren();reportFile.value='';
  selected.clear();readingFind.value='';const b=book();
  if(b){
   const all=books(),s=readingStatus(b,all);readingStatusInput.value=READING_STATES.includes(s)?s:'Não informado';
   const fixedId=b.id;
   const query=()=>({title:bibliographicText(b.work?.title),author:(b.work?.authors||[]).map(bibliographicText).filter(Boolean).join('; '),isbn:knownISBN(b)});
   const snapshot=JSON.stringify(query());
   const currentQuery=()=>{const x=book();return x?JSON.stringify({title:bibliographicText(x.work?.title),author:(x.work?.authors||[]).map(bibliographicText).filter(Boolean).join('; '),isbn:knownISBN(x)}):'';};
   panel=buildBiePanel({active:()=>live()&&choose.value===fixedId&&currentQuery()===snapshot,readRecord:query,onReport:r=>{if(live()&&choose.value===fixedId&&currentQuery()===snapshot)drawProposals(searchProposals(book(),r),'Propostas bibliográficas');}});
   panel.element.open=true;searchPanel.append(panel.element);
   historyOutput.replaceChildren(el('p','Raridade da edição: '+RARITY_LABELS[rarityClass(b)],'field-help'));
   for(const h of (b.workflow?.bieHistory||[]).slice(-5).reverse())historyOutput.append(el('p',h.at+' · '+h.kind+': '+(h.changes||[]).map(c=>fieldLabels[c.path]||c.path).join(', '),'field-help'));
  }else historyOutput.replaceChildren(el('p','Selecione uma ficha.','field-help'));
  drawReading();
 }
 choose.onchange=refreshSelection;root.append(selectSection,status,audit,reading,search,imports,history,labs);refreshSelection();
 return {element:root,dispose:()=>{disposed=true;request++;panel?.cancel();panel=null;root.replaceChildren();},selectedId:()=>choose.value};
}

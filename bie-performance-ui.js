import {summarizePerformance,comparePerformance} from './bie-performance.mjs';
const $=id=>document.getElementById(id);
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e;};
const pct=n=>n==null?'—':(n*100).toFixed(1)+'%';
const ms=n=>n==null?'—':n.toLocaleString('pt-BR')+' ms';
const labels={title:'Título',publisher:'Editora',date:'Ano',pages:'Páginas',language:'Idioma',isbn:'ISBN',authors:'Autoria'};
function card(label,value,r=null){
  const c=make('div','metric');c.append(make('span','',label),make('strong','',value));
  if(r!=null){const track=make('div','track'),bar=make('div','bar');bar.style.width=(r*100)+'%';track.append(bar);c.append(track);}
  return c;
}
function table(headers,rows){
  const wrapper=make('div','scroll'),t=make('table'),head=make('tr');
  for(const text of headers)head.append(make('th','',text));const thead=make('thead');thead.append(head);t.append(thead);
  const body=make('tbody');for(const values of rows){const tr=make('tr');for(const v of values)tr.append(make('td','',v));body.append(tr);}
  t.append(body);wrapper.append(t);return wrapper;
}
function render(v,index){
  const node=make('section','report'),q=v.quality,c=v.cases;
  node.append(make('h2','','Relatório '+(index+1)+' · '+v.mode),make('p','','Core '+(v.corePolicy||'não informado')));
  const cards=make('div','cards');
  cards.append(card('Precisão',pct(q.precision),q.precision),card('Cobertura',pct(q.coverage),q.coverage),
    card('Campos avaliáveis',q.verified),card('Latência mediana',ms(v.latency.medianMs)),
    card('Latência P95',ms(v.latency.p95Ms)),card('Consultas verificadas',v.sources.usable+'/'+v.sources.total));
  node.append(cards,make('p','','Acertos: '+q.correct+' · Erros: '+q.incorrect+' · Inconclusivos: '+q.inconclusive),
    make('p','','Consultas: '+c.processed+' · Falhas: '+c.failed+' · Erros de fontes: '+c.withSourceErrors+' · Divergências de identidade: '+c.withIdentityConflicts+' · Divergências de campos: '+c.withFieldConflicts+' · Evidências parciais: '+c.withPartialEvidence));
  node.append(make('h3','','Qualidade por campo'),table(['Campo','Acertos','Erros','Inconclusivos','Precisão','Cobertura'],
    v.fields.map(f=>[labels[f.field]||f.field,f.correct,f.incorrect,f.inconclusive,pct(f.precision),pct(f.coverage)])));
  node.append(make('h3','','Disponibilidade das consultas'),table(['Consulta','HTTP','Resultado','Latência'],
    v.sources.probes.map(p=>[p.source,p.status??'—',p.usable?'Disponível':'Indisponível',ms(p.latencyMs)])));
  return node;
}
let generation=0;
$('reports').addEventListener('change',async()=>{
  const current=++generation,files=[...$('reports').files];
  $('results').replaceChildren();$('comparison').replaceChildren();$('status').textContent='';
  if(!files.length)return;
  if(files.length>2||files.some(f=>f.size>50*1024*1024)){$('status').textContent='Selecione até dois arquivos JSON de no máximo 50 MB cada.';return;}
  try{
    const reports=await Promise.all(files.map(async f=>JSON.parse(await f.text())));
    const summaries=reports.map(summarizePerformance);
    if(current!==generation)return;
    $('results').append(...summaries.map(render));
    if(reports.length===2){
      const c=comparePerformance(...reports),target=$('comparison');target.append(make('h2','','Comparação entre versões'));
      if(c.comparable){
        const pp=n=>n==null?'—':(n*100).toFixed(1)+' p.p.';
        target.append(make('p','ok','Mesma base e modo de avaliação verificados.'),
          make('p','','Variação de precisão: '+pp(c.precisionDelta)+' · Cobertura: '+pp(c.coverageDelta)),
          make('p','','Variação de latência mediana: '+ms(c.medianLatencyDeltaMs)+' (observacional; ambiente e fontes podem variar).'));
      }else target.append(make('p','warn','Comparação direta indisponível: a mesma base, modo e Gold não foram confirmados.'));
    }
    $('status').textContent='Análise concluída.';
  }catch{if(current===generation)$('status').textContent='Arquivo inválido. Selecione um relatório JSON do BIE Runner.';}
});

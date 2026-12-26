import {summarizeCoverValidation,COVER_CONDITIONS} from './bie-cover-validation.mjs';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e;};
const names={clean:'Sem interferências',reflection:'Reflexos',shadow:'Sombras',occlusion:'Obstruções',other:'Outra'};
const pct=n=>n==null?'—':(n*100).toFixed(1)+'%';
let report=null,annotations=new Map(),summary=null;
function refresh(){
  if(!report)return;
  const tolerance=$('tolerance').valueAsNumber/100;
  try{
    summary=summarizeCoverValidation(report,{annotations:[...annotations].map(([index,tags])=>({index,tags:[...tags]})),tolerance});
    const g=summary.overall,target=$('metrics'),section=el('section',''),cards=el('div','cards');
    for(const [name,value] of [['Fotos distintas',summary.distinctPhotos??'Não verificável'],['Anotadas',summary.annotated+'/'+summary.target],['Recortes dentro da tolerância',g.withinTolerance+'/'+g.measured],['Cobertura geométrica',pct(g.measurementCoverage)],['Abstenções',g.abstained],['Sem medição',g.unmeasurable]]){
      const card=el('div','metric');card.append(el('span','',name),el('strong','',value));cards.append(card);
    }
    section.append(cards,el('p','warn',summary.readyForManualReview?'Amostra anotada suficiente para revisão manual. Isto não aprova capas.':'Amostra ainda insuficiente ou não verificável para a revisão de 20 fotos.'));
    section.append(el('p','','A tolerância é um parâmetro geométrico experimental, não uma meta de fidelidade artística.'));
    const table=el('table',''),thead=el('thead',''),header=el('tr','');for(const h of ['Condição','Fotos','Medidas','Dentro da tolerância','Cobertura'])header.append(el('th','',h));thead.append(header);table.append(thead);
    const tbody=el('tbody','');for(const tag of COVER_CONDITIONS){const row=el('tr',''),c=summary.conditions[tag];for(const x of [names[tag],c.total,c.measured,c.withinTolerance,pct(c.measurementCoverage)])row.append(el('td','',x));tbody.append(row);}table.append(tbody);const wrap=el('div','scroll');wrap.append(table);section.append(wrap);target.replaceChildren(section);
    $('export').disabled=false;$('status').textContent='Indicadores calculados.';
  }catch{summary=null;$('export').disabled=true;$('metrics').replaceChildren();$('status').textContent='Diagnóstico ou tolerância inválidos.';}
}
$('report').onchange=async()=>{
  report=null;annotations=new Map();summary=null;$('metrics').replaceChildren();$('samples').hidden=true;$('samples').replaceChildren();$('export').disabled=true;
  const file=$('report').files[0];if(!file)return;
  try{
    if(file.size>10*1024*1024)throw Error();
    report=JSON.parse(await file.text());summarizeCoverValidation(report);
    const samples=$('samples');samples.append(el('h2','','Condições das fotos'));
    for(const row of report.rows){
      const item=el('div','row'),tags=el('div','tags'),selected=new Set();annotations.set(row.index,selected);
      item.append(el('strong','','Foto '+row.index+' · '+row.method+' · '+(row.error==null?'Sem medição':pct(row.error))));
      const controls=new Map();
      for(const tag of COVER_CONDITIONS){const label=el('label',''),input=el('input','');input.type='checkbox';controls.set(tag,input);label.append(input,document.createTextNode(' '+names[tag]));tags.append(label);
        input.onchange=()=>{if(input.checked){if(tag==='clean'){selected.clear();for(const control of controls.values())control.checked=false;input.checked=true;}else{selected.delete('clean');controls.get('clean').checked=false;}selected.add(tag);}else selected.delete(tag);refresh();};
      }
      item.append(tags);samples.append(item);
    }
    samples.hidden=false;refresh();
  }catch{report=null;$('status').textContent='Selecione um relatório válido do BIE Cover.';}
};
$('tolerance').onchange=refresh;
$('export').onclick=()=>{
  if(!summary)return;
  const value={...summary,annotations:[...annotations].map(([index,tags])=>({index,tags:[...tags]})).filter(a=>a.tags.length)};
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const a=el('a','');a.href=url;a.download='bie-cover-validacao.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
};

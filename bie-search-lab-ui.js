import {buildBiePanel} from './bie-panel.js';
import {reviewBibliography} from './bie-search.mjs';
import {bibliographicText} from './covers.js';
import {SAMPLE_RECORD,simulateBibliography} from './bie-search-fixtures.mjs';
const byId=id=>document.getElementById(id);
const mode=byId('mode'),scenario=byId('scenario'),target=byId('panel');
const fields=['title','author','isbn'];
let panel=null;
function rebuild(){
    panel?.cancel();
    const mock=mode.value==='mock',selected=scenario.value;
    byId('scenario-label').hidden=!mock;
    for(const field of fields){
        byId(field).disabled=mock;
        if(mock)byId(field).value=SAMPLE_RECORD[field];
    }
    byId('notice').textContent=mock?'Dados fictícios. Nenhuma consulta externa.':'Ao clicar em buscar, somente título, autor e ISBN informados serão enviados às fontes bibliográficas. Não informe dados pessoais.';
    const next=buildBiePanel({
        active:()=>panel===next,
        readRecord:()=>Object.fromEntries(fields.map(field=>[field,bibliographicText(byId(field).value)])),
        review:mock?(record,{signal})=>reviewBibliography(record,{signal,research:()=>simulateBibliography(selected,{signal})}):reviewBibliography
    });
    panel=next;
    panel.element.open=true;
    target.replaceChildren(panel.element);
}
mode.addEventListener('change',()=>{
    if(mode.value==='real')for(const field of fields)byId(field).value='';
    rebuild();
});
scenario.addEventListener('change',rebuild);
for(const field of fields)byId(field).addEventListener('input',rebuild);
window.addEventListener('pagehide',()=>panel?.cancel());
rebuild();

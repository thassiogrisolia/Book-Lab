
import {reviewBibliography} from './bie-search.mjs';
import {coverURL} from './covers.js';


const fieldNames={
    title:'T\u00edtulo',
    publisher:'Editora',
    date:'Ano',
    pages:'P\u00e1ginas',
    language:'Idioma'
};

const stateNames={
    'edition-candidate':'Edi\u00e7\u00e3o candidata',
    'work-candidate':'Obra candidata',
    'different-edition':'Outra edi\u00e7\u00e3o',
    'isbn-candidate':'ISBN a confirmar',
    'review':'Revis\u00e3o necess\u00e1ria'
};

export function proposalRows(report) {
    return (report.agreements || []).map((agreement,index)=>({
        agreement,
        confidence:report.confidence[index],
        decision:report.decisions[index]
    }));
}

export function buildBiePanel({readRecord,active,review=reviewBibliography,onReport=null}) {
    const el=(tag,cls,text)=>{
        const e=document.createElement(tag);
        if(cls)e.className=cls;
        if(text!=null)e.textContent=String(text);
        return e;
    };

    const panel=el('details','editor-section');
    const search=el('button','button button-outline','Buscar referências bibliográficas');
    const stop=el('button','button button-outline','Cancelar pesquisa');
    const output=el('div','candidate-extra');
    search.type=stop.type='button';
    stop.hidden=true;
    output.setAttribute('aria-live','polite');

    panel.append(el('summary','','Pesquisa bibliográfica - BIE'),
        el('p','field-help','Consulta manual. Nenhum dado será alterado automaticamente.'),
        search,stop,output);

    let controller=null;

    const cancel=()=>{
        controller?.abort();
        controller=null;
        search.disabled=false;
        stop.hidden=true;
    };

    stop.onclick=()=>{
        cancel();
        output.replaceChildren(el('p','field-help','Pesquisa cancelada.'));
    };

    const addSource=(target,label,url)=>{
        const safe=coverURL(url);
        if(!safe)return;
        const link=el('a','',label);
        link.href=safe;
        link.target='_blank';
        link.rel='noopener noreferrer';
        target.append(link);
    };

    search.onclick=async()=>{
        if(!active()||controller)return;

        const record=readRecord();

        if(!record.title&&!record.isbn){
            output.replaceChildren(el('p','field-help','Informe titulo ou ISBN.'));
            return;
        }

        const request=new AbortController();
        controller=request;
        search.disabled=true;
        stop.hidden=false;

        output.replaceChildren(el('p','field-help','Consultando fontes...'));

        try{
            const report=await review(record,{signal:request.signal});

            if(controller!==request||!active())return;

            const assessment=report.assessment;
            if(typeof onReport==='function')onReport(report);
            const proposed=proposalRows(report).filter(
                row=>row.decision?.state==='propose'
            );

            output.replaceChildren(
                el('p','field-help','Consulta: '+[record.title,record.author,record.isbn].filter(Boolean).join(' / ')),
                el('strong','',proposed.length+(proposed.length===1?' proposta':' propostas')+' para confer\u00eancia'),
                el('p','field-help',
                    assessment.identityConflicts.length+' conflitos de identidade / '+
                    assessment.conflicts.length+' divergencias de campos')
            );

            for(const row of proposed){
 const item=el('div','audit-entry');
 item.style.borderInlineStart='3px solid #22a06b';
 item.style.paddingInlineStart='10px';
                item.append(
                    el('strong','',(fieldNames[row.agreement.field]||row.agreement.field)+': '+row.agreement.value),
                    el('p','field-help',(row.agreement.sources||row.agreement.sourceFamilies||[]).join(' / '))
                );

                for(const url of row.agreement.references||[])addSource(item,'Consultar fonte',url);
                output.append(item);
            }

            for(const conflict of assessment.conflicts){
 const item=el('div','audit-entry');
 item.style.borderInlineStart='3px solid #d69e2e';
 item.style.paddingInlineStart='10px';
                item.append(el('strong','','Diverg\u00eancia: '+(fieldNames[conflict.field]||conflict.field)));

                for(const alternative of conflict.alternatives||[]){
                    item.append(el('p','field-help',alternative.value+' / '+(alternative.sources||[]).join(' / ')));
                }

                output.append(item);
            }


    const partialRows=assessment.partialEditionEvidence||[];
    const singleRows=assessment.singleSource||[];

    if(partialRows.length||singleRows.length){
        const evidence=el('details','candidate-extra');
        evidence.append(
            el('summary','','Evidencias parciais e fontes unicas'),
            el('p','field-help','Indicios para conferencia. Nao representam dados confirmados.')
        );

        for(const candidate of partialRows){
            const item=el('div','audit-entry');
            item.style.borderInlineStart='3px solid #d69e2e';
            item.style.paddingInlineStart='10px';

            item.append(
                el('strong','',candidate.title),
                el('p','field-help',[
                    candidate.source,
                    candidate.publisher,
                    'Autoria nao informada pela fonte'
                ].filter(Boolean).join(' / '))
            );

            addSource(item,'Consultar fonte',candidate.url);
            evidence.append(item);
        }

        for(const row of singleRows){
            const item=el('div','audit-entry');
            item.append(
                el('strong','',(fieldNames[row.field]||row.field||'Campo')+': '+row.value),
                el('p','field-help',(row.sources||[]).join(' / '))
            );
            for(const url of row.references||[])addSource(item,'Consultar fonte',url);
            evidence.append(item);
        }

        output.append(evidence);
    }

    const sources=el('details','candidate-extra');
     sources.append(el('summary','','Resultados das fontes ('+assessment.candidates.length+')'));

     if(!assessment.candidates.length){
         output.append(el('p','field-help','Nenhuma refer\u00eancia bibliogr\u00e1fica retornada.'));
     }

     for(const candidate of assessment.candidates.slice(0,20)){
                const item=el('div','audit-entry');

                item.append(
                    el('strong','',candidate.title||'Titulo desconhecido'),
                    el('p','field-help',[
                        candidate.source,
                        (candidate.authors||[]).join('; '),
                        candidate.publisher,stateNames[candidate.state]||candidate.state
                    ].filter(Boolean).join(' / '))
                );

                addSource(item,'Consultar refer\u00eancia',candidate.url);
 sources.append(item);
 }
 if(assessment.candidates.length)output.append(sources);

            if(assessment.errors.length){
                output.append(el('p','field-help','Algumas fontes nao responderam. Resultado parcial.'));
            }

        }catch(error){
            if(controller===request&&active()){
                output.replaceChildren(el('p','field-help',
                    error.name==='AbortError'?'Pesquisa cancelada.':'Nao foi possivel concluir a consulta.'));
            }
        }finally{
            if(controller===request)cancel();
        }
    };

    return {element:panel,cancel};
}

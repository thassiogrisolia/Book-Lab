export const SAMPLE_RECORD=Object.freeze({title:'Example Book',author:'Alice Example',isbn:'9780306406157'});
export async function simulateBibliography(scenario,{signal}={}){
    signal?.throwIfAborted();
    const row=(source,changes={})=>({source,title:SAMPLE_RECORD.title,authors:[SAMPLE_RECORD.author],isbns:[SAMPLE_RECORD.isbn],publisher:'Example Press',...changes});
    const first=row('Google Books');
    const second=row('Open Library');
    switch(scenario){
        case 'match':return {rows:[first,second],errors:[]};
        case 'divergence':return {rows:[first,{...second,publisher:'Other Press'}],errors:[]};
        case 'partial':return {rows:[row('BrasilAPI - cbl',{authors:[]})],errors:[]};
        case 'identity':return {rows:[first,{...second,title:'Unrelated Book'}],errors:[]};
        case 'empty':return {rows:[],errors:[]};
        case 'error':return {rows:[second],errors:['Fonte simulada indisponível']};
        default:throw Error('Cenário desconhecido');
    }
}

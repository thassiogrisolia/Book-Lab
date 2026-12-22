// Private, browser-side reconciliation of the 2010 Book Lab spreadsheet.
// No spreadsheet content is uploaded or committed. Never imports executable macros.
import {normalizeISBN} from './data.js?v=0.7.0';
const str=v=>v==null?'':String(v).trim();
const arr=v=>Array.isArray(v)?v:(str(v)?[v]:[]);
export const key=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const blank=v=>!str(v)||/^(?:\[?n\s*\/?\s*a\]?|none|não informado|a confirmar|desconhecido|pendente|-+)$/i.test(str(v));
const textValue=v=>/^\[?nacional\]?$/i.test(str(v))?'':v;
const at=(obj,path)=>path.split('.').reduce((v,k)=>v?.[k],obj);
const put=(obj,path,value)=>{const [root,field]=path.split('.');obj[root]={...obj[root],[field]:value};};
const canon=v=>/^[0-9Xx\s.-]+$/.test(str(v))&&normalizeISBN(v).valid?normalizeISBN(v).isbn13:'';
const authorsKey=v=>key(v).split(' ').filter(Boolean).sort().join(' ');
const titleKey=v=>key(str(v).replace(/&/g,' e '));
const sameTitle=(a,b)=>{const x=titleKey(a),y=titleKey(b);return !!x&&!!y&&(x===y||Math.min(x.length,y.length)>=12&&(x.startsWith(y+' ')||y.startsWith(x+' ')));};
const editDistance=(a,b)=>{
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++){
      next[j]=Math.min(
        next[j-1]+1,
        prev[j]+1,
        prev[j-1]+(a[i-1]===b[j-1]?0:1)
      );
    }
    prev=next;
  }
  return prev[b.length];
};
const nearTitle=(a,b)=>{
  const x=titleKey(a),y=titleKey(b);
  if(Math.min(x.length,y.length)<8)return false;
  const nx=x.match(/\d+/g)||[];
  const ny=y.match(/\d+/g)||[];
  if(nx.join('|')!==ny.join('|'))return false;
  const limit=Math.min(2,Math.floor(Math.min(x.length,y.length)/8));
  return editDistance(x,y)<=limit;
};
const uniq=a=>[...new Set(a.filter(Boolean))];
const year=v=>/^(?:1[0-9]{3}|20[0-9]{2})$/.test(str(v))?str(v):'';
const splitSubjects=v=>str(v).split(/(?:^|\s+)\d+\.\s*|[;\n]+/).map(str).filter(x=>!blank(x));
const headers=['#','autor autora','ano','editora','cidade','status','pág','nome do livro','nome original','tradução','edição','isbn','temas abordados'].map(key);
export function historicalRows(table){
  const header=table.findIndex(row=>headers.every((h,i)=>i===0?str(row[i])==='#':i===6?['pag','pags','n pag','n de pags'].includes(key(row[i])):key(row[i])===h));
  if(header<0)throw new Error('Não encontrei os 13 campos da planilha original Controle de Livros (2010).');
  const rows=[],ids=new Set();
  for(const row of table.slice(header+1)){
    const id=str(row[0]),title=str(row[7]);
    if(!title||!/^\d+$/.test(id)||Number(id)<1)continue;
    if(ids.has(id))throw new Error('Número histórico repetido: '+id+'. Confira a planilha.');
    ids.add(id);
    const h={id,title,author:str(row[1]),originalYear:str(row[2]),publisher:str(row[3]),city:str(row[4]),pages:str(row[6]),originalTitle:str(row[8]),translator:str(row[9]),editionYear:str(row[10]),isbn:str(row[11]),subjects:str(row[12])};
    rows.push(h); // loan status deliberately not imported
  }
  if(!rows.length||rows.length>2000)throw new Error('Nenhuma linha bibliográfica válida ou arquivo acima de 2.000 registros.');
  return rows;
}
export function candidateMatches(row,books){
  const hi=canon(row.isbn),ha=authorsKey(row.author);
  const candidates=[];
  const linked=books.filter(b=>str(b.provenance?.historical2010?.id)===row.id);
  for(const b of linked.length?linked:books){
    const w=b.work||{},e=b.edition||{},ids=uniq([e.isbnReference,e.isbn10,e.isbn13].map(canon)),exactISBN=!!hi&&ids.includes(hi),isbnConflict=!!hi&&ids.length>0&&(!exactISBN||ids.length>1);
    const titleMatch=sameTitle(row.title,[w.title,w.subtitle].filter(Boolean).join(' '))||sameTitle(row.title,w.title);
    const authorMatch=!!ha&&arr(w.authors).some(a=>authorsKey(a)===ha);
    const existing=str(b.provenance?.historical2010?.id);
    if(existing===row.id){candidates.push({id:b.id,book:b,score:9,safe:!isbnConflict,blocked:isbnConflict,reason:isbnConflict?'Vínculo antigo com ISBN divergente — conferir':'Vínculo histórico anterior'});continue;}
    if(existing&&existing!==row.id)continue;
    const similarTitle=authorMatch&&nearTitle(row.title,w.title);
    if(!exactISBN&&!titleMatch&&!similarTitle)continue;
    if(isbnConflict){candidates.push({id:b.id,book:b,score:0,safe:false,blocked:true,reason:'ISBN de edição diferente — não mesclar'});continue;}
    const safe=exactISBN&&authorMatch&&(titleMatch||similarTitle);
    candidates.push({id:b.id,book:b,score:exactISBN?5+(titleMatch?2:0)+(authorMatch?1:0):2+(authorMatch?1:0),safe,reason:exactISBN?(safe?'ISBN, título e autoria coincidem':'ISBN coincide; confira título/autoria'):(authorMatch?'Título e autoria; edição a conferir':'Título semelhante; edição a conferir')});
  }
  return candidates.sort((a,b)=>b.score-a.score||String(a.id).localeCompare(String(b.id)));
}
export function reconcilePlan(rows,books){
  const plans=rows.map(row=>({row,candidates:candidateMatches(row,books),selected:''}));
  const counts=new Map();
  for(const p of plans)for(const c of p.candidates.filter(c=>c.safe))counts.set(c.id,(counts.get(c.id)||0)+1);
  for(const p of plans){
    const valid=p.candidates.filter(c=>!c.blocked);
    const safe=valid.filter(c=>c.safe);
    if(safe.length===1&&counts.get(safe[0].id)===1)p.selected=safe[0].id;
  }
  return plans;
}
export function proposedFields(row){
  const result={};
  const values={'work.title':row.title,'work.authors':blank(row.author)?[]:[row.author],'work.originalYear':year(row.originalYear),'work.originalTitle':textValue(row.originalTitle),'work.translator':blank(textValue(row.translator))?[]:[row.translator],'work.subjects':splitSubjects(row.subjects),'edition.publisher':row.publisher,'edition.city':row.city,'edition.pages':/^\d+$/.test(row.pages)&&Number(row.pages)>0?row.pages:'','edition.year':year(row.editionYear),'edition.edition':year(row.editionYear)?'':row.editionYear,'edition.isbnReference':row.isbn};
  const isbn=canon(row.isbn);if(isbn){const n=normalizeISBN(row.isbn);values['edition.isbn10']=n.isbn10;values['edition.isbn13']=n.isbn13;}
  for(const [path,v] of Object.entries(values))if(Array.isArray(v)?v.length>0:!blank(v))result[path]=v;
  return result;
}
const equal=(a,b,path)=>{
  if(path==='edition.isbnReference'&&canon(a)&&canon(b))return canon(a)===canon(b);
  if(path==='work.authors')return arr(a).map(authorsKey).sort().join('|')===arr(b).map(authorsKey).sort().join('|');
  if(Array.isArray(a)||Array.isArray(b))return arr(a).map(key).sort().join('|')===arr(b).map(key).sort().join('|');
  return key(a)===key(b);
};
export function fieldComparison(row,book){
  const fill=[],conflicts=[],same=[];
  const known=uniq([book.edition?.isbnReference,book.edition?.isbn10,book.edition?.isbn13].map(canon));
  if(canon(row.isbn)&&known.length&&(!known.includes(canon(row.isbn))||known.length>1))throw new Error('ISBN divergente: '+row.title);
  // Do not introduce normalized ISBNs when current printed identifier conflicts or is uncertain.
  const existingRaw=str(book.edition?.isbnReference);
  for(const [field,value] of Object.entries(proposedFields(row))){
    const original=at(book,field);
    if(['edition.isbn10','edition.isbn13'].includes(field)&&!blank(existingRaw)&&!canon(existingRaw)&&key(existingRaw)!==key(row.isbn))continue;
    if(Array.isArray(original)?!original.length:blank(original))fill.push({field,value});
    else if(equal(original,value,field))same.push({field,value});
    else conflicts.push({field,original,newValue:value,note:'Planilha histórica de 2010 — conferir edição física.'});
  }
  return {fill,conflicts,same};
}
export function applyHistorical(row,book){
  const compare=fieldComparison(row,book);
  const existing=str(book.provenance?.historical2010?.id);
  if(existing&&existing!==row.id)throw new Error('Ficha já vinculada a outro exemplar histórico.');
  const out=structuredClone(book),p=out.provenance={...out.provenance};
  p.fields={...p.fields};p.conflicts=arr(p.conflicts).slice();
  for(const item of compare.fill){
    put(out,item.field,item.value);
    const prev=arr(p.fields[item.field]);
    const evidence={value:item.value,state:'Planilha histórica — edição a conferir',evidence:'Controle de Livros, 22/12/2010, registro '+row.id};
    if(!prev.some(x=>JSON.stringify(x)===JSON.stringify(evidence)))p.fields[item.field]=[...prev,evidence];
  }
  for(const c of compare.conflicts)if(!p.conflicts.some(x=>JSON.stringify(x)===JSON.stringify(c)))p.conflicts.push(c);
  // Keep all bibliographic source values, including unusual ISBNs and non-matches,
  // but do not resurrect loans, alter covers, count, location or approval.
  p.historical2010={...row,id:row.id,source:'Controle de Livros (22/12/2010)'};
  out.workflow={...out.workflow,userEdits:uniq([...arr(out.workflow?.userEdits),...compare.fill.map(x=>x.field),'provenance.historical2010']),updatedAt:new Date().toISOString()};
  return {book:out,...compare};
}
function xml(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('XML de planilha inválido.');
  return doc;
}
const tags=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
const cellText=(n)=>tags(n,'t').map(x=>x.textContent||'').join('');
// Standard .xlsx ZIP central directory. Read only shared strings and worksheet XML.
// Strict size, entry and decompression bounds; no encrypted, ZIP64, macro or external content.
async function unzipParts(file){
  if(!/\.xlsx$/i.test(file.name)||file.size>8*1024*1024)throw new Error('Selecione a planilha original .xlsx (até 8 MB).');
  const data=new Uint8Array(await file.arrayBuffer()),dv=new DataView(data.buffer);
  if(data.length<22)throw new Error('Arquivo Excel inválido.');
  const u16=i=>dv.getUint16(i,true),u32=i=>dv.getUint32(i,true);
  let end=-1;for(let i=data.length-22;i>=Math.max(0,data.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===data.length){end=i;break;}
  if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10)||u16(end+10)>2000)throw new Error('Formato ZIP de Excel não suportado.');
  let pos=u32(end+16),centralEnd=pos+u32(end+12);if(centralEnd>end)throw new Error('Diretório ZIP inválido.');
  const parts=new Map(),dec=new TextDecoder('utf-8',{fatal:true});let total=0;
  for(let n=0;n<u16(end+10);n++){
    if(pos+46>centralEnd||u32(pos)!==0x02014b50)throw new Error('Diretório ZIP inválido.');
    const flags=u16(pos+8),method=u16(pos+10),size=u32(pos+20),expanded=u32(pos+24),ln=u16(pos+28),ex=u16(pos+30),comment=u16(pos+32),off=u32(pos+42);
    if(pos+46+ln+ex+comment>centralEnd)throw new Error('Entrada ZIP inválida.');
    const name=dec.decode(data.subarray(pos+46,pos+46+ln));pos+=46+ln+ex+comment;
    if(!/^xl\/(?:sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(name))continue;
    if(parts.has(name)||(flags&1)||![0,8].includes(method)||expanded>12*1024*1024||(total+=expanded)>24*1024*1024||off+30>data.length||u32(off)!==0x04034b50)throw new Error('Arquivo Excel excede os limites seguros.');
    const begin=off+30+u16(off+26)+u16(off+28);if(begin+size>data.length)throw new Error('Entrada Excel incompleta.');
    const compressed=data.subarray(begin,begin+size);
    let out=compressed;
    if(method===8){
      if(typeof DecompressionStream!=='function')throw new Error('O navegador não suporta leitura de Excel. Use Chrome atualizado.');
      const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      let count=0;const chunks=[];
      try{while(true){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>expanded||count>12*1024*1024){await reader.cancel();throw new Error('Planilha excede tamanho seguro.');}chunks.push(value);}}
      finally{reader.releaseLock();}
      out=new Uint8Array(count);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length;}
    }
    if(out.length!==expanded)throw new Error('Tamanho da entrada Excel inconsistente.');
    parts.set(name,dec.decode(out));
  }
  return parts;
}
export async function readHistoricalWorkbook(file){
  const parts=await unzipParts(file),shared=parts.get('xl/sharedStrings.xml');
  const strings=shared?tags(xml(shared),'si').map(cellText):[];
  let found=null;
  for(const [name,content]of parts){
    if(!name.startsWith('xl/worksheets/'))continue;
    const rows=tags(xml(content),'row').map(row=>{
      const result=[];
      for(const c of tags(row,'c')){
        const m=/^([A-M])\d+$/.exec(c.getAttribute('r')||'');if(!m)continue;
        const t=c.getAttribute('t'),v=tags(c,'v')[0]?.textContent||'';
        result[m[1].charCodeAt(0)-65]=t==='s'?strings[Number(v)]||'':t==='inlineStr'?cellText(c):v;
      }
      return result;
    });
    if(!rows.some(r=>key(r[7])==='nome do livro'&&str(r[0])==='#'))continue;
    const parsed=historicalRows(rows);if(found)throw new Error('Mais de uma aba de catálogo original; selecione uma cópia com uma única base.');
    found=parsed;
  }
  if(!found)throw new Error('Não encontrei a base de 2010 na planilha.');
  return found;
}

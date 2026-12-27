// Camera evidence and private memories. Images are compressed in the browser,
// never used as digital covers automatically and never sent to search providers.
import {recognizeBibliography} from './covers.js?v=0.7.0';
import {normalizeISBN} from './data.js?v=0.7.0';
export const PHOTO_TYPES={front:'Capa frontal',catalog:'Ficha catalográfica / folha de rosto',back:'Contracapa',dedication:'Dedicatória / autógrafo',other:'Outras páginas'};
const str=v=>v==null?'':String(v).trim();
export const scanPending=b=>!['Conferido no exemplar','Sem ficha catalográfica'].includes(b?.workflow?.catalogScanStatus);
export function ocrCandidates(text){
  const rows=String(text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),out={};
  const one=(regex)=>rows.map(line=>line.match(regex)?.[1]?.trim()).find(Boolean)||'';
  const isbn=one(/^ISBN(?:[- ]?(?:10|13))?\s*[:：]?\s*([0-9IiOoLlXx][0-9IiOoLlXx .-]{7,24})\b/i);
  if(isbn){
    out['edition.isbnReference']=isbn;
    if(/^[\dIiOoLlXx .-]+$/.test(isbn)){
      // OCR values remain candidates; the reference retains the original text.
      const n=normalizeISBN(isbn.replace(/[IiLl]/g,'1').replace(/[Oo]/g,'0'));if(n.valid){if(n.isbn10)out['edition.isbn10']=n.isbn10;if(n.isbn13)out['edition.isbn13']=n.isbn13;}
    }
  }
  for(const [path,regex]of [
    ['edition.cdd',/^CDD\s*[:：-]?\s*(\d[\d.\-/'’]+|\d{1,3})(?:\s|$)/i],
    ['edition.cdu',/^CDU\s*[:：-]?\s*(\d[\d.:'"()\/+\-= *\[\]]*)/i],
    ['work.title',/^t[ií]tulo\s*[:：]\s*(.+)$/i],
    ['work.authors',/^autor(?:a|es)?\s*[:：]\s*(.+)$/i],
    ['work.language',/^idioma\s*[:：]\s*(.+)$/i],
    ['work.originalTitle',/^t[ií]tulo original\s*[:：]\s*(.+)$/i],
    ['work.translator',/^(?:tradu[cç][aã]o|tradutor(?:a|es)?)\s*[:：]\s*(.+)$/i],
    ['edition.publisher',/^editora\s*[:：]\s*(.+)$/i],
    ['edition.city',/^cidade\s*[:：]\s*(.+)$/i],
    ['edition.year',/^ano(?: da publica[cç][aã]o)?\s*[:：]\s*((?:1[0-9]{3}|20[0-9]{2}))\b/i],
    ['edition.edition',/^edi[cç][aã]o\s*[:：]\s*(.+)$/i],
    ['edition.pages',/^(?:p[aá]ginas|n[º°.]?\s*de p[aá]ginas)\s*[:：]\s*(\d+)\b/i],
    ['work.subjects',/^assuntos(?: catalogr[aá]ficos)?\s*[:：]\s*(.+)$/i],
  ]){
    const v=one(regex);
    if(v)out[path]=['work.translator','work.authors'].includes(path)?[v]:path==='work.subjects'?v.split(/;\s*|\s+\d+\.\s*/).map(str).filter(Boolean):v;
  }
  if(!out['edition.pages']){const pageValues=[...new Set(rows.map(line=>line.match(/^(\d{1,5})\s*p\.(?:\s*[;:]|\s*$)/i)?.[1]).filter(Boolean))];if(pageValues.length===1)out['edition.pages']=pageValues[0];}
  return out;
}
export function validEvidenceImage(data){return typeof data==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/i.test(data)&&data.length<=750000;}
export function evidenceSize(book){return (book?.media?.inventoryPhotos||[]).reduce((n,p)=>n+str(p?.data).length,0);}
const blobFromCanvas=(canvas,quality)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Não foi possível processar a foto.')),'image/jpeg',quality));
const dataURL=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
async function decodeImage(file){
  if(typeof createImageBitmap==='function'){
    try{return await createImageBitmap(file);}catch{/* fallback for mobile */}
  }
  const url=URL.createObjectURL(file);try{
    const image=new Image();await new Promise((ok,fail)=>{image.onload=ok;image.onerror=()=>fail(new Error('Formato de foto não suportado.'));image.src=url;});return image;
  }finally{URL.revokeObjectURL(url);}
}
export async function compressEvidence(file,type){
  if(!file||!/^image\/(?:jpeg|png|webp|avif|gif|heic|heif)$/i.test(file.type)||file.size>20*1024*1024)throw new Error('Selecione uma imagem de até 20 MB. Se HEIC não abrir, use JPEG.');
  const image=await decodeImage(file),w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  if(!w||!h||w*h>90000000){image.close?.();throw new Error('Dimensões de foto não suportadas.');}
  const memory=type==='dedication',max=memory?2200:1800,target=memory?420*1024:110*1024;
  let scale=Math.min(1,max/Math.max(w,h)),out;
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  try{
    for(let step=0;step<5;step++){
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const q of [.86,.73,.58,.46]){
        out=await blobFromCanvas(canvas,q);if(out.size<=target)return await dataURL(out);
      }
      scale*=.8;
    }
    throw new Error('Não foi possível reduzir a foto sem exceder o limite. Recorte a página e tente novamente.');
  }finally{canvas.width=canvas.height=1;image.close?.();}
}
function asFile(data){const bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0));return new File([bytes],'ficha.jpg',{type:'image/jpeg'});}
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
function button(text,cls='button button-outline'){const b=node('button',cls,text);b.type='button';return b;}
export function buildCapturePanel(book,{active,changed,setDraft,readField,labelFor,showImage,canAttach}){
  const section=node('section','editor-section inventory-capture');section.id='inventory-capture';
  section.append(node('h3','','Digitalização do exemplar'),node('p','field-help','Fotografe a capa, a ficha catalográfica (ou folha de rosto) e, se necessário, a contracapa. As fotos comprovam a edição, mas não substituem a capa digital. Arquivos ficam no acervo privado após salvar.'));
  const status=node('p','field-help');status.setAttribute('role','status');
  const groups=node('div','capture-groups'),ocrArea=node('div','capture-ocr');let controller=null,working=false;
  const pictures=()=>Array.isArray(book.media?.inventoryPhotos)?book.media.inventoryPhotos.filter(p=>PHOTO_TYPES[p?.type]&&validEvidenceImage(p?.data)):[];
  const setPictures=photos=>{book.media={...book.media,inventoryPhotos:photos};changed();draw();};
  function stop(){controller?.abort();controller=null;working=false;}
  async function recognize(photo){
    if(!active()||working)return;
    stop();controller=new AbortController();const ctl=controller;working=true;draw();ocrArea.replaceChildren();
    status.textContent='Lendo o texto da ficha no navegador…';
    try{
      const result=await recognizeBibliography(asFile(photo.data),{signal:ctl.signal,onProgress:m=>{if(active()&&controller===ctl)status.textContent=m;}});
      if(!active()||controller!==ctl)return;
      const recognized=str(result.text),fields=ocrCandidates(recognized);
      const preview=node('textarea','ocr-preview');preview.readOnly=true;preview.rows=7;preview.value=recognized;
      ocrArea.append(node('h4','','Texto reconhecido — revise no exemplar'),preview,node('p','field-help','Selecione somente valores que estiverem corretos. Campos já preenchidos nunca serão substituídos pelo reconhecimento.'));
      const checked=[];
      for(const [path,value]of Object.entries(fields)){
        const current=readField(path),row=node('label','ocr-choice'),check=node('input');check.type='checkbox';check.disabled=!!str(current);const text=node('span','',labelFor(path)+': '+(Array.isArray(value)?value.join('; '):value)+(check.disabled?' (campo já preenchido)':''));
        row.append(check,text);ocrArea.append(row);checked.push({check,path,value});
      }
      if(!checked.length)ocrArea.append(node('p','field-help','Nenhum campo estruturado inequívoco. Use o texto para preencher a ficha manualmente.'));
      else{
        const apply=button('Preencher campos selecionados','button button-primary');
        apply.onclick=()=>{if(!active())return;let count=0;
          for(const {check,path,value}of checked)if(check.checked&&!str(readField(path))){
            setDraft(path,value);
            const prior=book.provenance?.fields?.[path];book.provenance={...book.provenance,fields:{...book.provenance?.fields,[path]:[...(Array.isArray(prior)?prior:prior?[prior]:[]),{value,state:'OCR local revisado pelo proprietário',evidence:'Foto de ficha '+photo.id}]}};
            check.disabled=true;check.checked=false;count++;
          }
          status.textContent=count+' campos preenchidos no rascunho. Confira e salve.';changed();
        };
        ocrArea.append(apply);
      }
      status.textContent=recognized?'Leitura concluída. Confirme visualmente números, letras e acentos.':'Não foi possível ler texto. Tente uma foto mais nítida.';
    }catch(e){if(active()&&controller===ctl)status.textContent=e.message||'Erro ao reconhecer texto.';}
    finally{if(controller===ctl){controller=null;working=false;if(active())draw();}}
  }
  function draw(){
    groups.replaceChildren();
    for(const [type,label]of Object.entries(PHOTO_TYPES)){
      const box=node('div','capture-group');box.append(node('h4','',label));
      const gallery=node('div','photo-gallery');
      for(const photo of pictures().filter(p=>p.type===type)){
        const tile=node('div','photo-tile'),open=button('', 'photo-thumb'),img=node('img');img.src=photo.data;img.alt=label;img.loading='lazy';open.append(img);open.onclick=()=>showImage(photo.data,label);
        const download=node('a','button button-outline','Baixar');download.href=photo.data;download.download='booklab-'+type+'-'+photo.id+'.jpg';
        const remove=button('Retirar');remove.disabled=working;remove.onclick=()=>{if(active()&&confirm('Retirar esta foto do rascunho?')){setPictures(pictures().filter(p=>p.id!==photo.id));ocrArea.replaceChildren();}};
        tile.append(open,download);
        if(type==='catalog'){const read=button('Ler ficha (OCR)');read.disabled=working;read.onclick=()=>void recognize(photo);tile.append(read);}
        tile.append(remove);gallery.append(tile);
      }
      if(gallery.childElementCount)box.append(gallery);
      const upload=node('input');upload.type='file';upload.accept='image/*';upload.setAttribute('capture','environment');upload.multiple=true;upload.disabled=working;upload.setAttribute('aria-label','Fotografar '+label);
      const inputLabel=node('label','capture-upload','Fotografar / anexar '+label.toLowerCase());inputLabel.append(upload);
      upload.onchange=async()=>{
        const files=Array.from(upload.files||[]);upload.value='';if(!active()||working||!files.length)return;
        working=true;draw();status.textContent='Preparando fotografias…';
        let n=0;
        try{
          for(const file of files){
            if(!active())return;
            if(pictures().length>=40)throw new Error('Limite de 40 fotos por exemplar.');
            const data=await compressEvidence(file,type);if(!active())return;
            if(!validEvidenceImage(data))throw new Error('Foto inválida.');
            if(!canAttach(data.length))throw new Error('Limite de espaço do catálogo próximo. Exporte backup e preserve os originais antes de anexar mais fotos.');
            const id=crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
            setPictures([...pictures(),{id,type,data,addedAt:new Date().toISOString()}]);n++;
          }
          status.textContent=n+' foto(s) anexada(s) ao rascunho. Salve para conservar.';
        }catch(e){if(active())status.textContent=(n?n+' foto(s) anexada(s). ':'')+(e.message||'Falha ao anexar.');}
        finally{working=false;if(active())draw();}
      };
      box.append(inputLabel);groups.append(box);
    }
  }
  draw();section.append(groups,status,ocrArea,node('p','field-help','As imagens são cópias JPEG otimizadas para o limite do catálogo. Preserve os originais das dedicatórias em backup próprio. Não execute OCR em memórias pessoais.'));
  return {element:section,cancel:stop,isBusy:()=>working};
}

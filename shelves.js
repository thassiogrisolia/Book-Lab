// The room is a presentation of the authenticated catalog, not a second inventory.
// Gaps come exclusively from its explicit, preliminary collection-gap research.
const text = x => x == null ? '' : String(x).trim();
const norm = x => text(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cmp = (a,b) => text(a).localeCompare(text(b),'pt-BR',{numeric:true,sensitivity:'base'});
const work = b => b.work || {};
const collection = b => text(work(b).collection || b.colecao);
const author = b => Array.isArray(work(b).authors) ? work(b).authors[0] || '' : text(work(b).authors || b.autor_ou_credito);
const title = b => text(work(b).title || b.titulo);
const group = b => text(work(b).group || b.grupo || 'Sem grupo');
const volume = x => { const m=text(x).match(/^(?:vol(?:ume)?\.?\s*)?(\d+)(?:\s*(?:[-–—:]|$))/i); return m ? Number(m[1]) : null; };
const recordVolume = b => volume(work(b).volume);
const gapKey = x => norm(x).replace(/\s*[-–—]\s*/g,' — ');
const aliases = new Map(Object.entries({
  'wicca — fasciculos numerados':'wicca — eddie van feu',
  'neon genesis evangelion (manga original)':'neon genesis evangelion (manga)',
  'o senhor dos aneis (tres volumes separados)':'o senhor dos aneis',
  'percy jackson e os olimpianos (ciclo original)':'percy jackson e os olimpianos',
  'percy jackson e os olimpianos — continuacao do ciclo original':'percy jackson e os olimpianos',
  'percy jackson — graphic novels do recorte confirmado':'percy jackson e os olimpianos (graphic novels)',
  'percy jackson — graphic novels dos cinco romances originais':'percy jackson e os olimpianos (graphic novels)',
  'cronicas saxonicas (fichas adicionais sem local)':'cronicas saxonicas',
  'sakura card captors (serie original)':'sakura card captors',
}));
const groupName = (b,mode) => {
  if (mode==='location') return text(b.ownership?.local || b.local || 'Sem localização');
  if (mode==='curated') return text(author(b)) || text(work(b).universe || collection(b) || group(b)) || 'Autoria a conferir';
  if (mode==='author') return text(author(b)) || 'Autoria a conferir';
  if (mode==='universe') return text(work(b).universe || collection(b) || group(b));
  return collection(b) || text(work(b).universe) || `Obras avulsas · ${group(b)}`;
};

/**
 * Collate only visible book records; never add placeholders from a filtered-out
 * collection. When a record now occupies a researched gap, preserve ambiguity
 * for uncertain edition/role, but don't show a second slot for a confirmed match.
 */
export function buildLibraryRoom(visibleBooks=[], allBooks=[], gapRows=[], mode='collection', showGaps=true, includeExpansions=false) {
  const rooms = new Map();
  const byCollection = new Map();
  for (const b of allBooks) {
    const c=collection(b);if(!c)continue;
    const key=gapKey(c);if(!byCollection.has(key))byCollection.set(key,[]);
    byCollection.get(key).push(b);
  }
  const visibleIds = new Set(visibleBooks.map(b=>text(b.id || b.codigo)));
  for (const b of visibleBooks) {
    const name=groupName(b,mode);if(!rooms.has(name))rooms.set(name,{name,items:[],books:0,gaps:0});
    const r=rooms.get(name);r.items.push({type:'book',book:b,collection:collection(b),volume:recordVolume(b)});r.books++;
  }
  if(showGaps && mode!=='location') {
    const seen = new Set();
    for(const row of Array.isArray(gapRows)?gapRows:[]) {
      if(!row || !Array.isArray(row.not_recorded_in_inventory) || !row.not_recorded_in_inventory.length)continue;
      const name=text(row.collection), key=aliases.get(gapKey(name))||gapKey(name), candidates=byCollection.get(key)||[];
      // Edition alternatives have incompatible numbering: no shelf slots until
      // the edition is confirmed. Show these alternatives in the review panel.
      if(row.scope==='editionPending')continue;
      if(['universeExpansion','complementary'].includes(row.scope)) {
        // An expansion is an optional new collection, never part of the count
        // for existing books. Only show it in the explicit unfiltered mode.
        if(!includeExpansions || visibleBooks.length!==allBooks.length)continue;
        const roomName=`${row.scope==='complementary'?'Complemento opcional':'Expansão opcional'} · ${name}`;
        const optional={name:roomName,items:[],books:0,gaps:0,optional:true};
        for(const value of row.not_recorded_in_inventory){const label=text(value), n=volume(value);if(!label)continue;optional.items.push({type:'gap',collection:name,volume:n,label:n!==null&&label===String(n)?`Volume ${n}`:label,context:name,status:'Sugestão opcional',note:text(row.note),source:text(row.source),optional:true});optional.gaps++;}
        if(optional.items.length)rooms.set(roomName,optional);
        continue;
      }
      if(!candidates.length)continue;
      // Author/universe group must unambiguously represent this collection.
      const names=[...new Set(candidates.map(b=>groupName(b,mode)))];
      if(names.length!==1 || !candidates.some(b=>visibleIds.has(text(b.id||b.codigo))))continue;
      const room=rooms.get(names[0]);if(!room)continue;
      for(const value of row.not_recorded_in_inventory) {
        const label=text(value);if(!label)continue;
        const n=volume(value), token=key+'|'+(n ?? norm(label));
        if(seen.has(token))continue;
        const hits=candidates.filter(b=>n!==null && recordVolume(b)===n || n===null&&norm(title(b))===norm(label));
        const uncertain=hits.some(b=>/conferir|incert|candidat|conciliar/i.test(norm(work(b).collectionRole)));
        if(hits.length && !uncertain)continue;
        seen.add(token);room.items.push({type:'gap',collection:collection(candidates[0]),volume:n,label:n!==null&&label===String(n)?`Volume ${n}`:label,
          context:name,status:row.status || 'Lacuna provável',note:text(row.note),source:text(row.source),uncertainMatch:uncertain});room.gaps++;
      }
    }
  }
  const result=[...rooms.values()].sort((a,b)=>cmp(a.name,b.name));
  for(const room of result) room.items.sort((a,b)=>{
    if(mode==='location')return cmp(a.book?.ownership?.position||a.book?.id,b.book?.ownership?.position||b.book?.id);
    if(mode!=='collection') { const result=cmp(a.collection,b.collection);if(result)return result; }
    const number=(a.volume ?? Number.MAX_SAFE_INTEGER)-(b.volume ?? Number.MAX_SAFE_INTEGER);
    return number || cmp(a.type==='book'?title(a.book):a.label,b.type==='book'?title(b.book):b.label);
  });
  return result;
}

/** Approximate book shape only; the catalog itself remains unchanged. */
export function bookShape(book) {
  const dimensions=book?.edition?.dimensions||{};
  const h=Number(dimensions.heightCm),w=Number(dimensions.widthCm);
  const validHeight=Number.isFinite(h)&&h>=8&&h<=50;
  const validWidth=Number.isFinite(w)&&w>=5&&w<=45;
  return {ratio:validHeight&&validWidth?Math.max(.45,Math.min(1.3,w/h)):2/3,
    scale:validHeight?Math.max(.66,Math.min(1,h/25)):.9,estimated:!validHeight||!validWidth};
}


// Presentation only: expand declared whole quantities into individual spines,
// then balance the continuous hall near author/collection boundaries.
export function spineQuantity(book) {
  const n=Number(book?.ownership?.quantity ?? book?.quantidade ?? 1);
  return Number.isSafeInteger(n)&&n>0?n:1;
}
export function planSpineHall(rooms=[], count=3) {
  const regular=[], optional=[], boundaries=[0];
  for(const room of rooms) {
    const target=room.optional?optional:regular;
    for(const item of room.items) {
      const quantity=item.type==='book'?spineQuantity(item.book):1;
      for(let copy=1;copy<=quantity;copy++) target.push({...item,room:room.name,copy,quantity});
    }
    if(!room.optional) boundaries.push(regular.length);
  }
  const cabinets=[], total=regular.filter(x=>x.type==='book').length;
  const n=Math.min(Math.max(1,count),Math.max(1,total));
  // Use physical-copy count, not gaps, to balance. Prefer an author boundary
  // within ~12% of the intended cabinet capacity; otherwise split a long group.
  const prefix=[0];
  for(const item of regular)prefix.push(prefix.at(-1)+(item.type==='book'?1:0));
  let start=0;
  for(let i=1;i<=n&&start<regular.length;i++){
    let end=regular.length;
    if(i<n){
      const target=Math.round(total*i/n), tolerance=Math.max(2,Math.ceil(total/n*.12));
      const eligible=boundaries.filter(j=>j>start&&j<regular.length&&prefix[j]>prefix[start]&&total-prefix[j]>=n-i&&Math.abs(prefix[j]-target)<=tolerance);
      if(eligible.length) end=eligible.sort((a,b)=>Math.abs(prefix[a]-target)-Math.abs(prefix[b]-target)||a-b)[0];
      else {end=start+1;while(end<regular.length&&prefix[end]<target)end++;}
    }
    const items=regular.slice(start,end);
    cabinets.push({items,books:items.filter(x=>x.type==='book').length,gaps:items.filter(x=>x.type==='gap').length});
    start=end;
  }
  return {cabinets,optional,total};
}

export function spineShape(book) {
  const d=book?.edition?.dimensions||{}, pages=Number(book?.edition?.pages), thickness=Number(d.thicknessCm);
  const shape=bookShape(book);
  const valid=Number.isFinite(thickness)&&thickness>=.2&&thickness<=15;
  const ratio=valid?Math.max(.46,Math.min(1,thickness/4)):Number.isFinite(pages)&&pages>0?Math.max(.48,Math.min(1,pages/620)):.7;
  return {height:shape.scale,width:ratio,estimated:shape.estimated||!valid};
}

export function spineTone(key) {
  const palette=['#542f35','#28483c','#283953','#6e442d','#49364f','#5b512e','#344a4f','#72453b','#3c3c48'];
  let hash=0;
  for(const ch of norm(key))hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
  return palette[hash%palette.length];
}


/** Narrow cabinet gallery. A normalized author group is never split between
 * cabinets; a very large author receives additional bays within one cabinet. */
export function planAuthorGallery(rooms=[], rowSize=9, levels=4) {
  const capacity=rowSize*levels, authors=new Map(), optional=[];
  for(const room of rooms){
    const key=norm(room.name).replace(/[^\p{L}\p{N}]/gu,'')||'autoria a conferir';
    const group=authors.get(key)||{name:room.name,items:[]};
    for(const item of room.items){
      const quantity=item.type==='book'?spineQuantity(item.book):1;
      for(let copy=1;copy<=quantity;copy++){
        const entry={...item,room:group.name,copy,quantity};
        (room.optional?optional:group.items).push(entry);
      }
    }
    if(!room.optional&&group.items.length)authors.set(key,group);
  }
  const cabinets=[];
  let current=[];
  function flush(){
    if(!current.length)return;
    const items=current.flatMap(g=>g.items), bays=[];
    for(let offset=0;offset<items.length;offset+=capacity){
      const part=items.slice(offset,offset+capacity), rows=[];
      for(let i=0;i<part.length;i+=rowSize)rows.push(part.slice(i,i+rowSize));
      bays.push(rows);
    }
    cabinets.push({authors:current.map(g=>g.name),items,bays,books:items.filter(x=>x.type==='book').length,gaps:items.filter(x=>x.type==='gap').length});
    current=[];
  }
  for(const group of authors.values()){
    group.items.sort((a,b)=>cmp(a.collection||a.book?.work?.universe,b.collection||b.book?.work?.universe)
      || (a.volume??Number.MAX_SAFE_INTEGER)-(b.volume??Number.MAX_SAFE_INTEGER)
      || cmp(a.type==='book'?title(a.book):a.label,b.type==='book'?title(b.book):b.label)
      || a.copy-b.copy);
    const used=current.reduce((sum,g)=>sum+g.items.length,0);
    if(used+group.items.length>capacity)flush();
    current.push(group);
    if(group.items.length>=capacity)flush();
  }
  flush();
  return {cabinets,optional,total:cabinets.reduce((sum,c)=>sum+c.books,0),rowSize,levels};
}


export const GALLERY_WINGS=[
 {id:'fantasy',name:'Fantasia e universos',tone:'#496448'},
 {id:'manga',name:'Mangás e cultura japonesa',tone:'#78434b'},
 {id:'mystery',name:'Mistério e suspense',tone:'#41597a'},
 {id:'history',name:'História e civilizações',tone:'#8c623b'},
 {id:'spiritual',name:'Esoterismo e espiritualidade',tone:'#6e507a'},
 {id:'science',name:'Ciências e conhecimento',tone:'#3d7175'},
 {id:'literature',name:'Literatura e clássicos',tone:'#88524a'},
 {id:'arts',name:'Arte e cultura',tone:'#7b6943'},
 {id:'other',name:'Assuntos diversos e a classificar',tone:'#665e50'}
];
const flat = x => Array.isArray(x)?x.join(' '):text(x);
const wingRules=[
 ['manga',/\b(manga|mangas|japones|japonesa|anime|manhwa|dragon ball|evangelion|sakura card captors|cardcaptor|tsubasa reservoir|xxxholic|fullmetal|naruto|one piece|pokemon)\b/],
 ['fantasy',/\b(fantasia|fantastico|fantastica|ficcao cientifica|science fiction|terra media|senhor dos aneis|hobbit|silmarillion|harry potter|percy jackson|herois do olimpo|magnus chase|heranca|eragon|instrumentos mortais|cronicas de narnia|fundacao|mundos fantasticos)\b/],
 ['mystery',/\b(suspense|misterio|policial|thriller|detetive|crime|investigacao criminal|terror|horror|hercule poirot|miss marple|robert langdon|sherlock holmes)\b/],
 ['history',/\b(historia mundial|historia do|historia da|historia geral|historia antiga|historia medieval|historia moderna|historia contemporanea|historia militar|civilizacoes|romance historico|cronicas saxonicas|guerra mundial|biografia historica|storia d.italia|arqueologia|mitologia historica)\b/],
 ['spiritual',/\b(esoterismo|esoterico|ocultismo|oculto|wicca|bruxaria|magia cerimonial|tarot|tar[oô]|religiao|religioes|espiritualidade|cristianismo|biblia|teologia|mitologia|apocalipse|espiritismo|misticismo|deixados para tras|left behind)\b/],
 ['science',/\b(ciencia|ciencias|tecnologia|informatica|computacao|engenharia|matematica|fisica|quimica|biologia|filosofia|psicologia|administracao|educacao|academico|academica|economia|gestao|sociologia|direito|saude|medicina|referencia|manual tecnico)\b/],
 ['arts',/\b(arte|artes|fotografia|cinema|musica|arquitetura|design|pintura|teatro|historia da arte|cultura)\b/],
 ['literature',/\b(literatura|romance|poesia|poemas|classico|classicos|contos|cronicas|ficcao|literario|literaria|drama)\b/]
];
const authorRules=[
 ['fantasy',/\b(tolkien|rowling|riordan|paolini|cassandra clare|asimov|george r r martin|c s lewis)\b/],
 ['manga',/\b(clamp|akira toriyama|masashi kishimoto|eiichiro oda|hiromu arakawa|yoshiyuki sadamoto)\b/],
 ['mystery',/\b(agatha christie|dan brown|arthur conan doyle|stephen king)\b/],
 ['history',/\b(bernard cornwell)\b/],
 ['spiritual',/\b(eddie van feu|eliezer|allan kardec|eliphas levi|tim lahaye|jerry b jenkins)\b/],
 ['literature',/\b(dante alighieri|machado de assis|jose de alencar|william shakespeare)\b/]
];
export function bookWing(book) {
  const w=work(book), explicit=norm([w.group,flat(w.genres),w.collection,w.universe].filter(Boolean).join(' '));
  const subject=norm(flat(w.subjects)), heading=norm(title(book)), who=norm(author(book)).replace(/[^\p{L}\p{N}]+/gu,' ');
  // Strong catalog classification and named collections take precedence;
  // use subjects, then known author associations, then broad CDD.
  for(const [key,rule] of wingRules)if(key!=='literature'&&rule.test(explicit))return key;
  for(const [key,rule] of wingRules)if(key!=='literature'&&rule.test(subject))return key;
  for(const [key,rule] of wingRules)if(key!=='literature'&&rule.test(heading))return key;
  for(const [key,rule] of authorRules)if(rule.test(who))return key;
  const cdd=text(book?.edition?.cdd||book?.cdd);
  if(/^\d{3}/.test(cdd)){
    if(/^9/.test(cdd))return 'history';
    if(/^2/.test(cdd))return 'spiritual';
    if(/^[01356]/.test(cdd))return 'science';
    if(/^7/.test(cdd))return 'arts';
    if(/^8/.test(cdd))return 'literature';
  }
  if(wingRules.at(-1)[1].test(explicit+' '+subject))return 'literature';
  if(/^(historia|historia e civilizacoes)$/.test(explicit.trim())||/^historia$/.test(subject.trim()))return 'history';
  return 'other';
}
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export function spineWidth(book) {
  const thickness=Number(book?.edition?.dimensions?.thicknessCm);
  if(Number.isFinite(thickness)&&thickness>=.2&&thickness<=15)return {px:clamp(12+thickness*7,16,65),basis:'Espessura registrada'};
  const raw=text(book?.edition?.pages??book?.paginas);
  const pageMatch=raw.match(/^(\d{1,5})(?:\s*(?:p\.?|paginas|páginas))?$/i);
  const pages=pageMatch?Number(pageMatch[1]):0;
  if(pages>0)return {px:clamp(14+pages*.052,16,65),basis:'Estimativa pelas páginas'};
  return {px:28,basis:'Espessura ilustrativa provisória'};
}
const entryWidth=item=>item.type==='book'?spineWidth(item.book).px:27;
export const galleryCollection=item=>text(item.collection||item.book?.work?.universe);
export const gallerySegmentKey=item=>JSON.stringify([item.room,galleryCollection(item)]);
const spacing=(a,b)=>gallerySegmentKey(a)===gallerySegmentKey(b)?1:3;
/** Fill by measured/estimated width instead of a fixed item count.
 * Closed rows stretch proportionally, preserving relative thicknesses. */
export function packGalleryRows(items=[], width=300) {
  const result=[];let row=[],used=0,gaps=0,base=0;
  function flush(closed){
    if(!row.length)return;
    const scale=closed||used>=width*.87?Math.min(1.27,(width-gaps)/base):1;
    result.push(row.map(item=>({...item,displayWidth:entryWidth(item)*scale})));
    row=[];used=0;gaps=0;base=0;
  }
  for(const item of items){
    const px=entryWidth(item),gap=row.length?spacing(row.at(-1),item):0;
    if(row.length&&used+gap+px>width)flush(true);
    const realGap=row.length?spacing(row.at(-1),item):0;
    row.push(item);used+=px+realGap;gaps+=realGap;base+=px;
  }
  flush(false);return result;
}
export function planThematicGallery(rooms=[],width=300,levels=4) {
  const authors=new Map(),optional=[];
  for(const room of rooms){
    const key=norm(room.name).replace(/[^\p{L}\p{N}]/gu,'')||'autoria a conferir';
    const g=authors.get(key)||{name:room.name,items:[],votes:new Map(),series:new Set()};
    for(const item of room.items){
      const quantity=item.type==='book'?spineQuantity(item.book):1;
      if(item.type==='book'&&!room.optional){
        const wing=bookWing(item.book);g.votes.set(wing,(g.votes.get(wing)||0)+1);
        if(item.collection||item.book?.work?.universe)g.series.add(item.collection||item.book.work.universe);
      }
      for(let copy=1;copy<=quantity;copy++){
        const entry={...item,room:g.name,copy,quantity};
        (room.optional?optional:g.items).push(entry);
      }
    }
    if(!room.optional&&g.items.length)authors.set(key,g);
  }
  const wings=GALLERY_WINGS.map(wing=>({...wing,groups:[],cabinets:[]}));
  for(const g of authors.values()){
    // A single author remains together; use the dominant informative subject.
    const votes=[...g.votes.entries()].filter(([id])=>id!=='other');
    votes.sort((a,b)=>b[1]-a[1]||GALLERY_WINGS.findIndex(x=>x.id===a[0])-GALLERY_WINGS.findIndex(x=>x.id===b[0]));
    (wings.find(x=>x.id===(votes[0]?.[0]||'other'))).groups.push(g);
    g.items.sort((a,b)=>cmp(a.collection||a.book?.work?.universe,b.collection||b.book?.work?.universe)
      || (a.volume??Number.MAX_SAFE_INTEGER)-(b.volume??Number.MAX_SAFE_INTEGER)
      || cmp(a.type==='book'?title(a.book):a.label,b.type==='book'?title(b.book):b.label)||a.copy-b.copy);
  }
  function cabinet(groups){
    const items=groups.flatMap(g=>g.items),rows=packGalleryRows(items,width),bays=[];
    for(let i=0;i<rows.length;i+=levels)bays.push(rows.slice(i,i+levels));
    return {authors:groups.map(g=>g.name),items,bays,books:items.filter(x=>x.type==='book').length,gaps:items.filter(x=>x.type==='gap').length};
  }
  for(const wing of wings){
    // Major universes and substantial collections lead instead of global A–Z.
    wing.groups.sort((a,b)=>(b.series.size>0)-(a.series.size>0)||b.items.length-a.items.length||cmp(a.name,b.name));
    let current=[];
    for(const g of wing.groups){
      if(current.length&&packGalleryRows([...current,g].flatMap(x=>x.items),width).length>levels){wing.cabinets.push(cabinet(current));current=[];}
      current.push(g);
      if(packGalleryRows(current.flatMap(x=>x.items),width).length>=levels){wing.cabinets.push(cabinet(current));current=[];}
    }
    if(current.length)wing.cabinets.push(cabinet(current));
  }
  const activeWings=wings.filter(w=>w.cabinets.length);
  const cabinets=activeWings.flatMap(w=>w.cabinets);
  const optionalRows=packGalleryRows(optional,width),optionalCabinets=[];
  for(let i=0;i<optionalRows.length;i+=levels){
    const rows=optionalRows.slice(i,i+levels),items=rows.flat();
    optionalCabinets.push({authors:['Expansões opcionais'],items,bays:[rows],books:0,gaps:items.length});
  }
  return {wings:activeWings,cabinets,optionalCabinets,total:cabinets.reduce((sum,c)=>sum+c.books,0),levels};
}


/** Descriptive cabinet name and real collection labels, never inventing a saga. */
export function galleryCabinetIdentity(cabinet,wing='Estante'){
  const entries=new Map();
  for(const item of cabinet.items||[]){
    if(item.type!=='book')continue;
    const name=galleryCollection(item);
    if(!name)continue;
    const key=norm(name);
    const info=entries.get(key)||{name,count:0};info.count++;entries.set(key,info);
  }
  const collections=[...entries.values()].sort((a,b)=>b.count-a.count||cmp(a.name,b.name)).map(x=>x.name);
  const authors=(cabinet.authors||[]).filter(Boolean);
  const principal=entries.size?[...entries.values()].sort((a,b)=>b.count-a.count||cmp(a.name,b.name))[0]:null;
  let name;
  if(principal&&principal.count>=(cabinet.books||1)*.65)name=principal.name;
  else if(authors.length===1)name=authors[0];
  else if(collections.length>=2)name=collections.slice(0,2).join(' · ');
  else if(collections.length===1)name=collections[0]+' e outras obras';
  else name=authors.slice(0,2).join(' · ')||wing;
  if(!collections.length&&authors.length>2)name+=' e outros autores';
  return {name,collections,authors};
}
const workToken=value=>norm(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const repeatSeries=book=>workToken(collection(book)||work(book).universe);
const genericVolumeToken=value=>/^(?:(?:volume|vol|tomo|edicao|ed|numero|n|no|capitulo|cap|livro|manga|revista)(?:\s+\d+)?|\d+|[ivxlcdm]+)$/.test(value);
function repeatBase(book){
  const original=workToken(title(book)),a=workToken(author(book)),series=repeatSeries(book);
  const who=a.replace(/\s+/g,''),record='record:'+text(book.id||book.codigo);
  if(!original||/^(titulo a confirmar|titulo nao identificado|sem titulo|desconhecido)$/.test(original)||!who)return record;
  let t=original;
  if(series&&t.startsWith(series+' '))t=t.slice(series.length).trim().replace(/^(e|and)\s+/,'');
  if(/rowling/.test(who))t=t.replace(/^(?:harry potter|hp) e\s+/,'');
  // Generic numbered titles are only meaningful inside their own collection.
  // CLAMP's Sakura, Tsubasa and xxxHOLiC volume 1 must never become one work.
  if(!t||t===series||genericVolumeToken(t)){
    if(!series)return record;
    const fromTitle=t.match(/(?:^|\s)(\d+)$/)?.[1],number=recordVolume(book)??(fromTitle!==undefined?Number(fromTitle):null);
    if(number===null)return record;
    return who+'|series:'+series+'|volume:'+number;
  }
  return who+'|'+t;
}

/** Index physical quantities plus separate records of the same work.
 * A repetition is not a declaration that editions or physical copies have
 * been reconciled: the existing inventory workflow remains authoritative. */
export function indexGalleryRepeats(books=[]){
  const buckets=new Map(),byId=new Map(),groups=[];
  for(const b of books){
    const id=text(b.id||b.codigo);if(!id)continue;
    const key=repeatBase(b);
    if(!buckets.has(key))buckets.set(key,[]);
    if(!buckets.get(key).some(x=>text(x.id||x.codigo)===id))buckets.get(key).push(b);
  }
  for(const [base,rows] of buckets){
    const knownVolumes=[...new Set(rows.map(recordVolume).filter(v=>v!==null))];
    const knownSeries=[...new Set(rows.map(repeatSeries).filter(Boolean))];
    const partitions=new Map();
    for(const b of rows){
      // Explicitly different series are incompatible, even when a stripped
      // subtitle and volume number coincide. Unknown metadata is conservative.
      const seriesPart=knownSeries.length>1?(repeatSeries(b)||'unknown-series'):'all-series';
      const volumePart=knownVolumes.length>1?String(recordVolume(b)??'unknown'):'all-volumes';
      const key=seriesPart+'|'+volumePart;
      if(!partitions.has(key))partitions.set(key,[]);
      partitions.get(key).push(b);
    }
    for(const [part,items] of partitions){
      const ordered=items.slice().sort((a,b)=>cmp(a.id||a.codigo,b.id||b.codigo));
      const total=ordered.reduce((sum,b)=>sum+spineQuantity(b),0);
      if(total<2)continue;
      const key=base+'|'+part;
      const group={key,title:title(ordered[0])||'Título a conferir',author:author(ordered[0]),total,records:ordered.length,ids:ordered.map(b=>text(b.id||b.codigo))};
      let offset=0;
      for(const b of ordered){
        byId.set(text(b.id||b.codigo),{...group,offset});
        offset+=spineQuantity(b);
      }
      groups.push(group);
    }
  }
  groups.sort((a,b)=>cmp(a.title,b.title)||cmp(a.author,b.author));
  return {groups,byId};
}


// Compact display-only naming. Full bibliographic names stay in the catalog,
// inspector, navigation options and title/aria descriptions.
function briefName(value,max=24){
  const clean=text(value).replace(/\s*\([^)]*\)/g,'').replace(/^\s*(?:coleção|colecao|série|serie)\s*[:–—-]?\s*/i,'').replace(/\s+/g,' ').trim();
  if(!clean)return '';
  if(clean.length<=max)return clean;
  const words=clean.split(' '),chosen=[];
  for(const word of words){if([...chosen,word].join(' ').length>max)break;chosen.push(word);}
  while(chosen.length>1&&/^(?:e|de|da|do|das|dos|a|o|as|os|em)$/i.test(chosen.at(-1)))chosen.pop();
  return chosen.join(' ')||clean.slice(0,max);
}
export function galleryShortAuthor(value){
  const name=text(value);if(!name)return 'Autoria a conferir';
  if(/^(?:autoria a conferir|sem grupo)$/i.test(name))return name;
  if(/^complemento opcional|^expansao opcional/i.test(norm(name)))return 'Expansões';
  const initial=name.match(/^[A-ZÁÉÍÓÚÇ]{3,}(?:\b|$)/)?.[0];
  if(initial)return initial;
  const parts=name.split(/\s+(?:e|&|and)\s+|;\s*/i).filter(Boolean);
  const surnames=parts.map(part=>part.trim().split(/\s+/).at(-1)?.replace(/[.,;]$/,'')).filter(Boolean);
  return briefName(surnames.join(' & ')||name,22);
}
export function galleryShortCollection(value){
  const n=norm(value);
  const known=[
    [/percy jackson.*olimpianos|percy jackson/, 'Percy Jackson'],
    [/cronicas dos kane|\bkane\b/, 'Kane'],
    [/herois do olimpo/, 'Heróis do Olimpo'],
    [/provacoes de apolo|\bapolo\b/, 'Apolo'],
    [/magnus chase/, 'Magnus Chase'],
    [/senhor dos aneis/, 'Senhor dos Anéis'],
    [/legendarium|legendario de tolkien/, 'Legendário'],
    [/terra media/, 'Terra-média'],
    [/neon genesis evangelion|evangelion/, 'Evangelion'],
    [/sakura card captors|cardcaptor sakura/, 'Sakura'],
    [/tsubasa/, 'Tsubasa'],
    [/xxxholic/, 'xxxHOLiC'],
    [/dragon ball z/, 'Dragon Ball Z'],
    [/dragon ball/, 'Dragon Ball'],
    [/harry potter/, 'Harry Potter'],
    [/animais fantasticos/, 'Animais Fantásticos'],
    [/cronicas saxonicas/, 'Crônicas Saxônicas'],
    [/instrumentos mortais/, 'Instrumentos Mortais'],
    [/hercule poirot/, 'Poirot'],
    [/deixados para tras/, 'Deixados para Trás'],
    [/wicca/, 'Wicca']
  ];
  return known.find(([rule])=>rule.test(n))?.[1]||briefName(value,23);
}
function cabinetFamily(item,context){
  const b=item.book||{},a=norm(item.room||author(b));
  const tag=norm([galleryCollection(item),work(b).universe,title(b)].join(' '));
  if(/riordan/.test(a)&&context.riordan)return 'Mitologias';
  if(/tolkien/.test(a)&&context.tolkien)return 'Terra-média';
  if(/rowling/.test(a)&&/harry potter|mundo bruxo|animais fantasticos/.test(tag))return 'Mundo Bruxo';
  if(/\bclamp\b/.test(a))return 'CLAMP';
  if(/evangelion/.test(tag))return 'Evangelion';
  if(/dragon ball/.test(tag))return 'Dragon Ball';
  return galleryShortCollection(work(b).universe||galleryCollection(item))||galleryShortAuthor(item.room||author(b));
}
export function galleryCabinetTitle(cabinet,wing='Estante'){
  const items=(cabinet.items||[]).filter(i=>i.type==='book');
  const context={riordan:items.some(i=>/riordan/.test(norm(i.room))&&/percy jackson|olimpo|kane|magnus chase|apolo|mitologia/.test(norm([galleryCollection(i),work(i.book).universe,title(i.book)].join(' ')))),
    tolkien:items.some(i=>/tolkien/.test(norm(i.room))&&/terra media|legendarium|legendario|senhor dos aneis|hobbit|silmarillion|filhos de hurin|contos inacabados/.test(norm([galleryCollection(i),work(i.book).universe,title(i.book)].join(' '))))};
  const counts=new Map();
  for(const item of items){const family=cabinetFamily(item,context);if(family)counts.set(family,(counts.get(family)||0)+1);}
  const ranked=[...counts].sort((a,b)=>b[1]-a[1]||cmp(a[0],b[0])).map(x=>x[0]);
  if(!ranked.length)return briefName(wing,29)||'Estante';
  if(ranked.length===1)return briefName(ranked[0],29);
  const first=ranked[0],second=ranked[1];
  return first.length+second.length+3<=32?first+' & '+second:briefName(first,14)+' & '+briefName(second,14);
}
export function galleryRowLabel(items=[]){
  const groups=new Map(),details=[];
  for(const item of items){
    const authorName=text(item.room)||'Autoria a conferir',series=galleryCollection(item);
    if(!groups.has(authorName))groups.set(authorName,new Set());
    if(series)groups.get(authorName).add(series);
  }
  const compact=[];
  for(const [name,series] of groups){
    const values=[...series];details.push(name+(values.length?' · '+values.join(' / '):''));
    const shortAuthor=galleryShortAuthor(name),shortSeries=[...new Set(values.map(galleryShortCollection).filter(Boolean))];
    const prefix=shortAuthor+(shortSeries.length?' · ':'');
    let chosen=[];
    for(const value of shortSeries){if(chosen.length&&prefix.length+[...chosen,value].join(' / ').length>45)break;chosen.push(value);}
    let label=prefix+chosen.join(' / ');
    if(chosen.length<shortSeries.length)label+=' +'+(shortSeries.length-chosen.length);
    compact.push(label);
  }
  // Mixed rows prefer showing every author plus a concise series rather than
  // erasing an author when one lengthy collection consumes the plaque.
  if(groups.size>1&&groups.size<=3&&compact.join(' | ').length>49){
    const budget=Math.floor((49-(groups.size-1)*3)/groups.size),mixed=[];
    for(const [name,series] of groups){
      const who=briefName(galleryShortAuthor(name),budget);
      let saga=galleryShortCollection([...series][0]||'');
      saga=({'Heróis do Olimpo':'Olimpo','Senhor dos Anéis':'Anéis','Crônicas Saxônicas':'Saxônicas'})[saga]||saga;
      const remaining=budget-who.length-3;
      if(saga&&remaining>=5)mixed.push(who+' · '+briefName(saga,remaining));else mixed.push(who);
    }
    if(mixed.join(' | ').length<=49)return {label:mixed.join(' | '),full:details.join(' | ')};
  }
  let selected=[];
  for(const label of compact){if(selected.length&&[...selected,label].join(' | ').length>49)break;selected.push(label);}
  let display=selected.join(' | ');
  if(selected.length<compact.length){
    if(selected.length===1&&display.length>42)display=briefName(display,42);
    display+=' +'+(compact.length-selected.length);
  }
  return {label:display,full:details.join(' | ')};
}


/** Explicit shared universes outrank authors in the physical gallery.
 * Only high-confidence named aliases are combined; an unlabelled work falls
 * back to its author rather than guessing a universe. */
export function galleryUniverse(book,itemCollection=''){
  const w=work(book||{}),rawUniverse=text(w.universe),explicit=/^(?:sem universo|a confirmar|nao definido|nao se aplica|desconhecido|outros|sem grupo|fantasia|mangas|cultura japonesa|literatura)$/i.test(norm(rawUniverse))?'':rawUniverse,series=text(itemCollection||collection(book||{}));
  const tag=norm(explicit||[series,title(book||{})].join(' ')),who=norm(author(book||{}));
  if(/mundo bruxo|wizarding world|harry potter|biblioteca de hogwarts|animais fantasticos e onde habitam/.test(tag))return 'Mundo Bruxo';
  if(/legendarium de tolkien|legendario de tolkien|terra media|middle earth|senhor dos aneis|\bo hobbit\b|\bsilmarillion\b|filhos de hurin/.test(tag)||/tolkien/.test(who)&&/contos inacabados/.test(tag))return 'Legendarium de Tolkien';
  return explicit;
}
function universeRole(item){
  const b=item.book||{},w=work(b),series=norm(item.collection),role=norm(w.collectionRole),name=norm(title(b));
  if(/complementar|derivad|guia|pop.up|making of|spin.off|adaptacao|livro ilustrado/.test(role)||/\bguia ilustrado\b|\bpop.up\b/.test(name))return 2;
  if(/principal|romance original|serie original/.test(role)||/^(harry potter|o senhor dos aneis|senhor dos aneis|percy jackson e os olimpianos)$/.test(series))return 0;
  return 1;
}
export function planUniverseGallery(rooms=[],width=300,levels=4){
  const units=new Map(),optional=[];
  for(const room of rooms){
    const bySeries=new Map();
    for(const item of room.items){
      if(item.type!=='book')continue;
      const u=galleryUniverse(item.book,item.collection),key=norm(item.collection);
      if(key&&u){if(!bySeries.has(key))bySeries.set(key,new Set());bySeries.get(key).add(u);}
    }
    for(const item of room.items){
      const quantity=item.type==='book'?spineQuantity(item.book):1;
      if(room.optional){
        for(let copy=1;copy<=quantity;copy++)optional.push({...item,room:room.name,copy,quantity});
        continue;
      }
      const options=bySeries.get(norm(item.collection));
      const u=item.type==='book'?galleryUniverse(item.book,item.collection):options?.size===1?[...options][0]:galleryUniverse({},item.collection);
      const key=u?'u:'+norm(u):'a:'+(norm(room.name).replace(/[^\p{L}\p{N}]/gu,'')||'autoria a conferir');
      const unit=units.get(key)||{name:u||room.name,universe:u,items:[],votes:new Map(),series:new Set(),authorNames:new Map()};
      const authorKey=norm(room.name).replace(/[^\p{L}\p{N}]/gu,'');
      if(!unit.authorNames.has(authorKey))unit.authorNames.set(authorKey,room.name);
      const roomName=unit.authorNames.get(authorKey);
      if(item.type==='book'){
        const wing=bookWing(item.book);unit.votes.set(wing,(unit.votes.get(wing)||0)+1);
        if(item.collection)unit.series.add(item.collection);
      }
      for(let copy=1;copy<=quantity;copy++)unit.items.push({...item,room:roomName,universe:u,copy,quantity});
      units.set(key,unit);
    }
  }
  const wings=GALLERY_WINGS.map(wing=>({...wing,groups:[],cabinets:[]}));
  for(const unit of units.values()){
    const votes=[...unit.votes].filter(([id])=>id!=='other').sort((a,b)=>b[1]-a[1]||GALLERY_WINGS.findIndex(x=>x.id===a[0])-GALLERY_WINGS.findIndex(x=>x.id===b[0]));
    const key=/mundo bruxo|legendarium de tolkien/.test(norm(unit.universe))?'fantasy':votes[0]?.[0]||'other';
    wings.find(w=>w.id===key).groups.push(unit);
    const seriesRank=new Map();
    for(const item of unit.items)if(item.type==='book'){const key=norm(item.collection);if(key)seriesRank.set(key,Math.min(seriesRank.get(key)??99,universeRole(item)));}
    const rank=item=>item.type==='gap'?(seriesRank.get(norm(item.collection))??1):universeRole(item);
    unit.items.sort((a,b)=>rank(a)-rank(b)||cmp(a.collection||a.universe,b.collection||b.universe)
      || (a.volume??Number.MAX_SAFE_INTEGER)-(b.volume??Number.MAX_SAFE_INTEGER)
      || cmp(a.room,b.room)||cmp(a.type==='book'?title(a.book):a.label,b.type==='book'?title(b.book):b.label)||a.copy-b.copy);
  }
  function cabinet(groups){
    const items=groups.flatMap(g=>g.items),rows=packGalleryRows(items,width),bays=[];
    for(let i=0;i<rows.length;i+=levels)bays.push(rows.slice(i,i+levels));
    return {authors:[...new Set(items.map(i=>i.room))],universes:[...new Set(groups.map(g=>g.universe).filter(Boolean))],items,bays,books:items.filter(x=>x.type==='book').length,gaps:items.filter(x=>x.type==='gap').length};
  }
  for(const wing of wings){
    wing.groups.sort((a,b)=>Number(!!b.universe)-Number(!!a.universe)||(b.series.size>0)-(a.series.size>0)||b.items.length-a.items.length||cmp(a.name,b.name));
    let current=[];
    for(const g of wing.groups){
      if(current.length&&packGalleryRows([...current,g].flatMap(x=>x.items),width).length>levels){wing.cabinets.push(cabinet(current));current=[];}
      current.push(g);
      if(packGalleryRows(current.flatMap(x=>x.items),width).length>=levels){wing.cabinets.push(cabinet(current));current=[];}
    }
    if(current.length)wing.cabinets.push(cabinet(current));
  }
  const activeWings=wings.filter(w=>w.cabinets.length),cabinets=activeWings.flatMap(w=>w.cabinets),optionalRows=packGalleryRows(optional,width),optionalCabinets=[];
  for(let i=0;i<optionalRows.length;i+=levels){
    const rows=optionalRows.slice(i,i+levels),items=rows.flat();optionalCabinets.push({authors:['Expansões opcionais'],universes:[],items,bays:[rows],books:0,gaps:items.length});
  }
  return {wings:activeWings,cabinets,optionalCabinets,total:cabinets.reduce((sum,c)=>sum+c.books,0),levels};
}

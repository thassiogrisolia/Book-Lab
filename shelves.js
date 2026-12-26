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

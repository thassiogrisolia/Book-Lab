import {canonicalISBN} from './bie-isbn.mjs';
import {SOURCE_FAMILIES} from './bie-classification.mjs';
export const RELATIONS_POLICY='1.0-draft';
export const NODE_TYPES=Object.freeze(['work','expression','edition','printing','exemplar','title','collection','universe']);
export const RELATION_TYPES=Object.freeze({
 'expression-of':{from:['expression'],to:['work'],single:true},
 'edition-of':{from:['edition'],to:['work','expression'],single:true},
 'printing-of':{from:['printing'],to:['edition'],single:true},
 'exemplar-of':{from:['exemplar'],to:['edition','printing'],single:true},
 'title-of':{from:['title'],to:['work','expression'],single:true},
 'translation-of':{from:['expression'],to:['expression']},
 'follows':{from:['work'],to:['work']},
 'member-of':{from:['work'],to:['collection']},
 'in-universe':{from:['work','collection'],to:['universe']},
 'possible-duplicate':{from:['work','expression','edition','printing','exemplar'],to:['work','expression','edition','printing','exemplar'],symmetric:true,sameType:true},
 'distinct-copy':{from:['exemplar'],to:['exemplar'],symmetric:true}
});
const text=v=>typeof v==='string'?v.trim():'';
const present=v=>text(v).length>0;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const families=new Set(SOURCE_FAMILIES.map(f=>f.id));
const ownership=new Set(['owned','on-loan','not-owned','unknown']);
const relationshipKey=e=>JSON.stringify([e.type,e.from,e.to]);
function normalizeEdge(e,nodes){
 if(!e||!Object.hasOwn(RELATION_TYPES,e.type)||!nodes.has(e.from)||!nodes.has(e.to)||e.from===e.to)return null;
 const spec=RELATION_TYPES[e.type],a=nodes.get(e.from),b=nodes.get(e.to);
 if(!spec.from.includes(a.type)||!spec.to.includes(b.type)||(spec.sameType&&a.type!==b.type))return null;
 let {from,to}=e;
 if(spec.symmetric&&from>to)[from,to]=[to,from];
 return {type:e.type,from,to};
}
function uniqueId(item,seen){
 if(!item||!present(item.id)||seen.has(item.id))throw Error('Missing or duplicate ID');
 seen.add(item.id);
}
function outgoing(edges,type,from){return edges.filter(e=>e.type===type&&e.from===from);}
function reaches(edges,type,from,target){
 const todo=[from],seen=new Set();
 while(todo.length){
  const node=todo.pop();if(node===target)return true;
  if(seen.has(node))continue;seen.add(node);
  for(const e of outgoing(edges,type,node))todo.push(e.to);
 }
 return false;
}
function parent(edges,type,id){
 const targets=[...new Set(outgoing(edges,type,id).map(e=>e.to))];
 return targets.length===1?targets[0]:null;
}
function exemplarEdition(id,edges,nodes){
 const target=parent(edges,'exemplar-of',id);
 if(!target)return null;
 return nodes.get(target).type==='edition'?target:parent(edges,'printing-of',target);
}
function exemplarWork(id,edges,nodes){
 const edition=exemplarEdition(id,edges,nodes);
 if(!edition)return null;
 const target=parent(edges,'edition-of',edition);
 if(!target)return null;
 return nodes.get(target).type==='work'?target:parent(edges,'expression-of',target);
}
function eligibleEvidence(e,nodes,asOf){
 const edge=normalizeEdge(e,nodes);
 if(!edge)return {reason:'invalid-endpoints-or-type'};
 if(!nodes.get(edge.from).verified||!nodes.get(edge.to).verified)return {reason:'identity-unverified'};
 if(e.verified!==true)return {reason:'unverified-evidence'};
 if(!validDate(e.observedAt)||e.observedAt>asOf)return {reason:'invalid-date'};
 if(!['catalog','publisher-document','physical-document','bibliographic-study'].includes(e.kind))return {reason:'context-only'};
 if(!families.has(e.sourceFamily))return {reason:'unknown-source-family'};
 if((e.sourceFamily==='physical')!==(e.kind==='physical-document'))return {reason:'physical-source-mismatch'};
 if(!present(e.reference)||!present(e.finding)||!present(e.source))return {reason:'incomplete-evidence'};
 if(!['support','contradict'].includes(e.stance))return {reason:'invalid-stance'};
 return {edge};
}
export function assessRelations({nodes:input=[],existing=[],evidence=[],manifests=[],inventoryComplete=false,asOf=new Date().toISOString().slice(0,10)}={}){
 if(!validDate(asOf)||![input,existing,evidence,manifests].every(Array.isArray))throw new TypeError('Invalid relations input');
 const nodes=new Map(),ids=new Set();
 for(const n of input){
  uniqueId(n,ids);
  if(!NODE_TYPES.includes(n.type)||!present(n.label))throw Error('Invalid node');
  if(n.type==='exemplar'&&!ownership.has(n.ownership||'unknown'))throw Error('Invalid ownership');
  nodes.set(n.id,{id:n.id,type:n.type,label:text(n.label),verified:n.verified===true,...(n.type==='edition'?{isbn:canonicalISBN(n.isbn)}:{}),...(n.type==='exemplar'?{ownership:n.ownership||'unknown',ownershipVerified:n.ownershipVerified===true}:{})});
 }
 const preserved=[],issues=[],confirmed=[];
 for(const e of existing){
  const edge=normalizeEdge(e,nodes);
  if(!edge){issues.push({reason:'invalid-existing-edge',edge:e});continue;}
  const item={...edge,verified:e.verified===true,reference:text(e.reference)};
  preserved.push(item);
  if(item.verified&&present(item.reference)&&nodes.get(edge.from).verified&&nodes.get(edge.to).verified&&!['possible-duplicate','distinct-copy'].includes(edge.type))confirmed.push(edge);
 }
 for(const e of confirmed){
  const spec=RELATION_TYPES[e.type];
  if(spec.single&&new Set(outgoing(preserved,e.type,e.from).map(x=>x.to)).size>1)issues.push({reason:'existing-parent-conflict',edge:e});
  if(['follows','translation-of'].includes(e.type)&&reaches(confirmed,e.type,e.to,e.from))issues.push({reason:'existing-cycle',edge:e});
 }
 const verifiedGraph=confirmed.filter(e=>!issues.some(i=>i.edge&&relationshipKey(i.edge)===relationshipKey(e)));
 const groups=new Map(),excluded=[],evidenceIds=new Set();
 for(const e of evidence){
  uniqueId(e,evidenceIds);
  const {edge,reason}=eligibleEvidence(e,nodes,asOf);
  if(reason){excluded.push({id:e.id,reason});continue;}
  const key=relationshipKey(edge);
  if(!groups.has(key))groups.set(key,{...edge,support:[],contradict:[]});
  groups.get(key)[e.stance].push({id:e.id,family:e.sourceFamily,kind:e.kind,source:text(e.source),reference:text(e.reference),finding:text(e.finding),observedAt:e.observedAt});
 }
 const candidates=[...groups.values()].map(g=>{
  const physical=g.support.some(e=>e.kind==='physical-document'),independentFamilies=[...new Set(g.support.map(e=>e.family))];
  const sufficient=physical||independentFamilies.length>=2;
  return {...g,physical,independentFamilies,sufficient};
 });
 const proposedEdges=candidates.filter(c=>c.sufficient&&!c.contradict.length&&!['distinct-copy','possible-duplicate'].includes(c.type));
 const combined=[...preserved,...proposedEdges];
 const reviewGraph=verifiedGraph.filter(e=>!candidates.some(c=>
  (relationshipKey(c)===relationshipKey(e)&&c.contradict.length)||
  (RELATION_TYPES[e.type].single&&c.type===e.type&&c.from===e.from&&c.to!==e.to&&c.sufficient&&!c.contradict.length)
 ));
 const decisions=candidates.map(c=>{
  const spec=RELATION_TYPES[c.type], key=relationshipKey(c);
  const isExisting=preserved.some(e=>relationshipKey(e)===key);
  let reason='insufficient-evidence',state='insufficient';
  const parentConflict=spec.single&&new Set(outgoing(combined,c.type,c.from).map(x=>x.to)).size>1;
  const cycle=['follows','translation-of'].includes(c.type)&&reaches(combined,c.type,c.to,c.from);
  const opposite=c.type==='distinct-copy'?'possible-duplicate':c.type==='possible-duplicate'&&nodes.get(c.from).type==='exemplar'?'distinct-copy':null;
  const oppositeSupported=opposite&&[...preserved,...candidates.filter(x=>x.sufficient&&!x.contradict.length)].some(x=>x.type===opposite&&x.from===c.from&&x.to===c.to);
  const adverse=c.contradict.length>0||parentConflict||cycle||oppositeSupported;
  if(isExisting){state='preserve';reason=adverse?'existing-requires-review':'existing-relation';}
  else if(adverse){state='review-conflict';reason=c.contradict.length?'contradictory-evidence':parentConflict?'multiple-parents':cycle?'cycle':'opposed-copy-relations';}
  else if(c.type==='distinct-copy'){
   const a=exemplarEdition(c.from,reviewGraph,nodes),b=exemplarEdition(c.to,reviewGraph,nodes);
   if(c.physical&&a&&a===b){state='propose';reason='physical-distinct-copies-same-edition';}
   else reason='physical-distinction-and-confirmed-edition-required';
  }else if(c.sufficient){state=c.type==='possible-duplicate'?'review-duplicate':'propose';reason=c.type==='possible-duplicate'?'manual-duplicate-review':'documented-relation';}
  return {...c,state,reason,conflicting:adverse,writeAllowed:false,automaticApproval:false};
 });
 // Same ISBN suggests review, not equality of editions, printings or copies.
 const isbnGroups=new Map();
 for(const n of nodes.values())if(n.type==='edition'&&n.isbn){
  if(!isbnGroups.has(n.isbn))isbnGroups.set(n.isbn,[]);
  isbnGroups.get(n.isbn).push(n.id);
 }
 const duplicateHints=[...isbnGroups].filter(([,v])=>v.length>1).map(([isbn,editionIds])=>({isbn,editionIds,state:'review-duplicate',reason:'same-isbn-not-proof-of-duplicate',writeAllowed:false}));
 const owned=new Map(),uncertain=new Set(),unresolved=[];
 for(const n of nodes.values())if(n.type==='exemplar'){
  const work=exemplarWork(n.id,reviewGraph,nodes);
  if(n.verified&&n.ownershipVerified&&n.ownership==='not-owned')continue;
  if(!work){unresolved.push(n.id);continue;}
  if(n.verified&&n.ownershipVerified&&(n.ownership==='owned'||n.ownership==='on-loan')){
   if(!owned.has(work))owned.set(work,[]);
   owned.get(work).push({exemplarId:n.id,status:n.ownership});
  }else uncertain.add(work);
 }
 const manifestIds=new Set();
 const collections=manifests.map(m=>{
  uniqueId(m,manifestIds);
  if(!Array.isArray(m.slots)||nodes.get(m.collectionId)?.type!=='collection')throw Error('Invalid collection manifest');
  const verified=m.verified===true&&nodes.get(m.collectionId).verified&&present(m.reference)&&present(m.source)&&validDate(m.observedAt)&&m.observedAt<=asOf;
  const slotIds=new Set();
  const slots=m.slots.map(s=>{
   uniqueId(s,slotIds);
   const work=nodes.get(s.workId),linked=reviewGraph.some(e=>e.type==='member-of'&&e.from===s.workId&&e.to===m.collectionId);
   const copies=owned.get(s.workId)||[];
   let state='unconfirmed';
   if(verified&&work?.type==='work'&&work.verified&&linked){
    if(copies.length)state='present';
    else if(inventoryComplete===true&&!unresolved.length&&!uncertain.has(s.workId))state='not-in-declared-inventory';
   }
   return {id:s.id,workId:s.workId,label:work?.label||text(s.label)||s.id,state,copies};
  });
  return {id:m.id,collectionId:m.collectionId,verified,manifestComplete:m.complete===true&&verified,source:text(m.source),reference:text(m.reference),observedAt:m.observedAt,slots};
 });
 return {policy:RELATIONS_POLICY,asOf,nodes:[...nodes.values()],preserved,issues,decisions,excludedEvidence:excluded,duplicateHints,collections,inventoryComplete:inventoryComplete===true,unresolvedExemplars:unresolved,writeAllowed:false,automaticApproval:false,mergeAllowed:false};
}

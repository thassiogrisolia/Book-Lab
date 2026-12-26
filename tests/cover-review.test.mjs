import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,BookStore} from '../data.js';
import {lookupKey} from '../covers.js';
import {reviewQueue,reviewCandidates,reviewConfidence,reviewCoverEdit,reviewMismatch,recentCoverSelections,undoRecentCover,planCoverUndos} from '../cover-review.js';
const base={url:'https://covers.openlibrary.org/b/id/100-M.jpg',source:'Open Library',title:'Fantastic Mr Fox',authors:['Roald Dahl'],isbns:['0140328726'],publishers:['Puffin'],years:['1988'],languages:['eng'],editionSpecific:true};
const candidate=(n=100,extra={})=>({...base,url:'https://covers.openlibrary.org/b/id/'+n+'-M.jpg',...extra});
function book(id='a',rows=[candidate(),candidate(101,{publishers:['Outra']})]){
 const b=normalizeBook({id,work:{title:'Fantastic Mr Fox',authors:['Roald Dahl'],collection:'Coleção Dahl',language:'Inglês'},edition:{isbn13:'9780140328721',publisher:'Puffin',year:'1988'},ownership:{quantity:2,status:'Emprestado'},media:{frontPhotoRef:1},workflow:{approval:'Pendente'}});
 b.media.coverSearch={key:lookupKey(b),candidates:rows};return b;
}
const hasCover=b=>!!b.media.digitalCover?.url;
test('fila respeita ISBN, autor, coleção, confiança, pulados e capas protegidas',()=>{
 const b=book();assert.equal(reviewQueue([b],hasCover).length,1);
 assert.equal(reviewQueue([b],hasCover,{query:'colecao dahl',isbnOnly:true}).length,1);
 assert.equal(reviewQueue([b],hasCover,{query:'978-0-14-032872-1'}).length,1);
 assert.equal(reviewQueue([b],hasCover,{query:'inexistente'}).length,0);
 assert.equal(reviewQueue([b],hasCover,{skipped:new Set(['a'])}).length,0);
 assert.equal(reviewQueue([b],hasCover,{confidence:'strong'})[0].rows.length,1);
 assert.equal(reviewQueue([b],hasCover,{confidence:'divergent'})[0].rows.length,1);
 for(const variant of [{media:{...b.media,cleanCoverData:true}},{media:{...b.media,digitalCover:{mode:'manual'}}},{workflow:{...b.workflow,trashedAt:'2026-01-01'}}]){
  assert.equal(reviewQueue([{...b,...variant}],hasCover).length,0);
 }
});
test('rejeição individual mantém sugestões restantes e aprovação não altera dados do exemplar',async()=>{
 const b=book(),rows=reviewCandidates(b),rejected=reviewCoverEdit(b,rows[0],'reject',hasCover);
 assert.equal(reviewCandidates(rejected).length,1);assert.equal(reviewCandidates(b).length,2);
 assert.equal(rejected.media.rejectedCoverUrls[0],rows[0].url);
 assert.equal(reviewConfidence(reviewCandidates(rejected)[0]),'divergent');
 const approved=reviewCoverEdit(b,rows[0],'approve',hasCover);
 assert.equal(approved.media.digitalCover.mode,'manual');assert.equal(approved.workflow.coverApproval,'Aprovado');
 assert.equal(approved.workflow.approval,b.workflow.approval);assert.deepEqual(approved.ownership,b.ownership);
 assert.deepEqual(approved.work,b.work);assert.deepEqual(approved.edition,b.edition);assert.equal(approved.media.frontPhotoRef,b.media.frontPhotoRef);
 assert.equal(reviewQueue([approved],hasCover).length,0);assert.throws(()=>reviewCoverEdit(approved,rows[0],'reject',hasCover));
 const store=new BookStore({persistence:false});await store.upsert(b);await store.upsert(approved);
 assert.equal(store.get(b.id).media.digitalCover.url,rows[0].url);
});
test('cache de outra edição e candidato rejeitado não entram na fila',()=>{
 const b=book('b',[candidate(),candidate(101,{rejected:true})]);
 assert.equal(reviewCandidates(b).length,1);b.edition.year='2020';assert.equal(reviewCandidates(b).length,0);
});

test('título incompatível é bloqueado até mesmo quando ISBN coincide; volume incompatível também',()=>{
 const b=book('a',[candidate(100,{title:'Fantastic Mr Dog'})]),r=reviewCandidates(b)[0];
 assert.ok(r);assert.match(reviewMismatch(b,r),/Título incompatível/);assert.throws(()=>reviewCoverEdit(b,r,'approve',hasCover));
 const v=book('v',[candidate(100,{title:'Fantastic Mr Fox Volume 2'})]);v.work.volume='1';v.media.coverSearch.key=lookupKey(v);
 const row=reviewCandidates(v)[0];assert.ok(reviewMismatch(v,row));assert.throws(()=>reviewCoverEdit(v,row,'approve',hasCover));
});
test('últimas 19 são ordenadas por data e desfazer tem escopo fixo, preserva demais dados e pesquisa',()=>{
 const rows=Array.from({length:22},(_,i)=>{const b=book('B'+i);const approved=reviewCoverEdit(b,reviewCandidates(b)[0],'approve',hasCover);approved.media.digitalCover.selectedAt=new Date(2026,11,26,16,0,i).toISOString();return approved;});
 const local=book('local');local.media.cleanCoverData=true;local.media.digitalCover=rows[0].media.digitalCover;
 const all=[...rows,local];const recent=recentCoverSelections(all);
 assert.equal(recent.length,19);assert.equal(recent[0].id,'B21');assert.equal(recent.at(-1).id,'B3');
 const picked=recent.slice(0,2),plan=planCoverUndos(all,picked);
 for(const p of picked){
   const old=all.find(b=>b.id===p.id),b=plan.find(b=>b.id===p.id);
   assert.equal(b.media.digitalCover,null);assert.equal(b.workflow.coverApproval,'Pendente');
   assert.deepEqual(b.work,old.work);assert.deepEqual(b.edition,old.edition);assert.deepEqual(b.ownership,old.ownership);
   assert.deepEqual(b.media.coverSearch,old.media.coverSearch);assert.deepEqual(b.media.rejectedCoverUrls,old.media.rejectedCoverUrls);
   assert.equal(b.media.coverUndoHistory[0].url,p.url);assert.equal(b.media.frontPhotoRef,old.media.frontPhotoRef);
 }
 assert.equal(plan[0],all[0]);assert.equal(plan.at(-1),local);assert.equal(recentCoverSelections(all).length,19);
 assert.throws(()=>undoRecentCover({...picked[0].book,media:{...picked[0].book.media,digitalCover:{...picked[0].book.media.digitalCover,selectedAt:'2026-12-28T00:00:00Z'}}},picked[0]));
 assert.throws(()=>planCoverUndos(all,[picked[0],picked[0]]));
});

test('títulos japoneses idênticos não são tratados como divergentes',()=>{const b=book('jp');b.work.title='才能は創造できる';assert.equal(reviewMismatch(b,{...candidate(),title:'才能は創造できる'}),'');assert.ok(reviewMismatch(b,{...candidate(),title:'別の本'}));});

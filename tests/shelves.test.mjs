import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLibraryRoom,planSpineHall,planAuthorGallery,planThematicGallery,packGalleryRows,spineWidth,bookWing,spineQuantity,spineShape,spineTone} from '../shelves.js';

const make=(id,author='Autor',series='Série',volume='1',quantity=1)=>({id,work:{title:'Livro '+id,authors:[author],collection:series,volume},ownership:{quantity},edition:{dimensions:{heightCm:24,thicknessCm:2}}});

test('Salão contínuo: 338 lombadas individuais distribuídas em três estantes',()=>{
  const books=Array.from({length:337},(_,i)=>make('b'+i,'Autor '+Math.floor(i/13),'Série '+Math.floor(i/7),String(i%7+1),i===4?2:1));
  const hall=planSpineHall(buildLibraryRoom(books,books,[],'curated'));
  assert.equal(hall.cabinets.length,3);
  assert.equal(hall.total,338);
  const spines=hall.cabinets.flatMap(c=>c.items);
  assert.equal(spines.length,338);
  assert.equal(new Set(spines.map(x=>x.book.id+':'+x.copy)).size,338);
  assert.ok(hall.cabinets.every(c=>c.books>=92&&c.books<=135));
});
test('Coleções, ordem dos volumes, filtros, lacunas e expansões não confundem exemplares',()=>{
  const books=[make('3','Autora','Série','3'),make('1','Autora','Série','1',2),make('x','Outro autor','Outra','1')];
  const gaps=[{collection:'Série',not_recorded_in_inventory:['2']},{collection:'Novo',scope:'universeExpansion',not_recorded_in_inventory:['1']}];
  const grouped=buildLibraryRoom(books,books,gaps,'curated',true,true);
  const hall=planSpineHall(grouped);
  assert.equal(hall.total,4);
  const items=hall.cabinets.flatMap(c=>c.items);
  assert.deepEqual(items.filter(x=>x.room==='Autora').map(x=>x.volume),[1,1,2,3]);
  assert.equal(items.filter(x=>x.type==='gap').length,1);
  assert.equal(hall.optional.length,1);
  const filtered=planSpineHall(buildLibraryRoom([books[2]],books,gaps,'curated',true,true));
  assert.equal(filtered.total,1);
  assert.equal(filtered.optional.length,0);
  assert.equal(filtered.cabinets.flatMap(c=>c.items).length,1);
});
test('Representação visual não altera dados e usa estimativas estáveis',()=>{
  const book=make('x');
  const original=JSON.stringify(book);
  assert.equal(spineQuantity(book),1);
  assert.equal(spineQuantity({ownership:{quantity:-1}}),1);
  assert.ok(spineShape(book).width>0);
  assert.equal(spineTone('Série'),spineTone('Série'));
  assert.equal(JSON.stringify(book),original);
});


test('Galeria estreita: todo autor permanece numa única estante, mesmo com vários vãos',()=>{
  const books=Array.from({length:338},(_,i)=>make('g'+i,i<75?'Autor Longo':'Autor '+Math.floor((i-75)/8),'Série '+Math.floor(i/7),String(i%7+1),i===4?2:1));
  const gallery=planAuthorGallery(buildLibraryRoom(books,books,[],'curated'));
  assert.equal(gallery.total,339);
  const placed=new Map();
  for(const [i,c] of gallery.cabinets.entries())for(const name of c.authors){
    assert.ok(!placed.has(name));placed.set(name,i);
  }
  assert.equal(gallery.cabinets.flatMap(c=>c.items).length,339);
  assert.ok(gallery.cabinets.every(c=>c.bays.every(b=>b.length<=4&&b.every(r=>r.length<=9))));
  assert.equal(gallery.cabinets.find(c=>c.authors.includes('Autor Longo')).bays.length,3);
});
test('Galeria conserva lacunas e reúne diferenças de pontuação na autoria',()=>{
  const books=[make('1','J. R. R. Tolkien','Coleção','1'),make('2','J.R.R. Tolkien','Coleção','2'),make('3','Outro','Outra','1')];
  const rows=buildLibraryRoom(books,books,[{collection:'Outra',not_recorded_in_inventory:['2']}],'curated',true);
  const gallery=planAuthorGallery(rows);
  const related=gallery.cabinets.flatMap(c=>c.items).filter(x=>x.book?.id==='1'||x.book?.id==='2');
  assert.equal(related[0].room,related[1].room);
  assert.equal(gallery.total,3);
  assert.equal(gallery.cabinets.flatMap(c=>c.items).filter(x=>x.type==='gap').length,1);
});


test('Espessura física prevalece; páginas estimam a largura sem modificar o catálogo',()=>{
  assert.ok(spineWidth({edition:{pages:600}}).px>spineWidth({edition:{pages:100}}).px);
  assert.equal(spineWidth({edition:{pages:600,dimensions:{thicknessCm:2}}}).basis,'Espessura registrada');
  assert.equal(spineWidth({edition:{pages:'352 p.'}}).basis,'Estimativa pelas páginas');
  assert.equal(spineWidth({edition:{pages:''}}).basis,'Espessura ilustrativa provisória');
});
test('Lombadas ocupam fileiras conforme espessura sem ultrapassar a largura',()=>{
  const items=Array.from({length:45},(_,i)=>({type:'book',room:i<20?'Autor A':'Autor B',book:{edition:{pages:100+i*15}}}));
  const rows=packGalleryRows(items);
  assert.equal(rows.flat().length,45);
  assert.ok(rows.slice(0,-1).every(row=>row.reduce((n,x,i)=>n+x.displayWidth+(i?(row[i-1].room===x.room?1:3):0),0)>=290));
  assert.ok(rows.every(row=>row.reduce((n,x,i)=>n+x.displayWidth+(i?(row[i-1].room===x.room?1:3):0),0)<=300.001));
  assert.ok(new Set(rows.map(row=>row.length)).size>1);
});
test('Alas temáticas separam universos e mantêm autores completos',()=>{
  const books=[make('t','J. R. R. Tolkien','O Senhor dos Anéis','1',2),make('r','Rick Riordan','Percy Jackson','1'),make('m','CLAMP','Sakura Card Captors','1'),make('a','Agatha Christie','Hercule Poirot','1'),make('h','Outro autor','História medieval','1'),make('u','Autoria desconhecida','',null)];
  books[0].work.group='Literatura';
  const gallery=planThematicGallery(buildLibraryRoom(books,books,[],'curated'));
  assert.equal(gallery.total,7);
  assert.equal(bookWing(books[0]),'fantasy');
  assert.deepEqual(gallery.wings.map(x=>x.id),['fantasy','manga','mystery','history','other']);
  const placed=new Set();
  for(const c of gallery.cabinets)for(const name of c.authors){assert.ok(!placed.has(name));placed.add(name);}
  assert.equal(gallery.cabinets.flatMap(c=>c.bays.flat(2)).filter(x=>x.type==='book').length,7);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLibraryRoom,planSpineHall,spineQuantity,spineShape,spineTone} from '../shelves.js';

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

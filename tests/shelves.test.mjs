import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLibraryRoom,planSpineHall,planAuthorGallery,planThematicGallery,planUniverseGallery,galleryUniverse,packGalleryRows,spineWidth,bookWing,galleryCabinetIdentity,galleryCabinetTitle,galleryRowLabel,galleryShortCollection,galleryCollection,indexGalleryRepeats,spineQuantity,spineShape,spineTone} from '../shelves.js';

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


test('Nome da estante deriva de uma coleção real, e não de numeração genérica',()=>{
  const b=make('1','J. K. Rowling','Harry Potter','6',2);b.work.title='Harry Potter e o Enigma do Príncipe';
  const gallery=planThematicGallery(buildLibraryRoom([b],[b],[],'curated'));
  const c=gallery.cabinets[0],identity=galleryCabinetIdentity(c,'Fantasia');
  assert.equal(identity.name,'Harry Potter');
  assert.deepEqual(identity.collections,['Harry Potter']);
  assert.equal(galleryCollection(c.items[0]),'Harry Potter');
});
test('Repetidos incluem fichas diferentes e quantidade por ficha, sem fundir volumes distintos',()=>{
  const hp1=make('a','J. K. Rowling','Harry Potter','6',1);hp1.work.title='Harry Potter e o Enigma do Príncipe';
  const hp2=make('b','J.K. Rowling','','6',1);hp2.work.title='O Enigma do Principe';
  const hp3=make('c','J. K. Rowling','Harry Potter','7',1);hp3.work.title='Harry Potter e as Relíquias da Morte';
  const other=make('d','Outro Autor','Outra','2',2);other.work.title='Outra obra';
  const v1=make('v1','Autor','Revista','1');v1.work.title='Revista';
  const v2=make('v2','Autor','Revista','2');v2.work.title='Revista';
  const books=[hp1,hp2,hp3,other,v1,v2],before=JSON.stringify(books);
  const index=indexGalleryRepeats(books);
  assert.equal(index.groups.length,2);
  assert.equal(index.byId.get('a').total,2);
  assert.equal(index.byId.get('b').offset,1);
  assert.equal(index.byId.get('d').total,2);
  assert.equal(index.byId.has('v1'),false);
  assert.equal(index.byId.has('v2'),false);
  assert.equal(index.byId.has('c'),false);
  assert.equal(JSON.stringify(books),before);
});


test('Mangás de séries diferentes do mesmo autor não são repetidos por número',()=>{
  const manga=(id,series,title,vol,qty=1)=>({id,work:{title,authors:['CLAMP'],collection:series,volume:String(vol)},ownership:{quantity:qty}});
  const a=manga('s','Sakura Card Captors','Sakura Card Captors — Vol. 1',1);
  const b=manga('t','Tsubasa','Tsubasa — Vol. 1',1);
  const c=manga('x','xxxHOLiC','xxxHOLiC — Vol. 1',1);
  const d=manga('a','Sakura Card Captors','Volume 7',7);
  const e=manga('b','xxxHOLiC','Volume 7',7);
  const f=manga('f','Tsubasa','Tsubasa — Vol. 1',1);
  assert.equal(indexGalleryRepeats([a,b,c,d,e]).groups.length,0);
  const repeated=indexGalleryRepeats([a,b,c,d,e,f]);
  assert.equal(repeated.groups.length,1);
  assert.deepEqual(repeated.groups[0].ids,['f','t']);
  assert.equal(repeated.byId.has('s'),false);
});
test('Um subtítulo igual em duas coleções explícitas não funde séries',()=>{
  const a=make('a','CLAMP','Sakura','1');a.work.title='Sakura — O início';
  const b=make('b','CLAMP','Tsubasa','1');b.work.title='Tsubasa — O início';
  assert.equal(indexGalleryRepeats([a,b]).groups.length,0);
});


test('Opção B resume o pedimento pelo universo e as prateleiras por autor e coleção',()=>{
  const r=make('r','Rick Riordan','Percy Jackson e os Olimpianos','1',4);
  const k=make('k','Rick Riordan','As Crônicas dos Kane','1',3);
  const t=make('t','J. R. R. Tolkien','O Senhor dos Anéis','2',3);
  const books=[r,k,t],gallery=planThematicGallery(buildLibraryRoom(books,books,[],'curated'));
  const cabinet=gallery.cabinets[0];
  assert.equal(galleryCabinetTitle(cabinet,'Fantasia e universos'),'Mitologias & Terra-média');
  const plaque=galleryRowLabel([{room:'Rick Riordan',collection:r.work.collection,book:r,type:'book'},{room:'Rick Riordan',collection:k.work.collection,book:k,type:'book'}]);
  assert.equal(plaque.label,'Riordan · Percy Jackson / Kane');
  assert.ok(plaque.full.includes('As Crônicas dos Kane'));
  assert.equal(galleryShortCollection('Neon Genesis Evangelion (mangá)'),'Evangelion');
});
test('Placas de fileiras mistas são curtas sem perder a descrição completa',()=>{
  const entries=Array.from({length:8},(_,i)=>({type:'book',room:'Autor sobrenome '+i,collection:'Uma coleção muito comprida '+i,book:{}}));
  const plaque=galleryRowLabel(entries);
  assert.ok(plaque.label.length<=52);
  assert.ok(plaque.full.includes('Uma coleção muito comprida 7'));
  assert.ok(plaque.label.includes('+'));
  assert.equal(galleryRowLabel([]).label,'');
});


test('Universo explicitamente compartilhado mantém complementos de outro autor na mesma estante',()=>{
  const core=Array.from({length:40},(_,i)=>{const b=make('w'+i,'Autora','Harry Potter',String(i+1));b.work.universe='Mundo Bruxo';b.work.title='Harry Potter '+i;return b;});
  const extra=make('extra','Ilustrador','',null);extra.work.title='Harry Potter — Um Livro Pop-up';extra.work.universe='Mundo Bruxo';extra.work.collectionRole='Livro complementar';
  const other=make('other','Ilustrador','Outra série','1');other.work.universe='Um universo distinto';
  const books=[...core,extra,other],hall=planUniverseGallery(buildLibraryRoom(books,books,[],'curated'));
  const wizard=hall.cabinets.find(c=>c.universes.includes('Mundo Bruxo'));
  assert.ok(core.every(b=>wizard.items.some(x=>x.book?.id===b.id)));
  assert.ok(wizard.items.some(x=>x.book?.id==='extra'));
  assert.equal(wizard.items.filter(x=>x.book?.work?.universe==='Mundo Bruxo').at(-1).book.id,'extra');
  assert.ok(!wizard.items.some(x=>x.book?.id==='other'));
  assert.equal(hall.total,42);
});
test('O romance e guia ilustrado são obras distintas mas partilham o universo reconhecido',()=>{
  const novel=make('novel','J. R. R. Tolkien','',null);novel.work.title='O Hobbit';
  const guide=make('guide','Ilustradora','',null);guide.work.title='O Hobbit — Guia Ilustrado';guide.work.collectionRole='Livro complementar';
  assert.equal(galleryUniverse(novel),galleryUniverse(guide));
  const hall=planUniverseGallery(buildLibraryRoom([novel,guide],[novel,guide],[],'curated'));
  assert.equal(hall.total,2);assert.equal(hall.cabinets.length,1);
  assert.deepEqual(hall.cabinets[0].items.map(x=>x.book.id),['novel','guide']);
});

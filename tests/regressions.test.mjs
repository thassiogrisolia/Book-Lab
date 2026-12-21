import test from 'node:test';
import assert from 'node:assert/strict';
import { BookStore, normalizeBook, getConfirmedCover } from '../data.js';
import { parseOriginalHTML, reviewReasons, conflictKey, unresolvedConflicts } from '../app.js';
import { packCatalog, unpackCatalog } from '../cloud.js';

const fixture = () => ({
  id: 'synthetic-001',
  work: { title: 'Exemplar sintético', authors: ['Autor de teste'] },
  ownership: { local: 'EX', inventoryStatus: 'Localização física pendente', duplicateGroup: 'A / B', duplicateStatus: 'Revisar' },
  media: { coverStatus: 'Candidata a conferir', coverData: 'data:image/avif;base64,AAAA', cleanCoverData:true },
  workflow: { approval: 'Pendente', researchStatus: 'Pesquisa complementar pendente', coverApproval: 'Pendente' },
  provenance: { conflicts: [{field:'edition.pages',options:[{value:100}]}] },
});
test('Exclusão recuperável, backup e importação sem ressurreição indevida', async () => {
  const store = new BookStore({persistence:false});
  await store.import({books:[fixture()],meta:{localSync:{revision:1,dirty:false}}});
  assert.equal(await store.setTrashed('synthetic-001',true),true);
  assert.equal(store.activeBooks.length,0);
  assert.equal(store.trashedBooks.length,1);
  assert.equal(store.books.length,1);
  assert.equal(store.meta.localSync.revision,1);
  assert.equal(store.meta.localSync.dirty,true);
  const restored = new BookStore({persistence:false});
  await restored.import(store.exportJSON());
  assert.equal(restored.trashedBooks.length,1);
  await restored.import({books:[fixture()]},{merge:true});
  assert.equal(restored.trashedBooks.length,1);
  await restored.setTrashed('synthetic-001',false);
  assert.equal(restored.activeBooks.length,1);
  assert.equal(restored.trashedBooks.length,0);
  await restored.import(store.exportJSON(),{merge:true});
  assert.equal(restored.activeBooks.length,1);
});
test('Curadoria separada de edição e divergência revisável', () => {
  const book=normalizeBook(fixture());
  assert.equal(getConfirmedCover(book),'');
  for(const reason of ['Curadoria de capa','Divergências','Localização','Possíveis duplicidades','Pesquisa bibliográfica']) assert.ok(reviewReasons(book).includes(reason));
  book.workflow.resolvedConflictKeys=[conflictKey(book.provenance.conflicts[0])];
  assert.equal(unresolvedConflicts(book).length,0);
  assert.equal(book.provenance.conflicts.length,1);
  book.provenance.conflicts[0].options.push({value:101});
  assert.equal(unresolvedConflicts(book).length,1);
  book.media.coverStatus='Edição exata confirmada';
  assert.ok(getConfirmedCover(book).startsWith('data:image/avif'));
  assert.ok(reviewReasons(book).includes('Curadoria de capa'));
  book.workflow.coverApproval='Aprovado';
  assert.ok(!reviewReasons(book).includes('Curadoria de capa'));
  book.ownership.local='P01';
  book.ownership.inventoryStatus='Conferido fisicamente';
  book.ownership.duplicateStatus='Exemplares distintos confirmados';
  book.workflow.researchStatus='Pesquisa complementar registrada';
  for(const reason of ['Localização','Conferência física','Possíveis duplicidades','Pesquisa bibliográfica']) assert.ok(!reviewReasons(book).includes(reason));
});
test('Importação de HTML original lê dados e imagens sem executar scripts', () => {
  const source='<!DOCTYPE html><script>const data = [{"id":"A","t":"Teste","k":"P01","photo":1}], photos = {"1":"data:image/png;base64,AAAA"};</script>';
  const result=parseOriginalHTML(source);
  assert.equal(result.acervo.length,1);
  assert.equal(result.meta.photos['1'],'data:image/png;base64,AAAA');
});
test('Codec privado preserva a lixeira, fotos e contagem interna', async () => {
  const store=new BookStore({persistence:false});
  await store.import({books:[fixture()],meta:{photos:{1:'data:image/png;base64,AAAA'}}});
  await store.setTrashed('synthetic-001',true);
  const packed=await packCatalog(store.exportJSON(),{compress:false});
  assert.equal(packed.metadata.bookCount,1);
  const snapshot=await unpackCatalog(packed.chunks,packed.metadata);
  const restored=new BookStore({persistence:false});
  await restored.import(snapshot);
  assert.equal(restored.activeBooks.length,0);
  assert.equal(restored.trashedBooks.length,1);
  assert.equal(restored.meta.photos['1'],'data:image/png;base64,AAAA');
});

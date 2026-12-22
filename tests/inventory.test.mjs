import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,normalizeISBN,filterBooks} from '../data.js';
import {historicalRows,reconcilePlan,applyHistorical,proposedFields} from '../historical.js';
import {ocrCandidates,scanPending} from '../inventory.js';
const header=['#','Autor / Autora','Ano','Editora','Cidade','Status','# Pág','Nome do Livro','Nome Original','Tradução','Edição','ISBN','Temas Abordados'];
const input=[1,'Silva, Ana','1990','Editora Alfa','São Paulo','Pessoa histórica',200,'Livro Exemplo','Original','Tradutora','2001','978-0-306-40615-7','1. Tema A 2. Tema B'];
const [row]=historicalRows([[],header,input,[2]]);
const b=normalizeBook({id:'B1',work:{title:'Livro Exemplo',authors:['Ana Silva']},edition:{isbnReference:'978-0-306-40615-7',publisher:'Outra editora'},ownership:{quantity:2,status:'No acervo'},media:{digitalCover:{url:'https://example.org/image.jpg'},inventoryPhotos:[{id:'p',type:'dedication',data:'data:image/jpeg;base64,AAAA'}]},workflow:{approval:'Aprovado'},raw:{}});
test('read original headers and preserve bibliographic semantics, not borrowers',()=>{
  assert.equal(row.title,'Livro Exemplo');assert.equal('status' in row,false);
  assert.deepEqual(proposedFields(row)['work.subjects'],['Tema A','Tema B']);
  assert.equal(proposedFields(row)['edition.year'],'2001');
  assert.equal(proposedFields(row)['work.originalYear'],'1990');
});
test('only an unambiguous ISBN and identity is preselected; copies are never collapsed',()=>{
  assert.equal(reconcilePlan([row],[b])[0].selected,'B1');
  assert.deepEqual(reconcilePlan([row,{...row,id:'2'}],[b]).map(x=>x.selected),['','']);
  assert.equal(reconcilePlan([row],[b,{...b,id:'B2'}])[0].selected,'');
});
test('fill empty fields, retain differences, covers, count and approval',()=>{
  const result=applyHistorical(row,b);
  assert.equal(result.book.edition.pages,'200');assert.equal(result.book.edition.publisher,'Outra editora');
  assert.equal(result.book.ownership.quantity,2);assert.deepEqual(result.book.media,b.media);
  assert.equal(result.book.workflow.approval,'Aprovado');assert.ok(result.book.workflow.userEdits.includes('edition.pages'));
  assert.equal(reconcilePlan([row],[result.book,{...b,id:'B2'}])[0].selected,'B1');
  assert.ok(result.conflicts.some(x=>x.field==='edition.publisher'));
  assert.equal(applyHistorical(row,result.book).book.provenance.conflicts.length,result.book.provenance.conflicts.length);
});
test('different valid ISBN blocks reconciliation; printed letter I is not silently corrected',()=>{
  const wrong=normalizeBook({id:'W',work:{title:'Livro Exemplo',authors:['Ana Silva']},edition:{isbnReference:'978-0-14-032872-1'}});
  assert.equal(reconcilePlan([row],[wrong])[0].candidates[0].blocked,true);
  assert.throws(()=>applyHistorical(row,wrong));
  assert.equal(normalizeISBN('978-85-98078-44-I').valid,false);
  assert.equal(normalizeISBN('978-0-306-40615-7X').valid,false);
});
test('OCR only suggests explicit fields and retains invalid printed identifier',()=>{
  const ocr=ocrCandidates('ISBN: 978-0-306-40615-7\nCDD: 823.912\nCDU: 821.111-31\nTradução: Ana\nPáginas: 120');
  assert.equal(ocr['edition.cdd'],'823.912');assert.equal(ocr['edition.cdu'],'821.111-31');
  assert.deepEqual(ocr['work.translator'],['Ana']);assert.equal(ocr['edition.isbn13'],'9780306406157');
  assert.equal(ocrCandidates('ISBN 978-85-98078-44-I')['edition.isbnReference'],'978-85-98078-44-I');
});
test('bibliographic scan state and search classification',()=>{
  assert.equal(scanPending({workflow:{catalogScanStatus:'Sem ficha catalográfica'}}),false);
  assert.equal(scanPending({}),true);
  assert.equal(filterBooks([normalizeBook({id:'x',edition:{cdd:'823.912'}})],{query:'823.912'}).length,1);
});

test('historical: spelling variation with confirmed ISBN',()=>{
  const record={...row,title:'Roverandon',author:'Tolkien, J. R. R.'};
  const book=normalizeBook({
    id:'R1',
    work:{title:'Roverandom',authors:['J. R. R. Tolkien']},
    edition:{isbnReference:row.isbn}
  });
  assert.equal(reconcilePlan([record],[book])[0].selected,'R1');
});

test('historical: different volume numbers without ISBN',()=>{
  const record={...row,title:'Livro Exemplo 1',isbn:''};
  const book=normalizeBook({
    id:'V2',
    work:{title:'Livro Exemplo 2',authors:['Ana Silva']}
  });
  assert.equal(reconcilePlan([record],[book])[0].candidates.length,0);
});

test('historical: similar title without confirmed ISBN requires review',()=>{
  const record={...row,title:'Livro ExempIo',isbn:''};
  const book=normalizeBook({
    id:'S1',
    work:{title:'Livro Exemplo',authors:['Ana Silva']}
  });
  const plan=reconcilePlan([record],[book])[0];
  assert.equal(plan.candidates.length,1);
  assert.equal(plan.selected,'');
});

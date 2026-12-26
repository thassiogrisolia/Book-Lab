import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,planConfirmedCorrections,filterBooks} from '../data.js';

const make=(id,title,author='Autor')=>normalizeBook({id,work:{title,authors:[author]},ownership:{status:'Emprestado',loan:{notes:'Histórico preservado'}},media:{coverData:'data:image/png;base64,AAAA'}});
test('Correções privadas são verificadas, idempotentes e preservam dados existentes',()=>{
  const original=[make('r1','Romance'),make('r2','本'),make('guide','Fantasia — Guia Ilustrado','Autor')];
  const patch={format:'book-lab-corrections-v1',operations:[
    {op:'set',id:'r1',expectTitle:'Romance',changes:{'ownership.status':'No acervo','ownership.loan.status':'No acervo'}},
    {op:'ensure',title:'Fantasia',author:'Autor',matchPrefix:true,excludeTitleIncludes:['Guia Ilustrado'],createId:'BL-test-minimum',changes:{'ownership.status':'Emprestado','work.universe':'Universo fictício'}},
    {op:'set',id:'r2',expectTitle:'本',changes:{'work.titleTranslation':'Livro','work.titleTranslationNote':'Tradução literal'}}
  ]};
  const plan=planConfirmedCorrections(original,patch);
  assert.equal(plan.changed,3);assert.equal(plan.books.length,4);
  assert.equal(original[0].ownership.status,'Emprestado');
  assert.equal(plan.books[0].ownership.status,'No acervo');
  assert.equal(plan.books[0].ownership.loan.notes,'Histórico preservado');
  assert.equal(plan.books[0].media.coverData,original[0].media.coverData);
  assert.ok(plan.books[0].workflow.userEdits.includes('ownership.status'));
  assert.equal(plan.books[1].work.title,'本');
  assert.equal(plan.books[1].work.titleTranslation,'Livro');
  assert.equal(filterBooks(plan.books,{query:'Livro'})[0].id,'r2');
  assert.equal(plan.books.find(b=>b.id==='BL-test-minimum').edition.isbn13,'');
  assert.equal(planConfirmedCorrections(plan.books,patch).changed,0);
});
test('Correção não cria livro duplicado e recusa título incompatível, campo não permitido ou lixeira',()=>{
  const b=make('r1','Romance','Autor');
  const ensure={format:'book-lab-corrections-v1',operations:[{op:'ensure',title:'Romance',author:'Autor',createId:'BL-test-minimum',changes:{'ownership.status':'Emprestado'}}]};
  assert.equal(planConfirmedCorrections([b],ensure).books.length,1);
  const set={format:'book-lab-corrections-v1',operations:[{op:'set',id:'r1',expectTitle:'Outro',changes:{'ownership.status':'No acervo'}}]};
  assert.throws(()=>planConfirmedCorrections([b],set));
  set.operations[0].expectTitle='Romance';set.operations[0].changes={'media.coverData':'nova'};
  assert.throws(()=>planConfirmedCorrections([b],set));
  b.workflow.trashedAt='2026-01-01';assert.throws(()=>planConfirmedCorrections([b],ensure));
});

test('Uma correção já correta também é registrada como confirmação explícita',()=>{
  const b=make('r1','Romance');
  const patch={format:'book-lab-corrections-v1',operations:[{op:'set',id:'r1',expectTitle:'Romance',changes:{'ownership.status':'Emprestado'}}]};
  const plan=planConfirmedCorrections([b],patch);
  assert.equal(plan.changed,1);
  assert.ok(plan.books[0].workflow.userEdits.includes('ownership.status'));
  assert.equal(planConfirmedCorrections(plan.books,patch).changed,0);
});

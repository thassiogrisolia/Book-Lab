import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isbnSuggestions,
  assessBibliography,
  googleBibliography,
  brazilBibliography
} from '../bibliography.js';

const record={
  title:'Livro Exemplo',
  author:'Ana Silva',
  isbn:'9780306406157'
};

const candidate={
  title:'Livro Exemplo',
  authors:['Silva, Ana'],
  isbns:['9780306406157'],
  editionSpecific:true
};

test('bibliography: invalid ISBN remains unconfirmed',()=>{
  const result=isbnSuggestions('978-85-98078-44-I');
  assert.equal(result[0].candidate,'9788598078441');
  assert.equal(result[0].confirmed,false);
  assert.equal(result[0].original,'978-85-98078-44-I');
});

test('bibliography: compatible edition is not auto approved',()=>{
  const r=assessBibliography(record,{rows:[candidate]});
  assert.equal(r.candidates[0].state,'edition-candidate');
  assert.equal(r.candidates[0].automaticApproval,false);
});

test('bibliography: different edition is blocked',()=>{
  const r=assessBibliography(record,{
    rows:[{...candidate,isbns:['9788598078441']}]
  });
  assert.equal(r.candidates[0].state,'different-edition');
});

test('bibliography: work ISBN does not confirm edition',()=>{
  const r=assessBibliography(record,{
    rows:[{...candidate,editionSpecific:false}]
  });
  assert.equal(r.candidates[0].state,'work-candidate');
});

test('bibliography: conflicting title requires review',()=>{
  const r=assessBibliography(record,{
    rows:[{...candidate,title:'Outro Livro'}]
  });
  assert.equal(r.candidates[0].state,'review');
});

test('bibliography: metadata does not require cover',()=>{
  const g=googleBibliography({
    items:[{id:'test',volumeInfo:{
      title:'Livro Exemplo',authors:['Ana Silva']
    }}]
  });

  const b=brazilBibliography({
    title:'Livro Exemplo',isbn:'9780306406157'
  });

  assert.equal(g.length,1);
  assert.equal(b.length,1);
});

test('bibliography: conflicting sources with same ISBN',async()=>{
  const {crossValidateBibliography}=await import('../bibliography.js');

  const result=crossValidateBibliography(record,{
    rows:[
      {...candidate,source:'Open Library',publisher:'Editora A'},
      {...candidate,source:'BrasilAPI',publisher:'Editora B'}
    ]
  });

  assert.equal(result.conflicts.length,1);
  assert.equal(result.conflicts[0].field,'publisher');
  assert.equal(result.automaticApproval,false);
});

test('bibliography: repeated source is not corroboration',async()=>{
  const {crossValidateBibliography}=await import('../bibliography.js');

  const result=crossValidateBibliography(record,{
    rows:[
      {...candidate,source:'Open Library'},
      {...candidate,source:'Open Library'}
    ]
  });

  assert.equal(result.agreements.length,0);
});

test('bibliography: work metadata cannot confirm edition',async()=>{
  const {crossValidateBibliography}=await import('../bibliography.js');

  const result=crossValidateBibliography(record,{
    rows:[
      {...candidate,source:'Open Library',pages:300},
      {...candidate,source:'Other',pages:500,editionSpecific:false}
    ]
  });

  assert.equal(result.conflicts.length,0);
  assert.equal(result.agreements.length,0);
});


test('bibliography: approved catalog reference',async()=>{
  const {findCatalogReference}=await import('../bibliography.js');

  const book={
    id:'B1',
    work:{title:'Livro Exemplo',authors:['Ana Silva']},
    edition:{isbn13:'9780306406157'},
    workflow:{approval:'Aprovado'}
  };

  assert.equal(findCatalogReference(record,[book]).id,'B1');

  assert.equal(findCatalogReference(record,[
    {...book,workflow:{approval:'Pendente'}}
  ]),null);

  assert.equal(findCatalogReference(record,[
    {...book,workflow:{approval:'Aprovado',trashedAt:'2026-12-21'}}
  ]),null);

  assert.equal(findCatalogReference(record,[
    book,{...book,id:'B2'}
  ]),null);

  assert.equal(findCatalogReference(record,[
    {...book,edition:{isbn13:'9788598078441'}}
  ]),null);
});


test('title-only homonyms remain separate candidates',async()=>{
 const {crossValidateBibliography}=await import('../bibliography.js');
 const r=crossValidateBibliography({title:'Livro Exemplo'},{rows:[
 {...candidate,source:'Open Library'},
 {...candidate,authors:['Outra Pessoa'],source:'Google Books'}
 ]});
 assert.equal(r.titleIdentityCandidates.length,2);
 assert.equal(r.agreements.length,0);
});
test('ISBN-only corroboration does not require input author or title',async()=>{
 const {crossValidateBibliography}=await import('../bibliography.js');
 const r=crossValidateBibliography({isbn:record.isbn},{rows:[
 {...candidate,source:'Open Library'},
 {...candidate,source:'Google Books'}
 ]});
 assert.ok(r.agreements.some(a=>a.field==='title'));
});
test('ISBN-only conflicting identities remain unresolved',async()=>{
 const {crossValidateBibliography}=await import('../bibliography.js');
 const r=crossValidateBibliography({isbn:record.isbn},{rows:[
 {...candidate,source:'Open Library'},
 {...candidate,title:'Outro Livro',source:'Google Books'}
 ]});
 assert.equal(r.agreements.length,0);
 assert.equal(r.identityConflicts.length,2);
});

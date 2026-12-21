import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,BookStore} from '../data.js';
import {knownISBN,coverURL,chooseAutomatic,openLibraryRows,batchURL,visualSimilarity,lookupKey,selectedCover} from '../covers.js';
const book=()=>normalizeBook({id:'synthetic',work:{title:'Fantastic Mr Fox',authors:['Roald Dahl'],language:'Inglês'},edition:{isbn13:'9780140328721',publisher:'Puffin',year:'1988'},media:{frontPhotoRef:1,coverStatus:'Foto frontal original'}});
const cover={url:'https://covers.openlibrary.org/b/id/100-M.jpg?default=false',source:'Open Library',title:'Fantastic Mr Fox',authors:['Roald Dahl'],isbns:['0140328726'],publishers:['Puffin'],years:['1988'],languages:['eng'],editionSpecific:true};
test('ISBN exato e dados compatíveis; divergências e ambiguidades bloqueiam adoção automática',()=>{
 const b=book();assert.equal(knownISBN(b),'9780140328721');assert.equal(chooseAutomatic(b,[cover]).url,cover.url);
 for(const [k,v]of [['isbns',['9780385533225']],['publishers',['Outra editora']],['years',['2005']],['languages',['por']],['editionSpecific',false]])assert.equal(chooseAutomatic(b,[{...cover,[k]:v}]),null);
 assert.equal(chooseAutomatic(b,[cover,{...cover,url:'https://covers.openlibrary.org/b/id/200-M.jpg'}]),null);
 b.provenance.conflicts=[{field:'edition.isbn13',options:[{value:'9780385533225'}]}];assert.equal(chooseAutomatic(b,[cover]),null);
});
test('ISBN candidato não homologa; similaridade visual exige metadados coerentes',()=>{
 const b=normalizeBook({id:'x',work:book().work,edition:{publisher:'Puffin',year:'1988'},candidate:{isbn:'9780140328721'}});
 assert.equal(knownISBN(b),'');assert.equal(chooseAutomatic(b,[cover]),null);
 assert.equal(chooseAutomatic(b,[{...cover,visualSimilarity:.98}]).url,cover.url);
});
test('API distingue obra e edição, e lote contém somente referência bibliográfica',()=>{
 const rows=openLibraryRows({docs:[{key:'/works/OL1W',title:cover.title,author_name:cover.authors,cover_i:55,editions:{docs:[{key:'/books/OL2M',title:cover.title,isbn:cover.isbns,publisher:cover.publishers,publish_date:cover.years,language:cover.languages,cover_i:100}]}}]});
 assert.equal(rows.length,2);assert.ok(rows[0].editionSpecific);assert.ok(!rows[1].editionSpecific);assert.equal(chooseAutomatic(book(),rows).url,cover.url);
 const url=new URL(batchURL([book()]));assert.equal(url.hostname,'openlibrary.org');assert.ok(url.searchParams.get('q').includes('9780140328721'));assert.ok(!url.href.includes('data%3Aimage'));
 for(const bad of ['http://example.com/a','https://127.0.0.1/a','javascript:alert(1)','https://user:secret@example.com/img'])assert.equal(coverURL(bad),'');
});
test('Similaridade visual não aceita regiões sem textura; backup inclui referência digital e foto separada',async()=>{
 const fp={bits:[1,0,1],colors:[[10,20,30],[100,100,200]],variance:40};
 assert.equal(visualSimilarity(fp,fp),1);assert.equal(visualSimilarity(fp,{...fp,variance:1}),0);
 const b=book();b.media.digitalCover={...selectedCover(chooseAutomatic(b,[cover])),lookupKey:lookupKey(b)};
 const store=new BookStore({persistence:false});await store.import({books:[b],meta:{photos:{1:'data:image/png;base64,AAAA'}}});
 const saved=JSON.parse(store.exportJSON());assert.equal(saved.books[0].media.digitalCover.url,cover.url);assert.equal(saved.meta.photos['1'],'data:image/png;base64,AAAA');
});

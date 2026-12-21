import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBook,BookStore} from '../data.js';
import {knownISBN,coverURL,chooseAutomatic,openLibraryRows,batchURL,visualSimilarity,lookupKey,selectedCover,rankCovers,openBooksRows,googleRows,googleIsbnRows,isbnFromOCR,titleFromOCR,googleQuery,singleLookup,brazilLookup,exactBatchLookup,resolveAutomatic,recognizeCover} from '../covers.js';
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

test('v0.6: consulta direta e validação ISBN em mais de uma fonte',()=>{
 const b=book(),url=cover.url;
 const rows=openBooksRows({'ISBN:9780140328721':{title:cover.title,authors:[{name:'Roald Dahl'}],publishers:[{name:'Puffin'}],publish_date:'1988',identifiers:{isbn_10:['0140328726']},cover:{medium:url}}});
 assert.equal(chooseAutomatic(b,rows).url,url);
 assert.equal(chooseAutomatic(b,openBooksRows({'ISBN:9780140328721':{title:cover.title,identifiers:{isbn_13:['9780385533225']},cover:{medium:url}}})),null);
 const google=googleRows({items:[{volumeInfo:{title:cover.title,authors:cover.authors,publisher:'Puffin',publishedDate:'1988',language:'en',industryIdentifiers:[{identifier:'9780140328721'}],imageLinks:{thumbnail:'http://books.google.com/books/content?id=synthetic'}}}]});
 assert.equal(chooseAutomatic(b,google).url,'https://books.google.com/books/content?id=synthetic');
 assert.equal(googleIsbnRows({'ISBN:9780140328721':{bib_key:'ISBN:9780140328721',thumbnail_url:'https://fake-google.example/img'}}).length,0);
 assert.equal(chooseAutomatic(b,googleIsbnRows({'ISBN:9780140328721':{bib_key:'ISBN:9780140328721',thumbnail_url:'https://books.google.com/books/content?id=synthetic'}})).exactISBN,true);
});
test('v0.6: ISBN de pesquisa e título não aprovam outra edição',()=>{
 const b=normalizeBook({id:'candidate',work:book().work,candidate:{isbn:'9780140328721'}});
 assert.equal(rankCovers(b,[cover])[0].researchISBN,true);
 assert.equal(chooseAutomatic(b,[cover]),null);
 assert.equal(chooseAutomatic(book(),[{...cover,title:'Fantastic Mr Fox: An illustrated classic'}]).url,cover.url);
 const volume=normalizeBook({id:'volume',work:{title:'Serie volume 2',volume:'2'},edition:{isbn13:'9780140328721'}});
 assert.equal(chooseAutomatic(volume,[{...cover,title:'Serie volume 3'}]),null);
});
test('v0.6: OCR não transforma ISBN-13 inválido em ISBN-10',()=>{
 assert.equal(isbnFromOCR('ISBN 978-0-140-32872-1'),'9780140328721');
 assert.equal(isbnFromOCR('ISBN 9780140328720'),'');
 assert.equal(isbnFromOCR('ISBN-10: 0-140-32872-6'),'9780140328721');
 assert.equal(titleFromOCR('Fantastic Mr Fox\nRoald Dahl\nISBN 9780140328721'),'Fantastic Mr Fox');
 assert.equal(googleQuery(book(),true),'isbn:9780140328721');assert.ok(googleQuery(book()).includes('intitle:'));
});
test('v0.6: imagem inválida/placeholder não é salva',async()=>{
 const previous=globalThis.Image;
 globalThis.Image=class {set src(url){this.naturalWidth=url.includes('broken')?1:220;this.naturalHeight=url.includes('broken')?1:340;Promise.resolve().then(()=>this.onload?.());}};
 try{assert.equal((await resolveAutomatic(book(),[cover])).selected.url,cover.url);assert.equal((await resolveAutomatic(book(),[{...cover,url:'https://example.com/broken.jpg'}])).selected,null);}
 finally{globalThis.Image=previous;}
});
test('v0.6: fontes independentes prosseguem após 429; BrasilAPI tenta outro fornecedor',async()=>{
 const calls=[];
 const fetcher=async url=>{calls.push(url);if(url.includes('openlibrary.org'))return {ok:false,status:429};if(url.includes('googleapis.com'))return {ok:true,status:200,json:async()=>({items:[{volumeInfo:{title:cover.title,authors:cover.authors,industryIdentifiers:[{identifier:'9780140328721'}],imageLinks:{thumbnail:'https://books.google.com/books/content?id=synthetic'}}}]})};return {ok:false,status:404};};
 const result=await singleLookup(book(),{fetcher});
 assert.ok(result.errors.length);assert.ok(result.rows.some(x=>x.source==='Google Books'));assert.ok(calls.some(x=>x.includes('googleapis.com')));
 const br=normalizeBook({id:'br',work:{title:'Livro'},edition:{isbn13:'9788580446678'}});
 const national=[];const row=await brazilLookup(br,{fetcher:async url=>{national.push(url);return {ok:true,status:200,json:async()=>({isbn:'9788580446678',title:'Livro',provider:'google-books',cover_url:url.includes('mercado-editorial')?null:'https://example.com/capa.jpg'})}}});
 assert.equal(national.length,2);assert.equal(row.url,'https://example.com/capa.jpg');
});
test('v0.6: código de barras válido é reconhecido localmente sem OCR remoto',async()=>{
 const oldDetector=globalThis.BarcodeDetector,oldBitmap=globalThis.createImageBitmap;
 globalThis.BarcodeDetector=class{static async getSupportedFormats(){return ['ean_13'];}async detect(){return [{rawValue:'9780140328721'}];}};
 globalThis.createImageBitmap=async()=>({close(){}});
 try{const result=await recognizeCover({type:'image/jpeg',size:1024});assert.equal(result.isbn,'9780140328721');assert.equal(result.method,'Código de barras');}
 finally{globalThis.BarcodeDetector=oldDetector;globalThis.createImageBitmap=oldBitmap;}
});

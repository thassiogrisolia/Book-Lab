import {normalizeISBN} from './data.js?v=0.7.0';
import {jsonLookup,bibliographicText} from './covers.js';

const text=v=>bibliographicText(v);
const arr=v=>Array.isArray(v)?v:v?[v]:[];
const isbn=v=>{
  const s=text(v);
  if(!/^[0-9Xx\s.-]+$/.test(s))return '';
  const n=normalizeISBN(s);
  return n.valid?n.isbn13:'';
};
const ids=v=>[...new Set(arr(v).map(isbn).filter(Boolean))];
const names=v=>arr(v).map(x=>text(x?.name||x)).filter(Boolean);
const pages=v=>Number.isInteger(Number(v))&&Number(v)>0?Number(v):null;

export function googleBibliography(data){
  return arr(data?.items).map(item=>{
    const v=item.volumeInfo||{};
    return {
      source:'Google Books',
      url:'https://books.google.com/books?id='+encodeURIComponent(item.id||''),
      title:text(v.title),
      subtitle:text(v.subtitle),
      authors:names(v.authors),
      publisher:text(v.publisher),
      date:text(v.publishedDate),
      pages:pages(v.pageCount),
      language:text(v.language),
      subjects:names(v.categories),
      isbns:ids(arr(v.industryIdentifiers).map(x=>x.identifier))
    };
  }).filter(x=>x.title);
}

export function brazilBibliography(v){
  if(!v?.title)return [];
  return [{
    source:'BrasilAPI - '+text(v.provider||'ISBN'),
    url:'https://brasilapi.com.br/api/isbn/v1/'+isbn(v.isbn),
    title:text(v.title),
    subtitle:text(v.subtitle),
    authors:names(v.authors),
    publisher:text(v.publisher),
    date:text(v.year),
    pages:pages(v.page_count),
    language:text(v.language),
    subjects:names(v.subjects),
    isbns:ids(v.isbn)
  }];
}

export function openBibliography(data){
  return Object.values(data||{}).filter(v=>v?.title).map(v=>({
    source:'Open Library',
    url:text(v.url),
    title:text(v.title),
    subtitle:text(v.subtitle),
    authors:names(v.authors),
    publisher:names(v.publishers).join('; '),
    date:text(v.publish_date),
    pages:pages(v.number_of_pages),
    subjects:names(v.subjects),
    isbns:ids([
      ...arr(v.identifiers?.isbn_10),
      ...arr(v.identifiers?.isbn_13)
    ])
  }));
}

export async function researchBibliography(record,options={}){
  const code=isbn(record.isbn);
  const title=text(record.title);
  const author=text(record.author);
  const rows=[],errors=[],jobs=[];

  const add=(url,parser)=>jobs.push(async()=>{
    try{
      rows.push(...parser(await jsonLookup(url,options)));
    }catch(e){
      errors.push(e.message);
    }
  });

  if(code){
    const p=new URLSearchParams({
      bibkeys:'ISBN:'+code,
      format:'json',
      jscmd:'data'
    });
    add('https://openlibrary.org/api/books?'+p,openBibliography);

    if(/^978(?:85|65)/.test(code)){
      add('https://brasilapi.com.br/api/isbn/v1/'+code,brazilBibliography);
    }
  }

  const q=code?'isbn:'+code:[
    title?'intitle:"'+title.replace(/"/g,'')+'"':'',
    author?'inauthor:"'+author.replace(/"/g,'')+'"':''
  ].filter(Boolean).join(' ');

  if(q){
    const p=new URLSearchParams({q,maxResults:'10'});
    try{
      const k=sessionStorage.getItem('booklab-google-books-key');
      if(/^[A-Za-z0-9_-]{20,80}$/.test(k||''))p.set('key',k);
    }catch{}
    add('https://www.googleapis.com/books/v1/volumes?'+p,googleBibliography);
  }

  if(title){
    const p=new URLSearchParams({
      title,
      author,
      limit:'12',
      fields:'key,title,author_name,first_publish_year,isbn,language'
    });

    add('https://openlibrary.org/search.json?'+p,data=>
      arr(data?.docs).map(v=>({
        source:'Open Library - obra',
        url:'https://openlibrary.org'+text(v.key),
        title:text(v.title),
        authors:names(v.author_name),
        originalYear:text(v.first_publish_year),
        isbns:ids(v.isbn),
        editionSpecific:false,
        subjects:[]
      })).filter(v=>v.title)
    );
  }

  await Promise.all(jobs.map(job=>job()));

  return {
    rows:rows.map(r=>({
      ...r,
      exactISBN:r.editionSpecific!==false&&!!code&&r.isbns.includes(code)
    })),
    errors
  };
}

export function isbnSuggestions(raw){
  const original=text(raw);
  const compact=original.replace(/[\s.-]/g,'').toUpperCase();

  if(isbn(original))return [];

  const corrected=compact
    .replace(/I/g,'1')
    .replace(/O/g,'0')
    .replace(/L/g,'1');

  const candidate=isbn(corrected);

  if(candidate){
    return [{
      original,
      candidate,
      confirmed:false,
      reason:'Possible transcription error'
    }];
  }

  return [];
}

export async function researchExpanded(record,reference={},options={}){
  const queries=[{...record}];
  const suggestions=isbnSuggestions(record.isbn);
  const correctedTitle=text(reference.title);
  const correctedAuthor=text(reference.author)||text(record.author);

  for(const suggestion of suggestions){
    queries.push({...record,isbn:suggestion.candidate});
  }

  if(correctedTitle){
    queries.push({
      title:correctedTitle,
      author:correctedAuthor,
      isbn:''
    });
  }

  const seen=new Set();
  const rows=[],errors=[];

  for(const query of queries){
    if(options.signal?.aborted)break;

    const key=JSON.stringify(query);
    if(seen.has(key))continue;
    seen.add(key);

    const result=await researchBibliography(query,options);

    for(const row of result.rows){
      rows.push({
        ...row,
        exactISBN:!!isbn(record.isbn)&&row.exactISBN&&
          row.isbns.includes(isbn(record.isbn)),
        researchISBN:row.editionSpecific!==false&&!isbn(record.isbn)&&!!isbn(query.isbn)&&
          row.isbns.includes(isbn(query.isbn)),
        queryTitle:query.title
      });
    }

    errors.push(...result.errors);
  }

  const title=text(record.title);
  const author=text(record.author);

  if(title&&author&&!options.signal?.aborted){
    const words=title.split(/\s+/)
      .filter(w=>w.length>=4)
      .slice(0,4);

    if(words.length){
      const p=new URLSearchParams({
        q:words.join(' ')+' '+author,
        limit:'10',
        fields:'key,title,author_name,first_publish_year'
      });

      try{
        const data=await jsonLookup(
          'https://openlibrary.org/search.json?'+p,options
        );

        for(const v of arr(data?.docs)){
          rows.push({
            source:'Open Library - pesquisa ampliada',
            url:'https://openlibrary.org'+text(v.key),
            title:text(v.title),
            authors:names(v.author_name),
            originalYear:text(v.first_publish_year),
            editionSpecific:false,
            exactISBN:false,
            researchISBN:false,
            isbns:[],
            subjects:[]
          });
        }
      }catch(e){
        errors.push(e.message);
      }
    }
  }

  const unique=new Map();

  for(const row of rows){
    const key=JSON.stringify([
      row.source,row.url,row.title,row.isbns
    ]);

    if(!unique.has(key))unique.set(key,row);
  }

  return {
    rows:[...unique.values()],
    suggestions,
    errors:[...new Set(errors)]
  };
}


const bibKey=v=>text(v).normalize('NFD')
  .replace(/(\p{Script=Latin})\p{M}+/gu,'$1')
  .normalize('NFC')
  .toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')
  .trim();

const authorKey=v=>bibKey(v)
  .replace(/\b(?:[a-z]\s+)+[a-z]\b/g,m=>m.replace(/\s/g,''))
  .split(/\s+/).filter(Boolean).sort().join('|');

export function assessBibliography(record,result,reference={}){
  const expected=isbn(record.isbn);
  const title=bibKey(reference.title||record.title);
  const author=authorKey(reference.author||record.author);

  const candidates=arr(result.rows).map(row=>{
    const titleMatch=!!title&&bibKey(row.title)===title;
    const authorMatch=!!author&&arr(row.authors)
      .some(a=>authorKey(a)===author);

    const exact=!!expected&&row.editionSpecific!==false&&
      arr(row.isbns).includes(expected);

    const conflict=!!expected&&row.editionSpecific!==false&&
      arr(row.isbns).length>0&&!exact;

    const flags=[];

    if(titleMatch)flags.push('Compatible title');
    if(authorMatch)flags.push('Compatible author');
    if(exact)flags.push('Matching ISBN');
    if(conflict)flags.push('Different edition ISBN');
    if(row.researchISBN)flags.push('Unconfirmed ISBN');
    if(exact&&!titleMatch)flags.push('Review title');

    let state='review';

    if(conflict)state='different-edition';
    else if(exact&&titleMatch&&authorMatch)
      state='edition-candidate';
    else if(titleMatch&&authorMatch)
      state='work-candidate';
    else if(row.researchISBN)
      state='isbn-candidate';

    return {
      ...row,
      state,
      flags,
      automaticApproval:false
    };
  });

  return {
    candidates,
    suggestions:arr(result.suggestions),
    errors:arr(result.errors)
  };
}


// A gateway is not an independent bibliographic source.
export function sourceFamily(source){
  const k=bibKey(source);
  if(k.includes('google books'))return 'google-books';
  if(k.includes('open library'))return 'open-library';
  if(/\bcbl\b/.test(k))return 'cbl';
  if(k.includes('mercado editorial'))return 'mercado-editorial';
  return null;
}

export function crossValidateBibliography(record,result,reference={}){
  const assessment=assessBibliography(record,result,reference);

  const expected=isbn(record.isbn);
  const editions=assessment.candidates.filter(c=>
    !!expected &&
    c.editionSpecific!==false &&
    arr(c.isbns).includes(expected)
  );

  // Missing input identity is not contradictory evidence.
  const title=bibKey(reference.title||record.title);
  const author=authorKey(reference.author||record.author);
  const incompatible=c=>(title&&bibKey(c.title)!==title)||
    (author&&arr(c.authors).length&&!arr(c.authors).some(a=>authorKey(a)===author));
  const identityConflicts=editions.filter(incompatible);
  const partialEditionEvidence=editions
    .filter(c=>title&&bibKey(c.title)===title&&!arr(c.authors).length)
    .map(c=>({
        ...c,
        evidenceStatus:'partial-edition-evidence',
        missing:['author'],
        automaticApproval:false,
        writeAllowed:false
    }));

  let eligible=editions.filter(c=>!incompatible(c)&&c.title&&arr(c.authors).length);
  const identityKeys=new Set(eligible.map(c=>JSON.stringify([bibKey(c.title),arr(c.authors).map(authorKey).sort()])));
  if(identityKeys.size>1){
    identityConflicts.push(...eligible);
    eligible=[];
  }
  // Without an input ISBN, group compatible candidates by their reported edition.
  // Never combine metadata from different ISBN groups.
  const groups=new Map();
  if(!expected&&title&&author){
    for(const c of assessment.candidates){
      if(c.editionSpecific===false||c.state!=='work-candidate'||c.isbns.length!==1)continue;
      const code=c.isbns[0];
      if(!groups.has(code))groups.set(code,[]);
      groups.get(code).push(c);
    }
  }
  const editionCandidates=[...groups].map(([isbn,rows])=>({isbn,rows,sourceFamilies:[...new Set(rows.map(r=>sourceFamily(r.source)).filter(Boolean))]}));
  // Discovery remains a candidate, never an automatic edition confirmation.
  const workCandidates=assessment.candidates.filter(c=>c.state==='work-candidate');
  const workAgreements=[];
  const titleCandidates=new Map();
  if(title&&!author&&!expected){
    for(const c of assessment.candidates){
      if(bibKey(c.title)!==title||!arr(c.authors).length)continue;
      const key=JSON.stringify(arr(c.authors).map(authorKey).sort());
      if(!titleCandidates.has(key))titleCandidates.set(key,[]);
      titleCandidates.get(key).push(c);
    }
  }
  const titleIdentityCandidates=[...titleCandidates.values()].map(rows=>({title:rows[0].title,authors:rows[0].authors,rows,sourceFamilies:[...new Set(rows.map(r=>sourceFamily(r.source)).filter(Boolean))]}));
  if(title&&author){
    const families=[...new Set(workCandidates.map(c=>sourceFamily(c.source)).filter(Boolean))];
    if(families.length>=2)workAgreements.push({field:'title',value:workCandidates[0].title,sourceFamilies:families,level:'work'});
  }
  const fields=['title','publisher','date','pages','language'];
  const agreements=[],conflicts=[],singleSource=[];

  for(const field of fields){
    const values=new Map();

    for(const row of eligible){
      const value=text(row[field]);
      if(!value)continue;

      const key=bibKey(value);
      if(!key)continue;

      if(!values.has(key)){
        values.set(key,{
          value,
          sources:[],
          sourceFamilies:[],
          references:[]
        });
      }

      const entry=values.get(key);

      if(!entry.sources.includes(row.source)){
        entry.sources.push(row.source);
      }

      const family=sourceFamily(row.source);
      if(family&&!entry.sourceFamilies.includes(family))entry.sourceFamilies.push(family);
      if(row.url&&!entry.references.includes(row.url)){
        entry.references.push(row.url);
      }
    }

    const alternatives=[...values.values()];

    if(alternatives.length>1){
      conflicts.push({field,alternatives});
    }else if(alternatives.length===1){
      const entry=alternatives[0];

      if(entry.sourceFamilies.length>=2){
        agreements.push({field,...entry});
      }else{
        singleSource.push({field,...entry});
      }
    }
  }

  return {
    ...assessment,
    agreements,
    identityConflicts,
    editionCandidates,
    titleIdentityCandidates,
    workAgreements,
    conflicts,
    singleSource,
    partialEditionEvidence,
    requiresReview:true,
    automaticApproval:false
  };
}


export function findCatalogReference(record,books){
  const expected=isbn(record.isbn);
  const title=bibKey(record.title);
  const author=authorKey(record.author);

  const matches=[];

  for(const book of arr(books)){
    const w=book.work||{};
    const e=book.edition||{};
    const wf=book.workflow||{};

    if(wf.trashedAt)continue;

    const approved=[
      'aprovado','aprovada','confirmado',
      'confirmada','homologado','homologada'
    ].includes(bibKey(wf.approval));

    const edited=arr(wf.userEdits);
    const titleEdited=edited.includes('work.title');

    if(!approved&&!titleEdited)continue;

    const codes=ids([
      e.isbn13,e.isbn10,e.isbnReference
    ]);

    const exact=!!expected&&codes.includes(expected);

    if(expected&&codes.length&&!exact)continue;

    const sameAuthor=!!author&&arr(w.authors)
      .some(a=>authorKey(a)===author);

    const sameTitle=!!title&&bibKey(w.title)===title;

    if(!sameAuthor)continue;
    if(!exact&&!sameTitle)continue;

    matches.push({
      id:book.id,
      title:text(w.title),
      author:names(w.authors).join('; '),
      isbn:exact?expected:'',
      approved,
      exactISBN:exact
    });
  }

  if(matches.length!==1)return null;

  return matches[0];
}

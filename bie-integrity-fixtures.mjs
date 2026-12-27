export function integrityExample(){
 const book=(id,title,isbn)=>({id,work:{title,authors:['Autor fictício'],language:'Português',subjects:['Exemplo'],genres:['Fantasia']},edition:{publisher:'Editora fictícia',year:'2020',pages:200,isbn13:isbn,cdd:'000',cdu:'0'},ownership:{quantity:1,status:'No acervo',loan:{}},media:{coverStatus:'Pendente'}});
 const a=book('DEMO-1','A Torre de Vidro','9780306406157'),b=book('DEMO-2','A Torre de Vidro — outro exemplar','9780306406157'),c=book('DEMO-3','O Jardim Cinzento','9780306406158');
 b.ownership={quantity:2,status:'Emprestado',loan:{status:'No acervo'}};
 c.work.language='';c.edition.cdd='';c.media={digitalCover:{url:'https://example.com/fake.jpg',isbns:['9780131103627']}};
 a.media={digitalCover:{url:'https://example.com/fake.jpg',isbns:['9780131103627']}};
 return {books:[a,b,c],reports:[{kind:'classification',recordId:'DEMO-3',report:{simulation:true,fields:[{field:'cdd',conflicting:true}]}}]};
}

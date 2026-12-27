export function exampleRelations(asOf=new Date().toISOString().slice(0,10)){
 const node=(id,type,label,more={})=>({id,type,label,verified:true,...more});
 const link=(type,from,to)=>({type,from,to,verified:true,reference:'SIMULAÇÃO'});
 const evidence=(id,type,from,to,sourceFamily)=>({id,type,from,to,sourceFamily,kind:'catalog',source:'Fonte fictícia',reference:'SIMULAÇÃO',finding:'Relação expressamente descrita no exemplo.',observedAt:asOf,stance:'support',verified:true});
 return {simulation:true,asOf,inventoryComplete:true,nodes:[
  node('w1','work','A Torre de Vidro'),node('w2','work','O Jardim Cinzento'),node('c','collection','Crônicas de Exemplo'),
  node('e1','edition','A Torre de Vidro — edição A',{isbn:'9780306406157'}),node('e2','edition','Registro B — mesma edição a conferir',{isbn:'9780306406157'}),
  node('x1','exemplar','Exemplar 1',{ownership:'owned',ownershipVerified:true}),node('x2','exemplar','Exemplar 2',{ownership:'on-loan',ownershipVerified:true})
 ],existing:[link('member-of','w1','c'),link('member-of','w2','c'),link('edition-of','e1','w1'),link('exemplar-of','x1','e1'),link('exemplar-of','x2','e1')],
 evidence:[evidence('ev1','follows','w2','w1','open-library'),evidence('ev2','follows','w2','w1','cbl'),{...evidence('ev3','distinct-copy','x1','x2','physical'),kind:'physical-document'}],
 manifests:[{id:'m1',collectionId:'c',source:'Lista fictícia',reference:'SIMULAÇÃO',observedAt:asOf,verified:true,complete:true,slots:[{id:'1',workId:'w1'},{id:'2',workId:'w2'}]}]};
}

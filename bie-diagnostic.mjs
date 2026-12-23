import {performance} from 'node:perf_hooks';
const probes=[
 ['Open Library ISBN','https://openlibrary.org/api/books?bibkeys=ISBN:9788533613409&format=json&jscmd=data',v=>Object.keys(v).length>0],
 ['Open Library Search','https://openlibrary.org/search.json?title=Roverandom&limit=1',v=>Array.isArray(v.docs)&&v.docs.length>0],
 ['BrasilAPI','https://brasilapi.com.br/api/isbn/v1/9788533613409',v=>!!v.title],
 ['Google Books','https://www.googleapis.com/books/v1/volumes?q=isbn:9788533613409',v=>Array.isArray(v.items)&&v.items.length>0]
];
export async function diagnose(fetcher=fetch){
 const results=[];
 for(const [source,url,check] of probes){
  const start=performance.now();let status=null,outcome,error=null;
  try{
   const response=await fetcher(url,{signal:AbortSignal.timeout(15000),credentials:'omit',referrerPolicy:'no-referrer'});
   status=response.status;
   outcome=!response.ok?'http-error':check(await response.json())?'usable':'empty-or-unexpected';
  }catch(e){outcome='error';error=e.cause?.code||e.name;}
  results.push({source,status,outcome,ms:Math.round(performance.now()-start),error});
  await new Promise(r=>setTimeout(r,1250));
 }
 return {timestamp:new Date().toISOString(),results};
}
if(process.argv[1]&&import.meta.url===new URL('file:'+process.argv[1].replace(/\\/g,'/')).href) console.log(JSON.stringify(await diagnose(),null,2));

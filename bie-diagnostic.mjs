import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const probes=[
 ['Open Library ISBN','https://openlibrary.org/api/books?bibkeys=ISBN:9788533613409&format=json&jscmd=data',v=>Object.keys(v).length>0],
 ['Open Library Search','https://openlibrary.org/search.json?title=Roverandom&limit=1',v=>Array.isArray(v.docs)&&v.docs.length>0],
 ['BrasilAPI','https://brasilapi.com.br/api/isbn/v1/9788533613409',v=>!!v.title],
 ['Google Books','https://www.googleapis.com/books/v1/volumes?q=isbn:9788533613409',v=>Array.isArray(v.items)&&v.items.length>0]
];
export async function diagnose(fetcher=fetch,{delayMs=1250,timeoutMs=15000}={}){
 const results=[];
 for(const [source,url,check] of probes){
  const start=performance.now();let status=null,outcome,error=null;
  try{
   const response=await fetcher(url,{signal:AbortSignal.timeout(timeoutMs),credentials:'omit',referrerPolicy:'no-referrer'});
   status=response.status;
   outcome=!response.ok?'http-error':check(await response.json())?'usable':'empty-or-unexpected';
  }catch(e){outcome='error';error=e.cause?.code||e.name;}
  const category=status===429?'rate-limit':status===403?'forbidden':status>=500?'server-error':error==='ENOTFOUND'||error==='EAI_AGAIN'?'dns':error==='TimeoutError'||error==='ETIMEDOUT'||error==='UND_ERR_CONNECT_TIMEOUT'?'timeout':outcome;
  const recommendation=({'rate-limit':'Respect Retry-After and retry later',forbidden:'Check provider access and credentials',dns:'Check DNS and connectivity',timeout:'Retry with backoff','server-error':'Retry later','empty-or-unexpected':'Inspect response schema and query',error:'Inspect connectivity and response parsing'})[category]||null;
  results.push({source,status,outcome,category,recommendation,ms:Math.round(performance.now()-start),error});
  await new Promise(r=>setTimeout(r,delayMs));
 }
 return {timestamp:new Date().toISOString(),results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) console.log(JSON.stringify(await diagnose(),null,2));

import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

const allowed=new Set(['cover-lab.html','cover-preview.js','cover-lab.js','cover-workflow.js','cover-image.js','cover-evidence.js','cover-validation.html','cover-validation-ui.js','bie-cover-validation.mjs','bie-core.mjs','bie-confidence.mjs','bie-isbn.mjs','data.js']);
const server=createServer(async(req,res)=>{
 const file=req.url.split('?')[0].slice(1)||'cover-lab.html';
 if(req.headers.host!==host||req.method!=='GET'||!allowed.has(file)){
  res.writeHead(404);res.end();return;
 }
 try{
  const bytes=await readFile(new URL(file,import.meta.url));
  res.writeHead(200,{'Content-Type':(file.endsWith('.html')?'text/html':'text/javascript')+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'});
  res.end(bytes);
 }catch{res.writeHead(500);res.end();}
});
let host;
server.listen(0,'127.0.0.1',()=>{
 host='127.0.0.1:'+server.address().port;
 console.log('BIE Cover   http://'+host+'/   Ctrl+C para encerrar');
});

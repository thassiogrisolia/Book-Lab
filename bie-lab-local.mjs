import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolveLabAsset} from './bie-lab-registry.mjs';
const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8'};
const server=createServer(async(req,res)=>{
    const fail=status=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end();};
    if(req.headers.host!=='127.0.0.1:'+server.address().port)return fail(403);
    if(!['GET','HEAD'].includes(req.method))return fail(405);
    const pathname=(req.url||'').split('?')[0];
    const file=resolveLabAsset(pathname);
    if(!file)return fail(404);
    try{
        const contents=await readFile(new URL('./'+file,import.meta.url));
        res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
        res.end(req.method==='HEAD'?undefined:contents);
    }catch{return fail(404);}
});
server.listen(0,'127.0.0.1',()=>console.log('BIE Lab: http://127.0.0.1:'+server.address().port+'/'));

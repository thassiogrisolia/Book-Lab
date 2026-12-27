import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {LAB_ASSETS} from '../bie-lab-registry.mjs';
const exec=promisify(execFile);
const harness='<!doctype html><html><body data-result="pending"><div id="root"></div><script type="module" src="/harness.js"></script></body></html>';
const script=[
 "import {buildBieWorkspace} from './bie-workspace.js';",
 "import {applyProductionPlan,readingStatus} from './bie-production.mjs';",
 "import {normalizeBook} from './data.js';",
 "const wait=ms=>new Promise(r=>setTimeout(r,ms));",
 "const check=(condition,msg)=>{if(!condition)throw Error(msg);};",
 "async function frame(path){const f=document.createElement('iframe');const loaded=new Promise(r=>f.onload=r);f.src=path;document.body.append(f);await loaded;await wait(100);return f;}",
 "try {",
 " const page=await fetch('/index.html').then(r=>r.text()),doc=new DOMParser().parseFromString(page,'text/html');",
 " check(doc.querySelector('#app').hidden&&doc.querySelector('#auth-gate')&&!doc.querySelector('#auth-gate').hidden,'auth gate');",
 " check(doc.querySelector('#app #view-bie #bie-workspace')&&doc.querySelector('#btn-raritatum'),'production controls');",
 " let books=[normalizeBook({id:'synthetic',work:{title:'Synthetic Book',authors:['Example']},edition:{isbn13:'9780306406157'},ownership:{quantity:1,status:'No acervo'}})];",
 " window.confirm=()=>true;",
 " const w=buildBieWorkspace({getBooks:()=>books,getMeta:()=>({}),active:()=>true,commit:async p=>{books=applyProductionPlan(books,p);},commitGaps:async()=>{},openBook:()=>{},initialId:'synthetic'});document.getElementById('root').append(w.element);",
 " const btn=txt=>[...w.element.querySelectorAll('button')].find(b=>b.textContent===txt);",
 " btn('Auditar acervo atual').click();check(w.element.textContent.includes('1 fichas'),'audit UI');",
 " const select=[...w.element.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='Lido'));select.value='Lido';btn('Salvar leitura').click();await wait(100);check(readingStatus(books[0])==='Lido','reading UI save');",
 " const lab=await frame('/bie-lab.html');check(lab.contentDocument.querySelectorAll('#modules .module').length===9,'lab links');",
 " const search=await frame('/bie-search-lab.html');const button=[...search.contentDocument.querySelectorAll('button')].find(b=>b.textContent.includes('Buscar referências'));check(button,'mock search button');button.click();await wait(200);check(search.contentDocument.body.textContent.includes('propostas para conferência'),'mock search result');",
 " w.dispose();check(!w.element.childNodes.length,'private UI cleanup');",
 " document.body.dataset.result='pass';",
 "}catch(e){document.body.dataset.result='fail';document.body.append(document.createTextNode(String(e.message)));}"
].join('\n');
test('Chromium smoke: private production gate, BIE audit, reading, hub and simulated search',{timeout:45000},async t=>{
 let chrome=null;
 for(const candidate of ['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser','/opt/google/chrome/chrome']){
  try{await access(candidate);chrome=candidate;break;}catch{}
 }
 if(!chrome){if(process.env.GITHUB_ACTIONS==='true')assert.fail('Chromium is required for release CI');t.skip('Chromium unavailable');return;}
 const assets=new Set([...LAB_ASSETS,'bie-production.mjs','bie-workspace.js','index.html']);
 const server=createServer(async(req,res)=>{
  const path=(req.url||'').split('?')[0];
  if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(harness);return;}
  if(path==='/harness.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(script);return;}
  const name=path.slice(1);if(!assets.has(name)){res.writeHead(404);res.end();return;}
  try{const data=await readFile(new URL('../'+name,import.meta.url));res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'});res.end(data);}catch{res.writeHead(404);res.end();}
 });
 const profile=await mkdtemp(join(tmpdir(),'book-lab-browser-'));
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const {stdout}=await exec(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:35000,maxBuffer:1024*1024});
  assert.match(stdout,/data-result="pass"/,stdout.slice(-1500));
 }finally{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});
 }
});

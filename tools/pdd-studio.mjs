import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import dimensions from './pdd-studio/dimensions.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const allowed=new Map([
  ['/','index.html'],['/style.css','style.css'],['/app.mjs','app.mjs'],
  ['/dimensions.mjs','dimensions.mjs'],['/layout.mjs','layout.mjs'],['/map.mjs','map.mjs'],
  ['/catalog.mjs','catalog.mjs'],['/compose.mjs','compose.mjs'],
  ...['questions-road.mjs','questions-rules.mjs','routes.mjs','route.js','course.js'].map(name=>['/'+name,name]),
  ['/recipes.mjs','recipes.mjs'],['/drive.js','drive.js'],['/game','../../index.html']
]);

function preview(html){
  if(!html.includes('function pddWorld(stage)')||!html.includes('</body>')) throw Error('Несовместимая версия игры');
  return html.replace(/<link rel="(?:manifest|icon)" href="\/[^"]+">/g,'')
    .replace(/<link rel="icon" type="image\/png" href="\/icon-192.png">/,'')
    .replace(/try\{ if\('serviceWorker' in navigator\).*?\n/,'\n')
    .replace('</body>','<script src="/course.js"></script><script src="/route.js"></script><script src="/drive.js"></script></body>');
}

export async function listen(port=8731,internal=false,demo=false,classic=false){
  const generate=flag=>execFileSync(process.execPath,[fileURLToPath(new URL('./pdd-series.mjs',import.meta.url)),flag,...(classic?['--classic']:[])],{encoding:'utf8',maxBuffer:4*1024*1024});
  const pack=demo?generate('--pack'):null;
  const control=classic&&!internal?generate('--html'):null;
  const server=createServer(async (req,res)=>{
    const host=req.headers.host;
    if(!['127.0.0.1','localhost'].some(h=>host===h+':'+server.address().port)){
      res.writeHead(403).end(); return;
    }
    const route=req.url.split('?')[0];
    if(!internal && /^\/audio\/(loops|shots)\.[0-9a-f]{8}\.mp3$/.test(route) && ['GET','HEAD'].includes(req.method)){
      try{
        const data=await readFile(new URL('..'+route,import.meta.url));
        res.writeHead(200,{'Content-Type':'audio/mpeg'}).end(data);
      }catch{res.writeHead(404).end();}
      return;
    }
    const file=internal?allowed.get(route):route==='/'?'../../index.html':null;
    if(!file || !['GET','HEAD'].includes(req.method)){res.writeHead(404).end();return;}
    try{
      const data=control??(file==='dimensions.mjs'?'export default '+JSON.stringify(dimensions)+';':
        await readFile(new URL('./pdd-studio/'+file,import.meta.url),'utf8'));
      const mime=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript';
      let body=route==='/game'?preview(data):data;
      if(!internal)body=body.replace(/try\{ if\('serviceWorker' in navigator\).*?\n/,'\n').replace(/<link rel="(?:manifest|icon)"[^>]+>/g,'');
      if(pack&&route==='/')body=body.replace('</body>',()=>'<script>acct={id:"local-demo",ent:[{product:PAYWALL.product}]};premiumAccount=acct.id;pddPack='+pack+';if(!pddValid(pddPack))throw Error("Состав билетов");menuGo("main");</script></body>');
      res.writeHead(200,{
        'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'"+(!internal||route==='/game'?" 'unsafe-inline'":'')
      });
      res.end(body);
    }catch(error){
      console.warn('Окно билетов',error.message);
      res.writeHead(500).end('Проверь версию прототипа');
    }
  });
  return new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',()=>ok(server)));
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const demo=process.argv.includes('--preview');
  const classic=process.argv.includes('--classic');
  const server=await listen(Number(process.env.PORT||(classic?8733:demo?8732:8731)),false,demo,classic);
  console.log('Ожившие билеты ПДД · http://127.0.0.1:'+server.address().port+'/');
}

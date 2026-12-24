import {createHash} from 'node:crypto';
import {createReadStream,readFileSync,realpathSync,statSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {extname,join,sep} from 'node:path';

const dist=fileURLToPath(new URL('./dist',import.meta.url));
const home=join(dist,'index.html');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.xml':'application/xml','.txt':'text/plain','.svg':'image/svg+xml','.mp4':'video/mp4','.webmanifest':'application/manifest+json'};

export async function serveLanding(game){
  if(realpathSync(home)!==home||statSync(home).mtimeMs<statSync(new URL('./src/pages/index.astro',import.meta.url)).mtimeMs)
    throw Error('ERROR Чужая или устаревшая сборка '+home);
  const version=createHash('sha256').update(readFileSync(home)).digest('hex').slice(0,12);
  console.log('INFO',home,version);
  const srv=createServer((req,res)=>{
    const pathname=req.url.split('?')[0];
    if(pathname==='/play/'&&game){
      res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store'}).end(game);
      return;
    }
    try{
      const file=realpathSync(join(dist,decodeURIComponent(pathname),pathname.endsWith('/')?'index.html':''));
      if(file.startsWith(dist+sep)&&statSync(file).isFile()){
        res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});
        createReadStream(file).pipe(res);
        return;
      }
    }catch{}
    res.writeHead(404).end();
  });
  await new Promise((ok,fail)=>srv.once('error',fail).listen(0,'127.0.0.1',ok));
  return {srv,base:'http://127.0.0.1:'+srv.address().port};
}

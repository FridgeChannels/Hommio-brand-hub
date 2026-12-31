// Bundle the consumer's actual feed in memory. The local server never starts a second app.
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

let ready;
async function bundle(){
  const root=resolve(process.env.HOMMIO_QA_CONSUMER_REPO||'../HommioCustomerExperience','src');
  const source=await readFile(new URL('./sandbox-community-frame.jsx',import.meta.url),'utf8');
  const bridge=await readFile(new URL('./sandbox-community-bridge.mjs',import.meta.url),'utf8');
  const {outputFiles}=await build({
    stdin:{contents:source,resolveDir:root,loader:'jsx'},
    bundle:true,write:false,outdir:'preview',minify:true,jsx:'automatic',logLevel:'silent',
    define:{'process.env.NODE_ENV':'"production"'},
    loader:{'.woff':'dataurl','.woff2':'dataurl'},
    plugins:[{name:'community-transport',setup(b){
      b.onResolve({filter:/\/(card-api|card-observation|preload-card-records|coupons\/fc\/api\/client)$/},
        ()=>({path:'local',namespace:'bridge'}));
      b.onLoad({filter:/.*/,namespace:'bridge'},()=>({contents:bridge}));
    }}],
  });
  const css=outputFiles.find(f=>f.path.endsWith('.css')).text;
  const script=outputFiles.find(f=>f.path.endsWith('.js')).text
    .replaceAll('/media/community-platforms/','/brand-ui-assets/platform-icons/')
    .replace(/<\/script/gi,'<\\/script');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>Community preview</title><style>'+css+'</style><body><div id="root"></div><script>'+script+'</script></body></html>';
}
export async function serveCommunityPreview(res){
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  try{
    ready??=bundle();
    res.end(await ready);
  }catch(error){
    ready=undefined;
    console.error('Community preview:',error.message);
    res.writeHead(503).end('Consumer preview unavailable. Check the local consumer workspace.');
  }
}

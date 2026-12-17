import {build,transform} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const base=fileURLToPath(new URL('./',import.meta.url));
const read=p=>readFileSync(resolve(base,p),'utf8');
const sha=data=>createHash('sha256').update(data).digest('hex');

export async function generate(online=false,qa=false){
  // The hosted artwork is encoded at the original resolution in AVIF. Retain
  // WebP for standalone WebViews, which may not have the AV1 decoder.
  const format=online?'avif':'webp';
  const art=name=>'data:image/'+format+';base64,'+readFileSync(resolve(base,'art',name+'.'+format)).toString('base64');
  const out=await build({
    entryPoints:[resolve(base,'src/game.js')],bundle:true,write:false,platform:'browser',format:'iife',
    target:'es2022',minify:true,legalComments:'inline',charset:'utf8',
    define:{__ONLINE__:JSON.stringify(online),__TEST_BUILD__:JSON.stringify(qa)}
  });
  const css=await transform(read('src/shell.css')+'\n'+read('src/hud.css'),{minify:true,loader:'css',charset:'utf8'});
  const js=out.outputFiles[0].text.replace(/<\/script/ig,'<\\/script');
  const license='/* '+read('node_modules/three/LICENSE').trim()+' */\n';
  const html=read('src/index.html').replace('/*CSS*/',()=>css.code)
    .replace('@@COVER@@',art('squall')).replace('@@SKY@@',art('anvil'))
    .replace('/*JS*/',()=>license+js).replace('<meta name="theme-color"', '<meta name="sc-simulation" content="'+['sim','galleon','encounters','catalog'].map(n=>sha(read('src/'+n+'.js')).slice(0,16)).join('-')+'">\n<meta name="theme-color"');
  if(!online&&Buffer.byteLength(html)>5*1024*1024)throw Error('Offline artifact exceeds 5 MiB');
  if(!qa&&html.includes('window.testSea'))throw Error('QA bridge in production build');
  return html;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const output=resolve(base,'dist');mkdirSync(output,{recursive:true});
  const target=process.argv.includes('--deliver')?process.env.CWW_OUTPUTS_DIR:output;
  if(!target)throw Error('No artifact directory');mkdirSync(target,{recursive:true});
  const online=await generate(true),offline=await generate(false);
  writeFileSync(resolve(output,'index.html'),online);
  writeFileSync(resolve(output,'index.html.gz'),gzipSync(Buffer.from(online),{level:9}));
  const name=resolve(target,'深海挑战-Sea-Challenge.html');
  writeFileSync(name,offline);
  writeFileSync(name+'.pp-agent.json',JSON.stringify({presentation_mode:'web',sha256:sha(offline)}));
  console.log('web',Buffer.byteLength(online),sha(online),'offline',Buffer.byteLength(offline),sha(offline));
  if(process.argv.includes('--qa')&&process.env.CWW_JOB_RUNTIME)
    writeFileSync(resolve(process.env.CWW_JOB_RUNTIME,'qa.html'),await generate(false,true));
}

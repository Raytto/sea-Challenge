import {rules} from './server/rules.mjs';
import {coopRules} from './server/coop-rules.mjs';
import {build,transform} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {minify as packNames} from 'terser';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const base=fileURLToPath(new URL('./',import.meta.url));
const read=p=>readFileSync(resolve(base,p),'utf8');
const sha=data=>createHash('sha256').update(data).digest('hex');

export async function generate(online=false,qa=false,trials=true){
  // The hosted artwork is encoded at the original resolution in AVIF. Retain
  // WebP for standalone WebViews, which may not have the AV1 decoder.
  const format=online?'avif':'webp';
  const art=name=>'data:image/'+format+';base64,'+readFileSync(resolve(base,'art',name+'.'+format)).toString('base64');
  const out=await build({
    entryPoints:[resolve(base,'src/game.js')],bundle:true,write:false,platform:'browser',format:'iife',
    target:'es2022',minify:true,legalComments:'inline',charset:'utf8',
    define:{__TRIALS__:JSON.stringify(trials),__ONLINE__:JSON.stringify(online),__TEST_BUILD__:JSON.stringify(qa)}
  });
  // Keep the first packet dedicated to the functional splash and progress.
  // HUD and online styles need only arrive before the interactive surfaces.
  const minify=text=>transform(text,{minify:true,loader:'css',charset:'utf8'});
  const [css,hud]=await Promise.all([minify(read('src/shell.css')),
    minify(read('src/hud.css')+(online?'\n'+read('src/coop.css'):'')+(trials?'\n'+read('src/beta.css'):''))]);
  // Group frequently used local identifiers for a smaller gzip body.
  // No property mangling, protocol rewrites or unsafe math transforms.
  const bundle=out.outputFiles[0].text;
  const {code}=online&&!qa?await packNames(bundle,{ecma:2022,compress:false,
    mangle:{},format:{comments:'all'}}):{code:bundle};
  const js=code.replace(/<\/script/ig,'<\\/script');
  const license='/* '+read('node_modules/three/LICENSE').trim()+' */\n';
  let skin=read('src/index.html');
  if(online){
    skin=skin.replace('<meta name="theme-color"', '<meta name="sc-cooperation" content="'+coopRules+'">\n<meta name="theme-color"')
      .replace('<div id="padHint"',()=>read('src/coop.html')+'\n<div id="padHint"')
      .replace('<span id="boardKind"></span>','<button id="rankScope" class="flat" title="切换历史榜范围">全历史 ▾</button><span id="boardKind" hidden></span>')
      .replace('<div id="tools" hidden>','$&\n  <button id="sailorMenu" class="captain" title="更改头像和名字" hidden></button>')
      .replace(/<button class="mode secondary" id="challenge">.*?<\/button>/,'$&\n      <button class="mode secondary" id="crewGate"><i data-icon="cup"></i><span><strong>多人挑战</strong><small>每分钟自动出航，一个人也能玩</small></span><i data-icon="right"></i></button>');
  }
  if(trials)skin=skin.replace(/(id="challenge".*?<\/button>(?:\s*<button .*?id="crewGate".*?<\/button>)?)/,
    match=>match+'\n'+read('src/beta.html').trimEnd());
  const html=skin.replace('/*CSS*/',()=>css.code)
    .replace('<canvas id="spritz"',()=>'<style>'+hud.code+'</style>\n<canvas id="spritz"')
    .replace('@@COVER@@',art('maelstrom')).replace('@@SKY@@',art('anvil'))
    .replace('/*JS*/',()=>license+js).replace('<meta name="theme-color"', '<meta name="sc-simulation" content="'+rules+'">\n<meta name="theme-color"');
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
  const name=resolve(target,'克苏鲁冲浪模拟器.html');
  writeFileSync(name,offline);
  writeFileSync(name+'.pp-agent.json',JSON.stringify({presentation_mode:'web',sha256:sha(offline)}));
  console.log('web',Buffer.byteLength(online),sha(online),'offline',Buffer.byteLength(offline),sha(offline));
  if(process.argv.includes('--qa')&&process.env.CWW_JOB_RUNTIME)
    writeFileSync(resolve(process.env.CWW_JOB_RUNTIME,'qa.html'),await generate(false,true));
}

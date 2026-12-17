import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {generate} from '../build.mjs';
import {gzipSync} from 'node:zlib';

// A staging area is a directory of individual, checksummed release files.
// Only web/index.html and its precompressed equivalent are public.
const src=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',['--no-optional-locks',...args],{cwd:src,encoding:'utf8'}).trim();
const sha=git('rev-parse','HEAD');
if(!/^[0-9a-f]{40}$/.test(sha)||git('status','--porcelain'))throw Error('Commit the release tree first');
const dir=resolve(process.env.CWW_JOB_RUNTIME||resolve(src,'dist'),'publish-'+sha.slice(0,12));
const stage=(path,data)=>{
  const dest=resolve(dir,path);mkdirSync(dirname(dest),{recursive:true});
  if(data==null)copyFileSync(resolve(src,path),dest);
  else writeFileSync(dest,data);
  const digest=createHash('sha256').update(readFileSync(dest)).digest('hex');
  return digest+'  '+path;
};
const html=await generate(true);
const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if(!script||html.includes('window.testSea'))throw Error('Missing production script');
const scriptId='sha256-'+createHash('sha256').update(script.replace(/\r\n?/g,'\n')).digest('base64');
const app=process.env.SEA_APP_DIR||'/srv/apps/sea-challenge';
if(!/^\/srv\/(?:[a-zA-Z0-9_-]+\/)*sea-challenge$/.test(app))throw Error('Bad application root');
const template=p=>readFileSync(resolve(src,p),'utf8').replaceAll('@@APP_DIR@@',app);
const site=template('ops/site.conf.in').replace('@@SCRIPT@@',scriptId);
const files=['package.json','server.mjs','server/records.mjs','server/verify.mjs','src/catalog.js','src/sim.js','src/galleon.js','src/encounters.js'].map(p=>stage(p));
files.push(stage('ops/sea-challenge.service',template('ops/sea-challenge.service')));
files.push(stage('web/index.html',html),stage('web/index.html.gz',gzipSync(Buffer.from(html),{level:9})),stage('ops/site.conf',site),stage('REVISION',sha+'\n'));
const manifest=stage('SHA256SUMS',files.join('\n')+'\n');
console.log(sha,manifest,dir);

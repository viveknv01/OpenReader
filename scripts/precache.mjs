import {readdir,readFile,writeFile,mkdir,cp,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const dist='dist';
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const notices=['OpenReader — bundled third-party notices','See package-lock.json in the source project for exact dependency versions.',''];
for(const [dir,info] of Object.entries(lock.packages)){
  if(!dir.startsWith('node_modules/')||info.dev)continue;
  let entries;try{entries=await readdir(dir)}catch{continue}
  notices.push(dir+' @ '+info.version+' | '+(info.license||'See package license'));
  for(const name of entries.filter(n=>/^(licen[cs]e|copying|notice)([._-]|$)/i.test(n))){
    try{notices.push(await readFile(path.join(dir,name),'utf8'))}catch{}
  }
  notices.push('');
}
await writeFile(dist+'/THIRD_PARTY_NOTICES.txt',notices.join('\n'));

for(const name of ['cmaps','standard_fonts','wasm']){
  try{await stat('node_modules/pdfjs-dist/'+name);await mkdir(dist+'/pdf-assets',{recursive:true});await cp('node_modules/pdfjs-dist/'+name,dist+'/pdf-assets/'+name,{recursive:true})}catch(e){if(e.code!=='ENOENT')throw e}
}
async function files(dir){const result=[];for(const entry of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,entry.name);if(entry.isDirectory())result.push(...await files(p));else if(p!==dist+'/sw.js')result.push(p)}return result}
const list=(await files(dist)).sort();const hash=createHash('sha256');for(const f of list)hash.update(await readFile(f));
const version='openreader-'+hash.digest('hex').slice(0,16);
const paths=list.map(p=>'./'+p.slice(dist.length+1));
await writeFile(dist+'/sw.js',`const CACHE=${JSON.stringify(version)}, ASSETS=${JSON.stringify(paths)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('openreader-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;event.respondWith(caches.open(CACHE).then(async cache=>{const found=await cache.match(event.request);if(found)return found;if(event.request.mode==='navigate'){try{return await fetch(event.request)}catch{return await cache.match('./index.html')}}return fetch(event.request)}))});
`);
console.log('Precache:',paths.length,'files',version);

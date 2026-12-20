const fs=require('node:fs/promises');
const path=require('node:path');
const {execFile}=require('node:child_process');
const games=require('../public/games.json');

function libraries(vdf){
 return [...vdf.matchAll(/"(?:path|\d+)"\s*"([^"\r\n]+)"/gi)]
  .map(m=>m[1].replaceAll('\\\\','\\'));
}
async function steamRoots(){
 if(process.platform!=='win32')return [];
 const roots=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>path.join(p,'Steam'));
 const reg=path.join(process.env.SystemRoot,'System32','reg.exe');
 const steam=await new Promise(resolve=>execFile(reg,['query','HKCU\\Software\\Valve\\Steam','/v','SteamPath'],
  {timeout:2500,windowsHide:true},(error,out)=>resolve(!error&&out.match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim())));
 if(steam)roots.push(steam);
 return roots;
}
function local(p){
 return !!p&&path.isAbsolute(p)&&!/^[/\\]{2}/.test(p)&&
  (process.platform!=='win32'||/^[a-z]:[/\\]/i.test(p))&&!p.split(/[/\\]/).includes('..');
}
async function discover({steam=[],folders=[],clients=[],bases={}}){
 const results=[],seen=new Set(),roots=new Set(steam.filter(local));
 for(const root of [...roots]){
  const file=path.join(root,'steamapps','libraryfolders.vdf');
  try{
   const stat=await fs.lstat(file);
   if(stat.isFile()&&stat.size<2097152)
    for(const p of libraries(await fs.readFile(file,'utf8')).filter(local))roots.add(p);
  }catch{} // Steam may be absent or a library offline.
 }
 async function entries(dir){
  try{
   if(local(dir)&&(await fs.lstat(dir)).isDirectory())return await fs.readdir(dir,{withFileTypes:true});
  }catch{}
  return [];
 }
 async function inspect(dir,clientsOnly=false){
  for(const item of await entries(dir)){
   if(!item.isFile())continue;
   const name=item.name.toLowerCase();
   for(const g of games){
    const client=g.community==='Plutonium'&&name==='plutonium.exe'||g.community==='AlterWare'&&name==='alterware-launcher.exe';
    if(!client&&(clientsOnly||!g.executables.some(n=>n.toLowerCase()===name)))continue;
    const file=await fs.realpath(path.join(dir,item.name)).catch(()=>null);
    if(!local(file))continue;
    const key=g.id+'|'+file;
    if(!seen.has(key)){seen.add(key);results.push({id:g.id,client,file});}
   }
  }
 }
 async function children(parent){
  for(const item of await entries(parent))if(item.isDirectory())await inspect(path.join(parent,item.name));
 }
 for(const root of roots)await children(path.join(root,'steamapps','common'));
 for(const folder of folders.filter(local)){
  await inspect(folder);await children(folder);await children(path.join(folder,'steamapps','common'));
 }
 for(const dir of [...clients,...Object.values(bases).map(p=>path.dirname(p))].filter(local))await inspect(dir,true);
 return results.filter(r=>!r.client||games.find(g=>g.id===r.id).community!=='AlterWare'||
  [bases[r.id],...results.filter(x=>!x.client&&x.id===r.id).map(x=>x.file)].some(p=>p&&path.dirname(p)===path.dirname(r.file)));
}
module.exports={discover,steamRoots,libraries};

'use strict';
// Trusted-source updater for a regular Git checkout. Network fetches never
// install anything themselves; only a controlled pre-launch can fast-forward.
const fs=require('node:fs');
const path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const PACKAGE='cod-games-launcher';
const REF='refs/rally/update-candidate';
const HEX=/^[a-f0-9]{40,64}$/;
const BRANCH=/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
const versionParts=v=>{
 const match=typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v);
 if(!match)return null;const parts=match.slice(1).map(Number);
 return parts.every(Number.isSafeInteger)?parts:null;
};
function newer(a,b){const x=versionParts(a),y=versionParts(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
function validOrigin(value,allowLocal=false){
 if(allowLocal&&typeof value==='string'&&path.isAbsolute(value))return value;
 try{
   const u=new URL(value);
   if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname||!/^\/[A-Za-z0-9._/-]+$/.test(u.pathname)||u.pathname==='/'||u.pathname.includes('/../'))return null;
   return u.href;
 }catch{return null;}
}
class UpdateManager {
 constructor({root=path.resolve(__dirname,'..'),allowLocal=false,install=installDependencies,logger=console.log,gitPath='git',fetchTimeout=20000}={}){
  this.root=path.resolve(root);this.dir=path.join(this.root,'.rally-updates');this.configPath=path.join(this.dir,'preferences.json');
  this.allowLocal=allowLocal;this.install=install;this.log=logger;this.gitPath=gitPath;this.fetchTimeout=fetchTimeout;
  this.pending=null;
 }
 current(){try{return JSON.parse(fs.readFileSync(path.join(this.root,'package.json'),'utf8')).version||'unknown';}catch{return 'unknown';}}
 read(){try{const d=JSON.parse(fs.readFileSync(this.configPath,'utf8'));return d&&typeof d==='object'&&!Array.isArray(d)?d:{};}catch{return {};}}
 write(d){
  fs.mkdirSync(this.dir,{recursive:true});
  const tmp=this.configPath+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(d,null,2)+'\n',{mode:0o600});fs.renameSync(tmp,this.configPath);
 }
 async git(args,timeout=8000) {
  try {
   const {stdout}=await exec(this.gitPath,['-c','core.hooksPath='+path.join(this.dir,'disabled-hooks'),'-c','protocol.ext.allow=never','-c','protocol.file.allow='+(this.allowLocal?'always':'never'),...args],{
    cwd:this.root,windowsHide:true,timeout,maxBuffer:1024*1024,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',GIT_OPTIONAL_LOCKS:'0'}
   });
   return stdout.trim();
  }catch(err){
    const msg=new Error(err.code==='ENOENT'?'Git is not installed or is not on PATH. Install Git for Windows and reopen the launcher.':`Git operation failed (${args[0]}). Check repository access, network connectivity and local changes.`);
    msg.code=err.code;msg.killed=err.killed;throw msg;
  }
 }
 async inspect(){
   const version=this.current();
   let top,branch,raw;
   try{top=await this.git(['rev-parse','--show-toplevel']);}
   catch(err){return {version,state:err.code==='ENOENT'?'no_git':'not_checkout',message:err.code==='ENOENT'?err.message:'This ZIP installation is not a Git checkout. Clone the trusted repository once to enable live updates.'};}
   try{
     const a=fs.realpathSync(top),b=fs.realpathSync(this.root);
     if((process.platform==='win32'?a.toLowerCase():a)!==(process.platform==='win32'?b.toLowerCase():b))return {version,state:'not_checkout',message:'The launcher folder must be the root of its own Git checkout.'};
     branch=await this.git(['branch','--show-current']);
     if(!BRANCH.test(branch)||branch.includes('..'))return {version,state:'invalid_branch',message:'Switch to a named release branch before configuring updates.'};
     raw=await this.git(['remote','get-url','origin']);
   }catch{return {version,state:'no_origin',message:'No origin remote is configured. Set the trusted repository as origin first.'};}
   const origin=validOrigin(raw,this.allowLocal);
   if(!origin)return {version,branch,state:'invalid_origin',message:'Origin must be an HTTPS Git repository URL without embedded credentials or tokens.'};
   const cfg=this.read(),trusted=cfg.origin===origin&&cfg.branch===branch;
   return {version,branch,origin,trusted,auto:trusted&&cfg.auto===true,scheduled:trusted&&HEX.test(cfg.scheduled||'')?cfg.scheduled:null,
     state:trusted?'ready':'untrusted',message:trusted?'Trusted update source configured.':'Review and trust this repository before checking for updates.'};
 }
 async status(){
   const info=await this.inspect(),cfg=this.read();
   if(info.trusted&&cfg.last&&cfg.last.origin===info.origin&&cfg.last.branch===info.branch&&cfg.last.version===info.version){
     const last=cfg.last;
     return {...info,state:last.state,message:last.message,latestVersion:last.latestVersion||null,commit:last.commit||null,checkedAt:last.checkedAt||null,
       canSchedule:last.state==='available'&&HEX.test(last.commit||'')&&last.commit!==info.scheduled};
   }
   return {...info,canSchedule:false};
 }
 async trust(expectedOrigin,expectedBranch){
   const info=await this.inspect();
   if(!info.origin||info.origin!==expectedOrigin||info.branch!==expectedBranch)throw Error('The Git source changed. Review the repository again.');
   const existing=this.read();
   this.write({...existing,origin:info.origin,branch:info.branch,auto:false,scheduled:null,last:null});
   return this.status();
 }
 async setAuto(value){
   if(typeof value!=='boolean')throw Error('Invalid update setting.');
   const info=await this.inspect();
   if(!info.trusted)throw Error('Trust the configured Git repository first.');
   this.write({...this.read(),auto:value});return this.status();
 }
 async schedule(){
   const info=await this.status();
   if(!info.trusted||!info.canSchedule)throw Error('Check for a newer build first.');
   this.write({...this.read(),scheduled:info.commit});
   return this.status();
 }
 async unschedule(){this.write({...this.read(),scheduled:null});return this.status();}
 async clean(){
   return (await this.git(['status','--porcelain=v1','--untracked-files=normal']))==='';
 }
 remember(info,state,message,extra={}){
   const last={origin:info.origin,branch:info.branch,version:info.version,state,message,checkedAt:new Date().toISOString(),...extra};
   // Do not overwrite preferences if the user changed them while Git was busy.
   const cfg=this.read();if(cfg.origin===info.origin&&cfg.branch===info.branch)this.write({...cfg,last});
   return {...info,...last,scheduled:cfg.scheduled||null,auto:cfg.auto===true,canSchedule:state==='available'&&extra.commit!==cfg.scheduled};
 }
 check(){
   if(!this.pending)this.pending=this._check().finally(()=>{this.pending=null;});
   return this.pending;
 }
 async _check(){
   const info=await this.inspect();
   if(!info.trusted)return info;
   try{
     if(!versionParts(info.version))return this.remember(info,'blocked','Installed build does not have a supported stable version number.');
     // Explicit ref and exact pinned URL: no remote code, submodules or tag updates here.
     await this.git(['fetch','--no-tags','--no-recurse-submodules',info.origin,'+refs/heads/'+info.branch+':'+REF],this.fetchTimeout);
     const head=await this.git(['rev-parse','HEAD']),candidate=await this.git(['rev-parse',REF]);
     if(!HEX.test(head)||!HEX.test(candidate))throw Error('Invalid Git commit identifier.');
     if(head===candidate)return this.remember(info,'current','You are on the latest build.',{latestVersion:info.version});
     let manifest;
     try{manifest=JSON.parse(await this.git(['show',candidate+':package.json']));}catch{return this.remember(info,'blocked','The remote branch does not contain a valid Rally build.');}
     if(manifest.name!==PACKAGE||!versionParts(manifest.version))return this.remember(info,'blocked','Remote project name or version is invalid.');
     try{await this.git(['merge-base','--is-ancestor',head,candidate]);}
     catch{return this.remember(info,'blocked','The remote history diverged or the local checkout is ahead. No files were changed.',{latestVersion:manifest.version});}
     if(!newer(manifest.version,info.version))return this.remember(info,'blocked','Remote commits exist, but no newer stable version has been published.',{latestVersion:manifest.version});
     if(!await this.clean())return this.remember(info,'dirty','Local changes or untracked files prevent automatic updates. Commit or move them before retrying.',{latestVersion:manifest.version});
     const names=(await this.git(['ls-tree','-r','--name-only',candidate])).split('\n');
     if(names.some(n=>/^(?:\.rally-updates(?:\/|$)|node_modules(?:\/|$)|launcher\.sqlite(?:[^/]*$)|installations\.json$|\.env(?:\.|$))/i.test(n)))return this.remember(info,'blocked','The candidate contains local data or update-state paths. Update refused.');
     return this.remember(info,'available','Version '+manifest.version+' is available.',{latestVersion:manifest.version,commit:candidate,head});
   }catch(e){return this.remember(info,'error',e.killed?'Update check timed out. You can still use the installed build.':e.message);}
 }
 async apply(candidate){
   const info=await this.inspect(),cfg=this.read();
   if(!info.trusted||candidate===null||candidate.state!=='available'||cfg.origin!==candidate.origin||cfg.branch!==candidate.branch||!HEX.test(candidate.commit)||!HEX.test(candidate.head))throw Error('No verified update is ready.');
   if(cfg.auto!==true&&cfg.scheduled!==candidate.commit)throw Error('The selected update changed. Check and approve it again.');
   if(!await this.clean())throw Error('Local changes prevent the update.');
   if(await this.git(['rev-parse','HEAD'])!==candidate.head||await this.git(['rev-parse',REF])!==candidate.commit)throw Error('Git state changed after the update check.');
   await this.git(['merge-base','--is-ancestor',candidate.head,candidate.commit]);
   const old=JSON.parse(await this.git(['show',candidate.head+':package.json'])),next=JSON.parse(await this.git(['show',candidate.commit+':package.json']));
   if(next.name!==PACKAGE||!newer(next.version,old.version))throw Error('The candidate is not a newer Rally build.');
   const fields=['dependencies','devDependencies','optionalDependencies','peerDependencies','engines'];
   const manifestChanged=fields.some(k=>JSON.stringify(old[k])!==JSON.stringify(next[k]));
   const changed=(await this.git(['diff','--name-only',candidate.head,candidate.commit])).split('\n');
   const installNeeded=manifestChanged||changed.includes('package-lock.json')||changed.includes('npm-shrinkwrap.json')||!fs.existsSync(path.join(this.root,'node_modules','electron','cli.js'));
   // Persist a repair marker before advancing HEAD. A failed install must not
   // silently boot mismatched dependencies on this or a subsequent launch.
   this.write({...cfg,repair:installNeeded?candidate.commit:null});
   try{await this.git(['merge','--ff-only','--no-overwrite-ignore',candidate.commit],15000);}
   catch(e){this.write({...this.read(),repair:null});throw e;}
   this.write({...this.read(),scheduled:null,last:null});
   if(installNeeded)await this.repairDependencies();
   const updated=await this.inspect();
   return this.remember(updated,'current','Updated to version '+updated.version+'.',{latestVersion:updated.version});
 }
 async repairDependencies(){
   const cfg=this.read();if(!HEX.test(cfg.repair||''))return;
   const head=await this.git(['rev-parse','HEAD']);
   if(head!==cfg.repair){this.write({...cfg,repair:null});return;}
   this.log('Installing dependencies for the updated build…');
   await this.install(this.root);
   this.write({...this.read(),repair:null});
 }
 async beforeLaunch({canApply=async()=>true}={}){
   await this.repairDependencies();
   const info=await this.inspect();if(!info.trusted)return info;
   this.log('Checking for Rally updates…');
   const result=await this.check(),cfg=this.read();
   if(result.state!=='available')return result;
   if(!cfg.auto&&cfg.scheduled!==result.commit){
     if(cfg.scheduled){this.write({...cfg,scheduled:null});this.log('The queued commit was superseded. Review the new version in Updates.');}
     return result;
   }
   if(!await canApply()){
     this.log('A local coordinator is still running. Close it and restart Rally to install the update.');
     return result;
   }
   this.log('Updating Rally '+result.version+' → '+result.latestVersion+'…');
   return this.apply(result);
 }
}
async function installDependencies(root){
 const npm=process.env.npm_execpath;
 if(!npm||!fs.existsSync(npm))throw Error('Dependency installation needs npm. Run npm run desktop from the project folder to retry.');
 // Only a committed lockfile is authoritative; ignore a locally generated
 // package-lock from the original ZIP install.
 let lock=false;
 try{const {stdout}=await exec('git',['ls-files','--','package-lock.json','npm-shrinkwrap.json'],{cwd:root,windowsHide:true,timeout:8000});lock=stdout.trim().length>0;}catch{}
 const args=lock?['ci','--no-audit','--no-fund']:['install','--no-package-lock','--no-audit','--no-fund'];
 await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[npm,...args],{cwd:root,stdio:'inherit',shell:false,windowsHide:true});
  child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Dependency installation failed. Run npm install and restart; the launcher has not started with mismatched dependencies.')));
 });
}
module.exports={UpdateManager,validOrigin,newer,installDependencies};

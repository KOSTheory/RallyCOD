'use strict';
// This process remains outside Electron, so source/dependencies are changed
// only BEFORE the desktop loads. It also holds an install-wide launch lock.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {UpdateManager,installDependencies}=require('./git-updater.cjs');
const {ensureElectron}=require('./electron-preflight.cjs');
const {probe}=require('../desktop/local-coordinator.cjs');
const root=path.resolve(__dirname,'..');
const manager=new UpdateManager({root});
const lock=path.join(manager.dir,'launch.lock');
function acquire(){
 fs.mkdirSync(manager.dir,{recursive:true});
 // If a process created a lock but has not written its PID yet, refuse.
 for(let i=0;i<2;i++){
  try{
   const fd=fs.openSync(lock,'wx');fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
   return ()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}catch{}};
  }catch(e){
   if(e.code!=='EEXIST')throw e;
   let pid;try{pid=Number(fs.readFileSync(lock,'utf8'));}catch{}
   if(!Number.isInteger(pid)||pid<=0)throw Error('Another launcher is starting, or its launch lock needs attention.');
   try{process.kill(pid,0);throw Error('Rally is already running from this folder. Close it before launching again.');}
   catch(error){if(error.code!=='ESRCH')throw error;}
   fs.unlinkSync(lock);
  }
 }
 throw Error('Could not acquire the launcher lock.');
}
async function start(){
 const release=acquire();
 try{
  try{
   const result=await manager.beforeLaunch({canApply:async()=>await probe(4317)==='unavailable'});
   if(result?.state==='error'||result?.state==='dirty'||result?.state==='blocked')console.log('Update: '+result.message);
  }catch(e){
   console.error('Update: '+e.message);
   if(manager.read().repair)throw Error('Update dependencies still need repair. Run npm run desktop again after resolving the npm error.');
   console.error('Continuing with the installed build.');
  }
  const cli=await ensureElectron(root,{install:installDependencies});
  console.log('Launching Rally. Electron may download its executable on the first launch…');
  const code=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[cli,'.'],{cwd:root,stdio:'inherit',shell:false,windowsHide:false});
   child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??(signal?1:0)));
  });
  if(code!==0)console.error('Rally did not start or exited with an error. If Electron could not download its executable, verify network access and retry. See the README for installation troubleshooting.');
  process.exitCode=code;
 }finally{release();}
}
start().catch(e=>{console.error('Rally: '+e.message);process.exitCode=1;});

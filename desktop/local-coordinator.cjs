// Starts only the bundled coordinator on loopback, using the Node runtime that
// launched npm. The desktop never opens a public listening interface.
const {fork}=require('node:child_process');
const http=require('node:http');
const path=require('node:path');
const SERVICE='rally-coordinator';
const PROTOCOL=1;

function probe(port) {
 return new Promise(resolve=>{
   let settled=false;
   const done=result=>{if(!settled){settled=true;resolve(result);}};
   const req=http.get({host:'127.0.0.1',port,path:'/health',timeout:800},res=>{
     let body='';
     res.setEncoding('utf8');
     res.on('data',chunk=>{body+=chunk;if(body.length>2048){done('occupied');req.destroy();}});
     res.on('end',()=>{
       try{
         const info=JSON.parse(body);
         done(res.statusCode===200&&info.service===SERVICE&&info.protocol===PROTOCOL&&info.ready===true?'ready':'occupied');
       }catch{done('occupied');}
     });
     res.on('error',()=>done('occupied'));
   });
   req.on('timeout',()=>{done('unavailable');req.destroy();});
   req.on('error',()=>done('unavailable'));
 });
}

class LocalCoordinator {
 constructor({projectDir=path.join(__dirname,'..'),dbPath=path.join(projectDir,'launcher.sqlite'),nodePath=process.env.npm_node_execpath||'node',port=4317,timeoutMs=9000}={}){
   this.projectDir=projectDir;this.dbPath=dbPath;this.nodePath=nodePath;this.port=port;this.timeoutMs=timeoutMs;
   this.child=null;this.pending=null;this.stopping=false;
 }
 ensure(){
   if(this.stopping)return Promise.reject(Error('The desktop is closing.'));
   if(!this.pending)this.pending=this._ensure().finally(()=>{this.pending=null;});
   return this.pending;
 }
 async _ensure(){
   const state=await probe(this.port);
   if(this.stopping)throw Error('The desktop is closing.');
   if(state==='ready')return {url:'ws://127.0.0.1:'+this.port+'/ws',reused:!this.child};
   if(state==='occupied')throw Error('Port '+this.port+' is being used by another service or an older Rally coordinator. Close the old coordinator and select Connect again.');
   if(this.child)await this.stopOwned();
   if(this.stopping)throw Error('The desktop is closing.');
   return new Promise((resolve,reject)=>{
     let stderr='',settled=false;
     const child=fork(path.join(this.projectDir,'src','server.mjs'),[],{
       cwd:this.projectDir,execPath:this.nodePath,execArgv:[],windowsHide:true,
       stdio:['ignore','ignore','pipe','ipc'],
       env:{...process.env,LAUNCHER_HOST:'127.0.0.1',LAUNCHER_PORT:String(this.port),LAUNCHER_DB:this.dbPath,LAUNCHER_MANAGED:'1'}
     });
     this.child=child;
     child.stderr?.setEncoding('utf8');
     child.stderr?.on('data',s=>{stderr=(stderr+s).slice(-2500);});
     const describe=(fallback)=>{
       if(/EADDRINUSE/i.test(stderr))return 'Port '+this.port+' is already in use. Close the old coordinator and try again.';
       if(/node:sqlite|ERR_UNKNOWN_BUILTIN_MODULE|Node\.js 24/i.test(stderr))return 'The coordinator needs Node.js 24 or later. Update Node.js, then run npm run desktop again.';
       if(/MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND/i.test(stderr))return 'Coordinator dependencies are missing. Run npm install in the project folder, then try again.';
       if(/SQLITE|database is locked|EACCES|EPERM/i.test(stderr))return 'The coordinator could not open its database. Check folder permissions and whether another copy is running.';
       return fallback+(stderr?' Details: '+stderr.trim().split(/\r?\n/).slice(0,3).join(' ').slice(0,350):'');
     };
     const finish=(err,result)=>{
       if(settled)return;settled=true;clearTimeout(timer);
       if(err){if(this.child===child)this.stopOwned();reject(err);}else resolve(result);
     };
     const timer=setTimeout(()=>finish(Error(describe('The local coordinator did not become ready in time.'))),this.timeoutMs);
     child.on('error',error=>finish(Error(error.code==='ENOENT'?'Node.js was not found. Install Node.js 24 or later and run npm run desktop from the project folder.':describe(error.message))));
     child.on('exit',(code,signal)=>{
       if(this.child===child)this.child=null;
       finish(Error(describe('The local coordinator stopped before it was ready ('+(code??signal??'unknown')+').')));
     });
     child.on('message',async msg=>{
       if(msg?.type!=='rally-ready'||msg.port!==this.port||settled)return;
       const health=await probe(this.port);
       if(this.stopping){finish(Error('The desktop is closing.'));return;}
       if(health==='ready')finish(null,{url:'ws://127.0.0.1:'+this.port+'/ws',reused:false});
       else finish(Error('The coordinator started but did not respond to its health check. Try Connect again.'));
     });
   });
 }
 stopOwned(){
   const child=this.child;this.child=null;
   if(!child)return Promise.resolve();
   return new Promise(resolve=>{
     let done=false;
     const finish=()=>{if(done)return;done=true;clearTimeout(timer);resolve();};
     const timer=setTimeout(()=>{try{child.kill();}catch{}finish();},2000);
     if(child.exitCode!==null||child.signalCode!==null){finish();return;}
     child.once('exit',finish);
     try{if(child.connected)child.disconnect();else child.kill();}catch{try{child.kill();}catch{}}
   });
 }
 close(){this.stopping=true;return this.stopOwned();}
}
module.exports={LocalCoordinator,probe};

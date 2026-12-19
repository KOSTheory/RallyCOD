import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCoordinator} from '../src/server.mjs';
const require=createRequire(import.meta.url);
const {LocalCoordinator,probe}=require('../desktop/local-coordinator.cjs');
const Faye=require('faye-websocket');
const projectDir=fileURLToPath(new URL('..',import.meta.url));
const listen=(server,port=0)=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address().port));});
const close=server=>new Promise(resolve=>server.close(resolve));
async function freePort(){const server=createServer();const port=await listen(server);await close(server);return port;}
function login(url,payload,origin){
 return new Promise((resolve,reject)=>{
   const ws=new Faye.Client(url,[],{headers:{Origin:origin}});
   const timer=setTimeout(()=>{ws.close();reject(Error('WebSocket login timed out'));},3000);
   let hello;
   ws.on('open',()=>ws.send(JSON.stringify({type:'hello',...payload})));
   ws.on('message',e=>{
     const m=JSON.parse(e.data);
     if(m.type==='hello')hello=m;
     if(m.type==='error'){clearTimeout(timer);ws.close();reject(Error(m.message));}
     if(m.type==='state'){clearTimeout(timer);ws.close();resolve({hello,profile:m.profile});}
   });
   ws.on('error',e=>{clearTimeout(timer);ws.close();reject(Error(e.message||'WebSocket error'));});
 });
}
test('desktop starts coordinator automatically, accepts a file-origin login and retains identity on restart',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'rally-auto-'));const port=await freePort();
 const opts={projectDir,dbPath:join(dir,'launcher.sqlite'),nodePath:process.execPath,port};
 let a=new LocalCoordinator(opts),b;
 try{
   assert.equal(await probe(port),'unavailable');
   const first=a.ensure(),second=a.ensure();assert.equal(first,second,'concurrent startup should share a promise');
   const ready=await first;
   assert.equal(await probe(port),'ready');
   assert.equal(ready.reused,false);
   assert.equal(ready.url,'ws://127.0.0.1:'+port+'/ws');
   assert.equal(a.child.connected,true);
   const {hello,profile}=await login(ready.url,{name:'ExamplePlayer'},'file://');
   assert.equal(profile.name,'ExamplePlayer');assert.match(hello.token,/^[0-9a-f]{64}$/);
   await a.close();assert.equal(await probe(port),'unavailable');
   b=new LocalCoordinator(opts);const again=await b.ensure();
   const resumed=await login(again.url,{token:hello.token},'null');
   assert.equal(resumed.profile.id,profile.id);assert.equal(resumed.profile.name,'ExamplePlayer');
 }finally{await a.close();await b?.close();rmSync(dir,{recursive:true,force:true});}
});
test('desktop reuses a compatible running coordinator and does not shut it down',{timeout:10000},async()=>{
 const external=createCoordinator({dbPath:':memory:',port:0});
 const {port}=await external.listen();
 const managed=new LocalCoordinator({projectDir,port,nodePath:process.execPath});
 try{
   const info=await managed.ensure();
   assert.equal(info.reused,true);assert.equal(managed.child,null);
   await managed.close();assert.equal(await probe(port),'ready');
 }finally{await managed.close();await external.close();}
});
test('desktop reports occupied port without terminating unrelated service',{timeout:10000},async()=>{
 const other=createServer((_req,res)=>res.end('other service'));
 const port=await listen(other);
 const managed=new LocalCoordinator({projectDir,port,nodePath:process.execPath});
 try{
   await assert.rejects(managed.ensure(),/being used by another service/);
   assert.equal(managed.child,null);
   assert.equal(await probe(port),'occupied');
 }finally{await managed.close();await close(other);}
});
test('desktop reports missing Node runtime with actionable message',{timeout:10000},async()=>{
 const port=await freePort();
 const managed=new LocalCoordinator({projectDir,port,nodePath:join(projectDir,'nonexistent-node')});
 try{await assert.rejects(managed.ensure(),/Node.js was not found/);}
 finally{await managed.close();}
});

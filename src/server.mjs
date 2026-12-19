import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {Store} from './store.mjs';
import {Coordinator} from './coordinator.mjs';
const require=createRequire(import.meta.url);
const WS=require('faye-websocket');
const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/games.json':'games.json'};
const mime={'html':'text/html; charset=utf-8','js':'application/javascript; charset=utf-8','css':'text/css; charset=utf-8','json':'application/json; charset=utf-8'};
export function createCoordinator({dbPath='launcher.sqlite',host='127.0.0.1',port=4317}={}){
  const store=new Store(dbPath), coordinator=new Coordinator(store), clients=new Map(), pending=new Set();
  const send=(ws,data)=>ws.send(JSON.stringify(data));
  const sync=()=>{for(const [ws,id] of clients)send(ws,{type:'state',profile:store.profile(id),lobby:coordinator.snapshot(id)});};
  const server=createServer((req,res)=>{
    if(req.method==='GET'&&req.url==='/health'){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify({service:'rally-coordinator',protocol:1,ready:true}));return;
    }
    const file=files[req.url?.split('?')[0]];
    if(req.method!=='GET'||!file){res.writeHead(404);res.end('Not found');return;}
    res.writeHead(200,{'Content-Type':mime[file.split('.').at(-1)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; connect-src 'self' ws: wss:; style-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'"});
    res.end(readFileSync(new URL('../public/'+file,import.meta.url)));
  });
  server.on('upgrade',(req,socket,head)=>{
    const origin=req.headers.origin;
    if(req.url!=='/ws'||!WS.isWebSocket(req)||!(origin==='null'||origin==='file://'||origin===undefined||origin==='http://'+req.headers.host||origin==='https://'+req.headers.host)||clients.size+pending.size>=64){socket.destroy();return;}
    const ws=new WS(req,socket,head,[],{maxLength:16384,ping:20});
    pending.add(ws);const timer=setTimeout(()=>{if(!clients.has(ws))ws.close();},10000);
    let windowStart=Date.now(),count=0;
    ws.on('message',event=>{
      try {
        if(Date.now()-windowStart>=1000){windowStart=Date.now();count=0;}
        if(++count>20){ws.close();return;}
        if(typeof event.data!=='string'||event.data.length>16384)throw Error('Invalid message.');
        const m=JSON.parse(event.data);
        if(!clients.has(ws)){
          if(m?.type!=='hello')throw Error('Sign in first.');
          let id,token;
          if(m.token){id=store.resume(m.token);if(!id)throw Error('Unknown local profile token. Reset your local profile and try again.');}
          else {
            const name=typeof m.name==='string'?m.name.trim():'';
            if(!name||name.length>40||/[\u0000-\u001f\u007f]/.test(name))throw Error('Enter a display name of 1–40 characters.');
            ({id,token}=store.create(name));
          }
          pending.delete(ws);clients.set(ws,id);clearTimeout(timer);
          send(ws,{type:'hello',id,token});sync();return;
        }
        coordinator.action(clients.get(ws),m);sync();
      }catch(error){send(ws,{type:'error',message:error.message});}
    });
    ws.on('close',()=>{clearTimeout(timer);pending.delete(ws);clients.delete(ws);});
    ws.on('error',()=>{ws.close();});
  });
  return {server,coordinator,store,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>resolve(server.address()));}),close:()=>new Promise(resolve=>{for(const ws of [...clients.keys(),...pending])ws.close();server.close(()=>{store.close();resolve();});})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const app=createCoordinator({dbPath:process.env.LAUNCHER_DB||'launcher.sqlite',host:process.env.LAUNCHER_HOST||'127.0.0.1',port:Number(process.env.LAUNCHER_PORT||4317)});
  let stopping=false;
  const shutdown=async()=>{if(stopping)return;stopping=true;await app.close();process.exit(0);};
  process.on('SIGINT',shutdown);
  process.on('SIGTERM',shutdown);
  // Electron owns only the child it forked. An IPC disconnect also handles an
  // unexpected desktop exit, without leaving a coordinator process behind.
  if(process.env.LAUNCHER_MANAGED==='1'&&process.connected)process.on('disconnect',shutdown);
  const address=await app.listen();console.log('Private coordinator listening on http://'+address.address+':'+address.port);
  if(process.connected)process.send({type:'rally-ready',port:address.port});
}

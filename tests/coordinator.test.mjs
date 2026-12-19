import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {Coordinator} from '../src/coordinator.mjs';
import {endpoint,invitation} from '../src/registry.mjs';
import {createCoordinator} from '../src/server.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

function party(installs=[['cod4','mw2'],['cod4','bo2'],['cod4']]) {
 const store=new Store(':memory:'), c=new Coordinator(store);
 const ids=installs.map((_,i)=>store.create('Player '+i).id);
 c.action(ids[0],{type:'create',installed:installs[0]});
 const code=c.find(ids[0]).code;
 for(let i=1;i<ids.length;i++)c.action(ids[i],{type:'join',code,installed:installs[i]});
 return {store,c,ids,l:c.find(ids[0]),act:(i,type,p={})=>c.action(ids[i],{type,...p})};
}
function runToHandshake(p){
 p.act(0,'start');for(let i=0;i<p.ids.length;i++)p.act(i,'vote',{choice:'cod4'});
 for(let i=0;i<p.ids.length;i++)p.act(i,'vote',{choice:'tdm'});
 for(let i=0;i<p.ids.length;i++)p.act(i,'vote',{choice:'Crash'});
 for(let i=0;i<p.ids.length;i++)p.act(i,'offer',{volunteer:true,ping:i===1?5:20,upload:20});
}
test('majority-confirmed complete loop; XP cannot be awarded twice',()=>{
 const p=party();
 try{
  p.act(0,'start');assert.deepEqual(p.c.snapshot(p.ids[0]).options,['cod4']);
  assert.throws(()=>p.act(1,'vote',{choice:'mw2'}),/available/);
  for(let i=0;i<3;i++)p.act(i,'vote',{choice:'cod4'});
  assert.equal(p.l.phase,'vote_mode');
  for(let i=0;i<3;i++)p.act(i,'vote',{choice:'tdm'});
  for(let i=0;i<3;i++)p.act(i,'vote',{choice:'Crash'});
  p.act(0,'offer',{volunteer:true,ping:50,upload:100});
  p.act(1,'offer',{volunteer:true,ping:20,upload:10});
  p.act(2,'offer',{volunteer:false});
  assert.equal(p.l.hostId,p.ids[1]);
  assert.throws(()=>p.act(0,'session_up',{value:'127.0.0.1:28960'}),/host/);
  assert.throws(()=>p.act(0,'loaded'),/Wait/);
  assert.throws(()=>p.act(1,'session_up',{value:'127.0.0.1:28960; calc'}),/Invalid/);
  p.act(1,'session_up',{value:'192.168.1.10:28960'});
  for(let i=0;i<3;i++)p.act(i,'loaded');
  assert.equal(p.l.phase,'playing');
  assert.throws(()=>p.act(0,'submit',{score:'75 - 60',winnerIds:[p.ids[0]]}),/host/);
  p.act(1,'submit',{score:'75 - 60',winnerIds:[p.ids[1]]});
  p.act(1,'confirm');assert.equal(p.store.profile(p.ids[1]).xp,0);
  assert.throws(()=>p.act(1,'confirm'),/already/);
  p.act(1,'submit',{score:'75 - 61',winnerIds:[p.ids[1]]});assert.equal(p.l.confirmed.length,0);
  p.act(0,'confirm');p.act(2,'confirm');assert.equal(p.l.phase,'complete');
  assert.equal(p.store.profile(p.ids[1]).xp,150);
  assert.equal(p.store.profile(p.ids[0]).xp,100);
  p.store.commit(p.l);assert.equal(p.store.profile(p.ids[1]).xp,150);
  assert.throws(()=>p.act(1,'confirm'),/phase/);
 }finally{p.store.close();}
});
test('lobby gating, disjoint manifests, cancellation',()=>{
 const p=party([['cod4'],['mw2']]);
 try{assert.throws(()=>p.act(1,'start'),/leader/);assert.throws(()=>p.act(0,'start'),/No installed/);assert.equal(p.l.phase,'queue');p.act(1,'manifest',{installed:['cod4']});runToHandshake(p);assert.throws(()=>p.act(1,'leave'),/phase/);p.act(0,'cancel');p.act(1,'leave');assert.equal(p.c.find(p.ids[1]),undefined);assert.equal(p.store.profile(p.ids[0]).xp,0);}finally{p.store.close();}
});
test('host election waits for a volunteer',()=>{
 const p=party([['mw2'],['mw2']]);
 try{p.act(0,'start');for(let i=0;i<2;i++)p.act(i,'vote',{choice:'mw2'});for(let i=0;i<2;i++)p.act(i,'vote',{choice:'sd'});for(let i=0;i<2;i++)p.act(i,'vote',{choice:'Terminal'});p.act(0,'offer',{volunteer:false});p.act(1,'offer',{volunteer:false});assert.equal(p.l.phase,'host_election');p.act(0,'offer',{volunteer:true,ping:25,upload:7});assert.equal(p.l.phase,'handshake');assert.throws(()=>p.act(0,'session_up',{value:'steam://run/1'}),/valid host/);p.act(0,'session_up',{value:'Friend 123'});assert.equal(p.l.connection.strategy,'manual');}finally{p.store.close();}
});
test('strict endpoint / invitation validation',()=>{
 assert.equal(endpoint('192.168.0.1:28960'),'192.168.0.1:28960');
 for(const x of ['127.0.0.1:0','999.1.1.1:1234','https://example.com','/connect 1.2.3.4:5','1.2.3.4:65536','1.2.3.4:55\n','1.2.3.4:5;cmd'])assert.throws(()=>endpoint(x));
 assert.equal(invitation('Friend_1'),'Friend_1');
 for(const x of ['<script>','https://example.com','bob\r\ncmd','a'.repeat(41)])assert.throws(()=>invitation(x));
});
test('SQLite token and progression survive restart',()=>{
 const d=mkdtempSync(join(tmpdir(),'rally-test-')),p=join(d,'test.sqlite');
 try{let s=new Store(p);const {id,token}=s.create('Persist');s.commit({id:'match',game:'cod4',mode:'tdm',map:'Crash',result:{score:'75 - 60',winnerIds:[id]},players:[{id}]});s.close();s=new Store(p);assert.equal(s.resume(token),id);assert.equal(s.resume('a'.repeat(64)),undefined);assert.equal(s.profile(id).xp,150);assert.equal(s.profile(id).history.length,1);s.close();}finally{rmSync(d,{recursive:true,force:true});}
});
function client(url){
 const ws=new WebSocket(url),messages=[],waiters=[];
 const open=new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 ws.onmessage=e=>{const m=JSON.parse(e.data);messages.push(m);for(const w of [...waiters])if(w.predicate(m)){waiters.splice(waiters.indexOf(w),1);w.resolve(m);}};
 return {ws,open,send:m=>ws.send(JSON.stringify(m)),wait:predicate=>{const found=messages.find(predicate);if(found)return Promise.resolve(found);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for WS message')),3000);waiters.push({predicate,resolve:m=>{clearTimeout(timer);resolve(m);}});});}};
}
test('real WebSocket clients share only their own private lobby and can reconnect',{timeout:10000},async()=>{
 const app=createCoordinator({port:0,dbPath:':memory:'});const a=await app.listen();const url='ws://127.0.0.1:'+a.port+'/ws';
 const p=client(url),q=client(url),r=client(url);let reconnect;
 try{
  await Promise.all([p.open,q.open,r.open]);p.send({type:'hello',name:'Alpha'});q.send({type:'hello',name:'Beta'});r.send({type:'hello',name:'Outside'});
  const hello=await p.wait(m=>m.type==='hello');await q.wait(m=>m.type==='hello');await r.wait(m=>m.type==='hello');
  p.send({type:'create',installed:['cod4']});const one=await p.wait(m=>m.type==='state'&&m.lobby?.players.length===1);
  q.send({type:'join',code:one.lobby.code,installed:['cod4']});await p.wait(m=>m.type==='state'&&m.lobby?.players.length===2);
  const outside=await r.wait(m=>m.type==='state');assert.equal(outside.lobby,null);
  p.ws.close();reconnect=client(url);await reconnect.open;reconnect.send({type:'hello',token:hello.token});const resumed=await reconnect.wait(m=>m.type==='state');assert.equal(resumed.lobby.code,one.lobby.code);assert.equal(resumed.profile.id,hello.id);
 }finally{p.ws.close();q.ws.close();r.ws.close();reconnect?.ws.close();await app.close();}
});
test('full handshake and progression over WebSocket transport',{timeout:10000},async()=>{
 const app=createCoordinator({port:0,dbPath:':memory:'});const a=await app.listen();const url='ws://127.0.0.1:'+a.port+'/ws';
 const p=client(url),q=client(url);
 const state=(c,predicate)=>c.wait(m=>m.type==='state'&&m.lobby&&predicate(m.lobby,m.profile));
 try{
  await Promise.all([p.open,q.open]);
  p.send({type:'hello',name:'Alpha'});q.send({type:'hello',name:'Bravo'});
  const hp=await p.wait(m=>m.type==='hello');await q.wait(m=>m.type==='hello');
  p.send({type:'create',installed:['cod4','bo2']});const one=await state(p,l=>l.phase==='queue');
  q.send({type:'join',code:one.lobby.code,installed:['cod4']});await state(p,l=>l.players.length===2);
  p.send({type:'start'});await state(p,l=>l.phase==='vote_game');
  for(const [choice,next] of [['cod4','vote_mode'],['tdm','vote_map'],['Crash','host_election']]){
   p.send({type:'vote',choice});q.send({type:'vote',choice});await state(p,l=>l.phase===next);
  }
  p.send({type:'offer',volunteer:true,ping:10,upload:30});q.send({type:'offer',volunteer:false});
  const elected=await state(p,l=>l.phase==='handshake');assert.equal(elected.lobby.hostId,hp.id);
  p.send({type:'session_up',value:'192.168.1.10:28960'});await state(q,l=>l.connection!==null);
  p.send({type:'loaded'});q.send({type:'loaded'});await state(p,l=>l.phase==='playing');
  p.send({type:'submit',score:'75 - 62',winnerIds:[hp.id]});await state(q,l=>l.phase==='pending_results');
  p.send({type:'confirm'});await state(q,l=>l.confirmed.length===1);
  q.send({type:'confirm'});const winner=await state(p,l=>l.phase==='complete');const other=await state(q,l=>l.phase==='complete');
  assert.equal(winner.profile.xp,150);assert.equal(other.profile.xp,100);
 }finally{p.ws.close();q.ws.close();await app.close();}
});

const adapterCases=[
 {id:'waw',map:'Castle',strategy:'clipboard',value:'192.168.1.50:28960'},
 {id:'aw',map:'Detroit',strategy:'manual',value:'Friend 123'},
 {id:'bo3',map:'Combine',strategy:'manual',value:'Friend 123'},
 {id:'bo2',map:'Raid',strategy:'manual',value:'Friend 123'}
];
for(const g of adapterCases)test(g.id+' registry supports voting, handshake and confirmed results',()=>{
 const p=party([[g.id],[g.id]]);
 try{
  p.act(0,'start');assert.deepEqual(p.c.snapshot(p.ids[0]).options,[g.id]);
  for(let i=0;i<2;i++)p.act(i,'vote',{choice:g.id});
  assert.deepEqual(p.c.snapshot(p.ids[0]).options,['tdm','sd','ffa']);
  for(let i=0;i<2;i++)p.act(i,'vote',{choice:'tdm'});
  assert.ok(p.c.snapshot(p.ids[0]).options.includes(g.map));
  for(let i=0;i<2;i++)p.act(i,'vote',{choice:g.map});
  p.act(0,'offer',{volunteer:true,ping:30,upload:10});p.act(1,'offer',{volunteer:false});
  assert.equal(p.l.phase,'handshake');
  p.act(0,'session_up',{value:g.value});
  assert.deepEqual(p.l.connection,{strategy:g.strategy,value:g.value});
  p.act(0,'loaded');p.act(1,'loaded');assert.equal(p.l.phase,'playing');
  p.act(0,'submit',{score:'75 - 60',winnerIds:[p.ids[0]]});
  p.act(0,'confirm');p.act(1,'confirm');assert.equal(p.l.phase,'complete');
  assert.equal(p.store.profile(p.ids[0]).xp,150);
  assert.equal(p.store.profile(p.ids[1]).history[0].game,g.id);
 }finally{p.store.close();}
});
test('mixed installed manifests include only common expanded titles',()=>{
 const p=party([['bo2','waw','aw','bo3'],['bo3','waw'],['aw','waw','cod4']]);
 try{p.act(0,'start');assert.deepEqual(p.c.snapshot(p.ids[0]).options,['waw']);assert.throws(()=>p.act(1,'vote',{choice:'aw'}),/available/);}
 finally{p.store.close();}
});

test('one-player practice session completes without saving results or awarding XP',()=>{
 const store=new Store(':memory:'),c=new Coordinator(store),{id}=store.create('Practice'),other=store.create('Other').id;
 const act=(type,p={})=>c.action(id,{type,...p});
 try{
  assert.throws(()=>act('create_test',{installed:[]}),/Configure/);
  act('create_test',{installed:['bo2','waw']});
  const l=c.find(id);assert.equal(l.test,true);assert.equal(l.phase,'vote_game');
  assert.throws(()=>c.action(other,{type:'join',code:l.code,installed:['waw']}),/Lobby not found/);
  act('vote',{choice:'waw'});act('vote',{choice:'tdm'});act('vote',{choice:'Castle'});
  assert.equal(l.phase,'host_election');
  act('offer',{volunteer:true,ping:0,upload:0});assert.equal(l.hostId,id);
  assert.throws(()=>act('loaded'),/Wait/);
  // Practice session must ignore a supplied endpoint and never dispatch it.
  act('session_up',{value:'8.8.8.8:1234'});
  assert.deepEqual(l.connection,{strategy:'test',value:'Solo practice'});
  act('loaded');assert.equal(l.phase,'playing');
  act('submit',{score:'75 - 60',winnerIds:[id]});assert.equal(l.phase,'pending_results');
  act('confirm');assert.equal(l.phase,'complete');
  assert.equal(store.profile(id).xp,0);assert.equal(store.profile(id).matches,0);assert.deepEqual(store.profile(id).history,[]);
  // Defence in depth: a direct Store call must still ignore test sessions.
  store.commit(l);assert.equal(store.profile(id).xp,0);
  act('leave');assert.equal(c.find(id),undefined);
 }finally{store.close();}
});
test('solo conversion is allowed only for the owner of a one-player waiting lobby',()=>{
 const store=new Store(':memory:'),c=new Coordinator(store),{id}=store.create('Leader'),other=store.create('Friend').id;
 try{
  c.action(id,{type:'create',installed:['bo2'],test:true});
  const l=c.find(id);assert.equal(l.test,false,'Normal create must ignore caller-supplied test flag');
  assert.throws(()=>c.action(id,{type:'start'}),/At least two/);
  c.action(other,{type:'join',code:l.code,installed:['bo2']});
  assert.throws(()=>c.action(other,{type:'start_solo'}),/leader/);
  assert.throws(()=>c.action(id,{type:'start_solo'}),/exactly one/);
  c.action(other,{type:'leave'});
  c.action(id,{type:'start_solo'});assert.equal(l.test,true);assert.equal(l.phase,'vote_game');
  assert.throws(()=>c.action(other,{type:'join',code:l.code,installed:['bo2']}),/Lobby not found/);
  c.action(id,{type:'cancel'});c.action(id,{type:'leave'});
  assert.equal(store.profile(id).xp,0);
 }finally{store.close();}
});
test('one WebSocket client can execute the entire solo practice flow',{timeout:10000},async()=>{
 const app=createCoordinator({port:0,dbPath:':memory:'});const {port}=await app.listen();const c=client('ws://127.0.0.1:'+port+'/ws');
 const phase=phase=>c.wait(m=>m.type==='state'&&m.lobby?.phase===phase);
 try{
   await c.open;c.send({type:'hello',name:'Practice'});
   const hello=await c.wait(m=>m.type==='hello');
   c.send({type:'create_test',installed:['bo3']});assert.equal((await phase('vote_game')).lobby.test,true);
   c.send({type:'vote',choice:'bo3'});await phase('vote_mode');
   c.send({type:'vote',choice:'tdm'});await phase('vote_map');
   c.send({type:'vote',choice:'Combine'});await phase('host_election');
   c.send({type:'offer',volunteer:true,ping:0,upload:0});await phase('handshake');
   c.send({type:'session_up'});
   await c.wait(m=>m.type==='state'&&m.lobby?.connection?.strategy==='test');
   c.send({type:'loaded'});await phase('playing');
   c.send({type:'submit',score:'75 - 60',winnerIds:[hello.id]});await phase('pending_results');
   c.send({type:'confirm'});const completed=await phase('complete');
   assert.equal(completed.profile.xp,0);assert.equal(completed.profile.matches,0);
 }finally{c.ws.close();await app.close();}
});

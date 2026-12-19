import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {games} from '../src/registry.mjs';
const require=createRequire(import.meta.url);
const {matchPlan,launchPlannedMatch,singleMatchCommand}=require('../desktop/match-launch.cjs');

test('WaW launches without startup arguments for both practice and party hosts, retaining known console codes',()=>{
 for(const solo of [true,false]){
  assert.deepEqual(matchPlan('waw','tdm','Castle',solo).args,[]);
  assert.equal(matchPlan('waw','tdm','Castle',solo).strategy,'console-after-menu');
  assert.deepEqual(matchPlan('waw','tdm','Castle',solo).commands,['/g_gametype tdm','/map mp_castle']);
  assert.equal(singleMatchCommand(matchPlan('waw','tdm','Castle',solo),0),'/g_gametype tdm');
  assert.equal(singleMatchCommand(matchPlan('waw','tdm','Castle',solo),1),'/map mp_castle');
 }
 assert.deepEqual(matchPlan('waw','sd','Upheaval',true).commands,['/g_gametype sd','/map mp_suburban']);
 assert.deepEqual(matchPlan('waw','ffa','Dome',true).commands,['/g_gametype dm','/map mp_dome']);
});
test('CoD 4 TDM uses war and a party host can request a listen match, not a dedicated server',()=>{
 assert.deepEqual(matchPlan('cod4','tdm','Crash',false).args,
   ['+set','dedicated','0','+set','net_ip','localhost','+set','g_gametype','war','+map','mp_crash']);
});
test('every registered classic vote option has a valid local mapping; later games stay manual',()=>{
 for(const g of games)for(const mode of g.modes)for(const map of mode.maps){
  const p=matchPlan(g.id,mode.id,map,true);
  assert.equal(p.mode,mode.name);assert.equal(p.map,map);
  if(g.id==='cod4'){
   assert.equal(p.strategy,'classic');assert.match(p.args.at(-1),/^mp_[a-z0-9_]+$/);
   assert.equal(p.commands.length,2);
  }else if(g.id==='waw'){
   assert.equal(p.strategy,'console-after-menu');assert.deepEqual(p.args,[]);assert.equal(p.commands.length,2);assert.equal('combinedCommand' in p,false);assert.ok(p.commands.every(command=>!/[;\r\n]/.test(command)));
  }else{
   assert.equal(p.strategy,'manual');
   assert.deepEqual(p.args,[]);assert.deepEqual(p.commands,[]);
   assert.ok(p.menu);
  }
 }
});
test('untrusted names, commands, unknown titles and wrong mode/map combinations cannot become launch arguments',()=>{
 for(const args of [
  ['waw','tdm','Castle; quit',true],
  ['waw','tdm','mp_castle',true],
  ['waw','tdm +exec','Castle',true],
  ['waw','ffa','Makin',true],
  ['bo2','tdm','Crash',true],
  ['__proto__','tdm','Castle',true],
  ['waw','tdm','Castle','true'],
  ['waw','tdm','Castle',{}],
 ]){
  assert.throws(()=>matchPlan(...args),/Invalid/);
 }
});

test('native WaW launch hands off zero args, then copies only the mode command',async()=>{
 const args=[],copies=[];
 const start=async(...input)=>{args.push(input);return true;};
 const plan=matchPlan('waw','sd','Upheaval',true);
 assert.deepEqual(await launchPlannedMatch(plan,start,text=>copies.push(text)),{status:'menu-first',setupStep:1});
 assert.deepEqual(args,[['waw',[]]]);
 assert.deepEqual(copies,['/g_gametype sd']);
});
test('already-open WaW can stage the same selection; a failed launch does not copy',async()=>{
 const copies=[],plan=matchPlan('waw','ffa','Dome',true);
 assert.deepEqual(await launchPlannedMatch(plan,async()=>false,t=>copies.push(t)),{status:'already-open',setupStep:1});
 assert.deepEqual(copies,['/g_gametype dm']);
 await assert.rejects(launchPlannedMatch(plan,async()=>{throw Error('launch failed');},t=>copies.push(t)),/launch failed/);
 assert.equal(copies.length,1);
});

test('IPC command helper rejects the crashing combined pattern and any multi-line payload',()=>{
 for(const bad of ['/g_gametype tdm; map mp_castle','/g_gametype tdm\n/map mp_castle','/g_gametype tdm\n','/g_gametype tdm\r','/map mp_castle']){
  assert.throws(()=>singleMatchCommand({commands:[bad]},0),/single console command/);
 }
 const p=matchPlan('waw','tdm','Castle',true);
 assert.throws(()=>singleMatchCommand(p,2),/one command/);
 assert.throws(()=>singleMatchCommand(p,'0'),/one command/);
 assert.equal(singleMatchCommand(p,0),'/g_gametype tdm');
 assert.equal(singleMatchCommand(p,1),'/map mp_castle');
});

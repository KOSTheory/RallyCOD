import test from 'node:test';
import assert from 'node:assert/strict';
import {Coordinator} from '../src/coordinator.mjs';
import {sharedClients} from '../src/registry.mjs';
import {providerPlan} from '../desktop/providers.cjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const player=choices=>({installed:['waw'],clients:{waw:choices}});
test('intersection prioritizes community, respects exclusions and treats legacy peers as original',()=>{
 const a=player(['Plutonium','original']),b=player(['Plutonium']),c={installed:['waw']};
 assert.deepEqual(sharedClients({players:[a,b]}),{waw:'Plutonium'});
 assert.deepEqual(sharedClients({players:[a,c]}),{waw:'original'});
 assert.deepEqual(sharedClients({players:[b,c]}),{});
});
test('provider is locked on voting and malformed client data rejected atomically',()=>{
 const c=new Coordinator({profile:id=>({name:id})});
 const m={installed:['waw'],clients:{waw:['Plutonium']}};
 c.action('a',{type:'create',...m});
 assert.throws(()=>c.action('a',{type:'manifest',installed:['waw'],clients:{waw:['AlterWare']}}));
 c.action('b',{type:'join',code:c.find('a').code,...m});
 c.action('a',{type:'start'});
 for(const id of ['a','b'])c.action(id,{type:'vote',choice:'waw'});
 assert.equal(c.snapshot('a').provider,'Plutonium');
 assert.throws(()=>c.action('b',{type:'manifest',installed:[]}));
});
test('launch plans restrict launcher names, location and arguments',t=>{
 const dir=mkdtempSync(join(tmpdir(),'rally-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const base=join(dir,'base.exe'),p=join(dir,'plutonium.exe'),a=join(dir,'alterware-launcher.exe');
 for(const file of [p,a,base])writeFileSync(file,'');
 assert.deepEqual(providerPlan('bo2',base,p).args,[]);
 assert.deepEqual(providerPlan('aw',base,a).args,['s1-mod']);
 assert.throws(()=>providerPlan('waw',base,a));
 assert.throws(()=>providerPlan('aw',join(dir,'other','base.exe'),a));
 assert.throws(()=>providerPlan('bo3',base,p));
});

import {plutoniumState} from '../desktop/game-process.cjs';
test('Plutonium image matching distinguishes launcher, game process and lookalikes',()=>{
 const launcher='"Plutonium-Launcher-Win32.exe","543"';
 assert.equal(plutoniumState(launcher),'launcher');
 assert.equal(plutoniumState(launcher+'\r\n"plutonium-bootstrapper-win32.exe","1"'),'client-process');
 assert.equal(plutoniumState('"plutonium.exe.bak","1"'),'not-running');
});
function party(game='waw',only=false){
 const c=new Coordinator({profile:id=>({name:id})});
 const manifest={installed:[game],clients:{[game]:['Plutonium','original']}};
 c.action('a',{type:'create',...manifest});
 c.action('b',{type:'join',code:c.find('a').code,...manifest,...(only?{clients:{[game]:['Plutonium']}}:{})});
 c.action('a',{type:'start'});
 for(let i=0;i<3;i++){
  const choice=c.snapshot('a').options[0];
  for(const id of ['a','b'])c.action(id,{type:'vote',choice});
 }
 c.action('a',{type:'offer',volunteer:true,ping:1,upload:20});
 c.action('b',{type:'offer',volunteer:false});
 return c;
}
test('host fallback keeps votes and restores WaW endpoint validation',()=>{
 const c=party(),before=c.snapshot('a');
 assert.throws(()=>c.action('b',{type:'fallback'}));
 c.action('a',{type:'fallback'});
 const after=c.snapshot('b');
 assert.equal(after.provider,'original');
 for(const k of ['game','map','mode','hostId'])assert.equal(after[k],before[k]);
 assert.throws(()=>c.action('a',{type:'session_up',value:'Host'}));
 c.action('a',{type:'session_up',value:'192.168.1.10:28960'});
 assert.equal(c.snapshot('b').connection.strategy,'clipboard');
});
test('community-only veto and locked session prevent fallback',()=>{
 assert.throws(()=>party('waw',true).action('a',{type:'fallback'}),/Every player/);
 for(const [id,strategy] of [['waw','friends'],['bo2','invite']]){
  const c=party(id);
  c.action('a',{type:'session_up',value:'Host'});
  assert.deepEqual(c.snapshot('b').connection,{strategy,value:'Host'});
  assert.throws(()=>c.action('a',{type:'fallback'}),/Cannot switch/);
 }
});

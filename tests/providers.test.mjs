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

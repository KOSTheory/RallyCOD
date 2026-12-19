import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../desktop/overlay.js',import.meta.url),'utf8');
test('overlay advances only on explicit copy actions and supports separately recopying the mode',()=>{
 const nodes=new Map(),calls=[];let stateCallback;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
 vm.runInNewContext(source,{document:{getElementById:node},window:{rallyOverlay:{onState:cb=>{stateCallback=cb;},prepare:index=>calls.push(index),join:()=>calls.push('join')}}});
 const base={prepare:true,host:true,game:'WaW',selection:'Team Deathmatch · Castle'};
 stateCallback({...base,setupStep:0});assert.equal(node('prepare').textContent,'Copy mode');assert.equal(node('repeatMode').hidden,true);
 node('prepare').onclick();assert.deepEqual(calls,[0]);
 stateCallback({...base,setupStep:1});assert.equal(node('prepare').textContent,'Mode entered: copy map');
 assert.deepEqual(calls,[0]); // A state change must not trigger copying/execution.
 node('prepare').onclick();assert.deepEqual(calls,[0,1]);
 stateCallback({...base,setupStep:2});assert.equal(node('prepare').textContent,'Copy map again');
 node('repeatMode').onclick();assert.deepEqual(calls,[0,1,0]);
 stateCallback({...base,prepare:false,ready:true});assert.equal(node('setupButtons').hidden,true);assert.equal(node('join').hidden,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {games} from '../src/registry.mjs';
const require=createRequire(import.meta.url);
const {gameProcessState,hasExecutable}=require('../desktop/game-process.cjs');
const waw=games.find(g=>g.id==='waw');
const row=exe=>'"'+exe+'","123","Console","1","100 K"\r\n';
test('tasklist process classification is exact and case-insensitive',()=>{
 assert.ok(hasExecutable(row('CODWAWMP.EXE'),'CoDWaWmp.exe'));
 assert.equal(hasExecutable(row('CoDWaWmp.exe-other.exe'),'CoDWaWmp.exe'),false);
 assert.equal(hasExecutable('INFO: No tasks are running which match the specified criteria.','CoDWaWmp.exe'),false);
});
test('WaW campaign is not mistaken for multiplayer and absence is reported',async()=>{
 const queried=[];
 assert.equal(await gameProcessState(waw,async name=>{queried.push(name);return name==='CoDWaW.exe'?row(name):'';}),'campaign-process');
 assert.deepEqual(queried,['CoDWaWmp.exe','CoDWaW.exe']);
 assert.equal(await gameProcessState(waw,async ()=>''),'not-running');
});
test('MP executable takes priority; all other titles keep their existing executable detection',async()=>{
 const queried=[];
 assert.equal(await gameProcessState(waw,async name=>{queried.push(name);return row(name);}), 'multiplayer-process');
 assert.deepEqual(queried,['CoDWaWmp.exe']);
 const bo2=games.find(g=>g.id==='bo2');
 assert.equal(await gameProcessState(bo2,async ()=>row('t6mp.exe')),'multiplayer-process');
 assert.equal(await gameProcessState(bo2,async ()=>row('CoDWaW.exe')),'not-running');
});

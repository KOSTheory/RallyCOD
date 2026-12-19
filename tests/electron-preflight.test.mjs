import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {inspectElectron,ensureElectron}=require('../scripts/electron-preflight.cjs');
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'rally-electron-')),dir=join(root,'node_modules','electron');
 writeFileSync(join(root,'package.json'),JSON.stringify({devDependencies:{electron:'45.8.2'}}));
 return {root,dir,create(version){mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'package.json'),JSON.stringify({version}));for(const f of ['cli.js','index.js','install.js'])writeFileSync(join(dir,f),'');},close(){rmSync(root,{recursive:true,force:true});}};
}
test('correct Electron package is ready even without a first-run native executable',async()=>{
 const f=fixture();try{f.create('45.8.2');assert.equal(inspectElectron(f.root).ready,true);assert.equal(await ensureElectron(f.root,{install:()=>{throw Error('Should not reinstall');}}),join(f.dir,'cli.js'));}finally{f.close();}
});
test('stale Electron 40 package is repaired before launching',async()=>{
 const f=fixture();try{f.create('40.10.6');assert.equal(inspectElectron(f.root).ready,false);let calls=0;const result=await ensureElectron(f.root,{install:async()=>{calls++;f.create('45.8.2');},log:()=>{}});assert.equal(calls,1);assert.equal(result,join(f.dir,'cli.js'));}finally{f.close();}
});
test('incomplete or missing package refuses startup when repair fails',async()=>{
 const f=fixture();try{assert.equal(inspectElectron(f.root).ready,false);f.create('45.8.2');unlinkSync(join(f.dir,'index.js'));assert.equal(inspectElectron(f.root).ready,false);await assert.rejects(ensureElectron(f.root,{install:async()=>{},log:()=>{}}),/incomplete or outdated/);}finally{f.close();}
});

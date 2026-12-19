import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {UpdateManager,validOrigin,newer}=require('../scripts/git-updater.cjs');
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function commit(cwd,message){git(cwd,'add','-A');git(cwd,'-c','user.name=Rally Test','-c','user.email=tests@example.invalid','commit','-m',message);}
function manifest(folder,version,extra={}){writeFileSync(join(folder,'package.json'),JSON.stringify({name:'cod-games-launcher',version,dependencies:{},...extra})+'\n');}
function fixture(install=async()=>{}){
 const dir=mkdtempSync(join(tmpdir(),'rally-git-')),remote=join(dir,'origin.git'),publisher=join(dir,'publisher'),client=join(dir,'client');
 git(dir,'init','--bare','--initial-branch=main',remote);
 git(dir,'init','--initial-branch=main',publisher);
 manifest(publisher,'0.1.2');
 writeFileSync(join(publisher,'.gitignore'),'.rally-updates/\nlauncher.sqlite*\nnode_modules/\npackage-lock.json\n');
 writeFileSync(join(publisher,'app.txt'),'initial');
 commit(publisher,'Initial release');git(publisher,'remote','add','origin',remote);git(publisher,'push','origin','main');
 git(dir,'clone',remote,client);
 mkdirSync(join(client,'node_modules','electron'),{recursive:true});
 writeFileSync(join(client,'node_modules','electron','cli.js'),'placeholder');
 const manager=new UpdateManager({root:client,allowLocal:true,install,logger:()=>{}});
 return {dir,remote,publisher,client,manager,close:()=>rmSync(dir,{recursive:true,force:true}),
  async trust(){const info=await manager.inspect();assert.equal(info.state,'untrusted');return manager.trust(info.origin,info.branch);},
  publish(version,extra={}){manifest(publisher,version,extra);writeFileSync(join(publisher,'app.txt'),'release '+version);commit(publisher,'Release '+version);git(publisher,'push','origin','main');}
 };
}
test('source updater refuses ZIP installs, and validates HTTPS URLs / stable versions',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'rally-zip-'));
 try{
  manifest(dir,'0.1.2');
  const mgr=new UpdateManager({root:dir});
  assert.equal((await mgr.check()).state,'not_checkout');
  assert.equal(validOrigin('https://github.com/KOSTheory/RallyCOD.git'),'https://github.com/KOSTheory/RallyCOD.git');
  for(const url of ['file:///tmp/repo','http://example.com/repo','https://user:token@example.com/repo','https://example.com/repo?x=1','ext::sh -c hi'])assert.equal(validOrigin(url),null);
  assert.equal(newer('0.10.0','0.2.0'),true);assert.equal(newer('0.1.2','0.1.2'),false);assert.equal(newer('1.0.0-beta','0.1.2'),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('checks trusted source without changing files, queues exact newer commit, applies on launch and preserves data',async()=>{
 const f=fixture();try{
  assert.equal((await f.manager.check()).state,'untrusted');
  await f.trust();assert.equal((await f.manager.check()).state,'current');
  writeFileSync(join(f.client,'launcher.sqlite'),'private database');
  writeFileSync(join(f.client,'package-lock.json'),'untracked generated lock');
  f.publish('0.1.3');
  const update=await f.manager.check();
  assert.equal(update.state,'available');assert.equal(update.latestVersion,'0.1.3');
  assert.equal(f.manager.current(),'0.1.2');assert.equal(readFileSync(join(f.client,'app.txt'),'utf8'),'initial');
  assert.equal((await f.manager.beforeLaunch()).state,'available');assert.equal(f.manager.current(),'0.1.2');
  await f.manager.schedule();assert.equal((await f.manager.status()).scheduled,update.commit);
  assert.equal((await f.manager.beforeLaunch({canApply:async()=>false})).state,'available');
  const installed=await f.manager.beforeLaunch();
  assert.equal(installed.version,'0.1.3');assert.equal(f.manager.current(),'0.1.3');
  assert.equal(readFileSync(join(f.client,'launcher.sqlite'),'utf8'),'private database');
  assert.equal(readFileSync(join(f.client,'package-lock.json'),'utf8'),'untracked generated lock');
 }finally{f.close();}
});
test('automatic mode installs only when enabled; newer candidate supersedes manual queue',async()=>{
 const f=fixture();try{
  await f.trust();f.publish('0.1.3');await f.manager.check();await f.manager.schedule();
  f.publish('0.1.4');
  assert.equal((await f.manager.beforeLaunch()).state,'available');assert.equal(f.manager.current(),'0.1.2');assert.equal((await f.manager.status()).scheduled,null);
  await f.manager.setAuto(true);
  assert.equal((await f.manager.beforeLaunch()).version,'0.1.4');
  assert.equal((await f.manager.status()).auto,true);
 }finally{f.close();}
});
test('dirty checkout blocks update without dropping local edits; changed origin must be explicitly trusted again',async()=>{
 const f=fixture();try{
  await f.trust();await f.manager.setAuto(true);f.publish('0.1.3');
  writeFileSync(join(f.client,'app.txt'),'local modification');
  const state=await f.manager.beforeLaunch();assert.equal(state.state,'dirty');assert.equal(readFileSync(join(f.client,'app.txt'),'utf8'),'local modification');
  git(f.client,'restore','app.txt');
  git(f.client,'remote','set-url','origin',join(f.dir,'different.git'));
  assert.equal((await f.manager.check()).state,'untrusted');assert.equal((await f.manager.status()).auto,false);
 }finally{f.close();}
});
test('remote history divergence and same-version changes are not installed',async()=>{
 const f=fixture();try{
  await f.trust();await f.manager.setAuto(true);
  writeFileSync(join(f.publisher,'app.txt'),'unreleased');commit(f.publisher,'Unreleased');git(f.publisher,'push','origin','main');
  assert.equal((await f.manager.beforeLaunch()).state,'blocked');
  writeFileSync(join(f.client,'app.txt'),'local commit');commit(f.client,'Local');
  f.publish('0.1.3');
  assert.equal((await f.manager.check()).state,'blocked');assert.equal(readFileSync(join(f.client,'app.txt'),'utf8'),'local commit');
 }finally{f.close();}
});
test('refuses a candidate attempting to track private database files',async()=>{
 const f=fixture();try{
  await f.trust();await f.manager.setAuto(true);
  manifest(f.publisher,'0.1.3');writeFileSync(join(f.publisher,'launcher.sqlite'),'should not overwrite local data');
  git(f.publisher,'add','-f','launcher.sqlite');commit(f.publisher,'Bad release');git(f.publisher,'push','origin','main');
  assert.equal((await f.manager.beforeLaunch()).state,'blocked');assert.equal(f.manager.current(),'0.1.2');
 }finally{f.close();}
});
test('failed dependency install leaves repair marker and retries before the next startup',async()=>{
 let calls=0;
 const f=fixture(async()=>{if(++calls===1)throw Error('simulated npm failure');});
 try{
  await f.trust();await f.manager.setAuto(true);
  f.publish('0.1.3',{dependencies:{newDependency:'1.0.0'}});
  await assert.rejects(f.manager.beforeLaunch(),/simulated npm failure/);
  assert.equal(f.manager.current(),'0.1.3');assert.ok(f.manager.read().repair);
  await f.manager.beforeLaunch();assert.equal(calls,2);assert.equal(f.manager.read().repair,null);
 }finally{f.close();}
});

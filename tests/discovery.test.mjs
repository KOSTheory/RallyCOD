import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {discover,libraries} from '../desktop/discovery.cjs';
import games from '../public/games.json' with {type:'json'};

function fixture(t){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rally-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 function write(name,data=''){
  const file=path.join(root,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data);
  return file;
 }
 return {root,write};
}
test('modern and legacy Steam paths preserve spaces',()=>{
 assert.deepEqual(libraries(String.raw`"1" "D:\\Game Files" "path" "C:\\Steam"`),['D:\\Game Files','C:\\Steam']);
});
test('Steam libraries discover all games, deduplicate and associate AlterWare',async t=>{
 const {root,write}=fixture(t);
 const extra=path.join(root,'Game Files');
 write('steamapps/libraryfolders.vdf','"path" '+JSON.stringify(extra));
 for(const g of games)write('Game Files/steamapps/common/'+g.id+'/'+g.executables[0].toUpperCase());
 write('Game Files/steamapps/common/aw/alterware-launcher.exe');
 write('Game Files/steamapps/common/bo2/alterware-launcher.exe');
 const rows=await discover({steam:[root],folders:[extra]});
 assert.deepEqual(rows.filter(x=>!x.client).map(x=>x.id).sort(),games.map(g=>g.id).sort());
 assert.deepEqual(rows.filter(x=>x.client).map(x=>x.id),['aw']);
});
test('launcher locations only report supported clients',async t=>{
 const {root,write}=fixture(t);
 write('Plutonium.exe');write('t6mp.exe');write('random.exe');
 const rows=await discover({clients:[root]});
 assert.deepEqual(rows.map(x=>x.id).sort(),['bo2','waw']);
 assert.ok(rows.every(x=>x.client));
});
test('custom folder preserves copies and skips deeper files and missing libraries',async t=>{
 const {root,write}=fixture(t);
 write('a/t6mp.exe');write('b/t6mp.exe');write('b/private/blackops3.exe');
 const rows=await discover({folders:[root],steam:[path.join(root,'missing'),'relative','//server/share']});
 assert.deepEqual(rows.map(x=>x.id),['bo2','bo2']);
});

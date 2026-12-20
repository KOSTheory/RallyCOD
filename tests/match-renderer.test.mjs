import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {games} from '../src/registry.mjs';

// Exercise the renderer's actual action handlers with a mock restricted preload.
// This is not an Electron/Windows game integration test.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split("document.addEventListener('click'")[0];
function renderer(){
 const calls=[],messages=[],nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{checked:false,classList:{toggle(){}},hidden:false,textContent:''});return nodes.get(id);};
 const api={launchMatch:async(...args)=>{calls.push(args);return{status:'menu-first',setupStep:1};},copyMatchCommand:async(...args)=>calls.push(args)};
 const ctx=vm.createContext({window:{rallyDesktop:api},location:{protocol:'file:'},localStorage:{getItem:()=>null},document:{getElementById:node},WebSocket:{OPEN:1},registry:games,messages});
 vm.runInContext(source,ctx);
 vm.runInContext(`games=registry;profile={id:'me'};lobby={id:'l',game:'waw',mode:'tdm',map:'Castle',test:true,phase:'handshake',hostId:'me'};socket={readyState:1,send:s=>messages.push(JSON.parse(s))};const poll=checkProcess;checkProcess=async()=>{};renderLobby=()=>{};running=true;`,ctx);
 return {calls,messages,node,run:s=>vm.runInContext(s,ctx)};
}
test('renderer dispatches the voted match only from the host',async()=>{
 const r=renderer();
 await r.run("doAction('launch-match')");
 assert.deepEqual(r.calls[0],['waw','tdm','Castle',true]);
 await r.run("doAction('copy-setup:1')");
 assert.deepEqual(r.calls[1],['waw','tdm','Castle',true,1]);
 r.run("lobby.hostId='other'");
 await r.run("doAction('launch-match')");await r.run("doAction('copy-setup:0')");
 assert.equal(r.calls.length,2);
});
test('real solo setup requires human verification; simulation can continue without it',async()=>{
 const r=renderer();
 await r.run("doAction('solo-session-up')");
 assert.deepEqual(r.messages,[]);assert.match(r.node('notice').textContent,/Check the selected map and mode/);
 r.node('matchVerified').checked=true;
 await r.run("doAction('solo-session-up')");
 assert.equal(r.messages[0].type,'session_up');
 r.node('matchVerified').checked=false;r.run("simulatedSoloId=lobby.id");
 await r.run("doAction('solo-session-up')");
 assert.equal(r.messages[1].type,'session_up');
});

test('WaW host gets the normal menu launch and console fallbacks instead of direct map loading',()=>{
 const r=renderer();
 const buttons=r.run("installations={waw:'C:/CoDWaWmp.exe'};running=false;hostLaunchButtons(lobby,game('waw'))");
 assert.match(buttons,/Launch WaW &amp; copy mode/);assert.doesNotMatch(buttons,/Launch selected match/);
 const setup=r.run("hostSetup(lobby,game('waw'))");
 assert.match(setup,/Menu-first launch/);assert.match(setup,/Start New Server/);
 assert.match(setup,/g_gametype tdm/);assert.match(setup,/map mp_castle/);assert.doesNotMatch(setup,/g_gametype tdm; map/);
});

test('WaW host copies the mode first and only stages the map after an explicit separate request',async()=>{
 const r=renderer();
 await r.run("doAction('copy-setup:1')");
 assert.equal(r.calls.length,0);assert.match(r.node('notice').textContent,/mode command first/);
 await r.run("doAction('launch-match')");
 assert.equal(r.run('setupStep'),1);assert.match(r.node('notice').textContent,/Only the mode command was copied/);
 await r.run("doAction('copy-setup:1')");
 assert.deepEqual(r.calls[1],['waw','tdm','Castle',true,1]);assert.equal(r.run('setupStep'),2);
 await r.run("doAction('copy-setup:0')");
 assert.deepEqual(r.calls[2],['waw','tdm','Castle',true,0]);assert.equal(r.run('setupStep'),1);
 r.run("lobby.hostId='other'");await r.run("doAction('copy-setup:1')");
 r.run("lobby.hostId='me';simulatedSoloId='l'");await r.run("doAction('copy-setup:1')");
 r.run("simulatedSoloId=null;lobby.connection={strategy:'test'}");await r.run("doAction('copy-setup:1')");
 assert.equal(r.calls.length,3);
});
test('WaW campaign status tells the user to enter multiplayer; process alone is not menu readiness',()=>{
 const r=renderer();
 r.run("processState='campaign-process';running=false");
 assert.match(r.run("processLabel(lobby)"),/select Multiplayer/);
 r.run("processState='multiplayer-process';running=true");
 assert.match(r.run("processLabel(lobby)"),/wait for its menu/);
});
test('T4 setup stages Castle without console actions, detects exit and requires menu confirmation',async()=>{
 const r=renderer();
 r.run(`lobby.provider='Plutonium';lobby.players=[{id:'me'}];running=false;
 clientFiles.waw='plutonium.exe';api.clientStatus=async()=>'client-process';api.overlay=async()=>{};`);
 await r.run('poll()');
 assert.equal(r.run('running'),false);
 const panel=r.run('hostSetup(lobby,game("waw"))');
 assert.match(panel,/T4 Multiplayer/);
 assert.match(panel,/Castle/);
 assert.doesNotMatch(panel,/copy-setup|g_gametype|mp_castle/);
 await r.run("doAction('launch-match')");
 await r.run("doAction('copy-setup:1')");
 assert.deepEqual(r.calls,[]);
 await r.run("doAction('client-ready')");
 assert.equal(r.run('running'),true);
 await r.run("api.clientStatus=async()=>'launcher';poll()");
 assert.equal(r.run('running'),false);
});

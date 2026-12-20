'use strict';
const $=id=>document.getElementById(id);
const escapeHtml=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=window.rallyDesktop;
const defaultUrl=location.protocol==='file:'?'ws://127.0.0.1:4317/ws':location.origin.replace(/^http/,'ws')+'/ws';
const canonicalUrl=value=>api&&value==='ws://localhost:4317/ws'?defaultUrl:value;
const savedUrl=localStorage.getItem('rally-server')||defaultUrl;
let url=canonicalUrl(savedUrl),tokenKey=()=> 'rally-token:'+url;
if(savedUrl!==url&&!localStorage.getItem(tokenKey())&&localStorage.getItem('rally-token:'+savedUrl))localStorage.setItem(tokenKey(),localStorage.getItem('rally-token:'+savedUrl));
let token=localStorage.getItem(tokenKey()),socket,profile=null,lobby=null,games=[],installations={},demoInstalled=[],running=false,view='lobby',processTimer,overlaySignature='',connectionEpoch=0,simulatedSoloId=null,setupStep=0,setupCopyPendingId=null,launchRequestedId=null,launchPendingId=null,processState='not-running';
function resetMatchLaunch(){confirmedClient=null;clientObserved=false;setupStep=0;setupCopyPendingId=launchRequestedId=launchPendingId=null;processState='not-running';}
const game=id=>games.find(g=>g.id===id);
let clientFiles={},confirmedClient=null,clientObserved=false;
const policy=id=>localStorage.getItem('provider:'+id)||'prefer';
function providers(id){
 const c=game(id)?.community;
 if(!api||!c)return ['original'];
 if(policy(id)==='original')return ['original'];
 const list=clientFiles[id]?[c]:[];
 if(policy(id)!=='only')list.push('original');
 return list;
}
const installed=()=>api?Object.keys(installations).filter(id=>providers(id).length):demoInstalled;
const community=l=>!!l?.provider&&l.provider!=='original';
const clientName=c=>c==='original'?'Original / Steam':c;
function providerControls(g){
 if(!api||!g.community||!installations[g.id])return '';
 const id=g.id,locked=!!lobby&&lobby.phase!=='queue';
 return '<hr><strong>'+g.community+'</strong><p class="filename">'+escapeHtml(clientFiles[id]||'No launcher configured')+'</p><div class="game-actions">'+formButton('Choose launcher','client:'+id,locked,'subtle')+(clientFiles[id]?formButton('Unlink','unlink:'+id,locked,'subtle'):'')+'</div><label>Lobby client<select data-provider="'+id+'" '+(locked?'disabled':'')+'>'+[['prefer','Community preferred'],['only','Community only'],['original','Original only']].map(([v,t])=>'<option value="'+v+'" '+(policy(id)===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label><small>'+escapeHtml(providers(id).map(clientName).join(' → ')||'Excluded until configured')+'</small>';
}
const clientLabel=g=>({bo2:'T6 Multiplayer',waw:'T4 Multiplayer',aw:'S1 Multiplayer'})[g.id]||g.short;
function communityControls(l,g){
 const busy=launchPendingId===l.id;
 const fallback=l.hostId===profile.id&&!l.connection&&l.players.every(p=>p.clients?.[g.id]?.includes('original'));
 return '<p>Select '+escapeHtml(clientLabel(g))+' in '+escapeHtml(l.provider)+'. Confirm only when that multiplayer menu is visible.</p>'+
  formButton(busy?'Opening…':'Open '+l.provider,'open-client',busy||running||!clientFiles[g.id])+
  formButton(running?'Menu confirmed':'Multiplayer menu ready','client-ready',busy||running||!clientFiles[g.id],'subtle')+
  (fallback?formButton('Switch party to Original / Steam','fallback',busy,'subtle'):'');
}
function privateSetup(l,g){
 const steps={
  waw:'T4 Multiplayer → Private Match. Choose the settings above and start the match. Friends can join after the map loads through F10 or Home → Friends List.',
  bo2:'T6 Multiplayer → Custom Games → Setup Game. Apply the settings above. Open Friends with F to invite your party.',
  aw:'S1 Multiplayer → Private Match → Game Setup. Apply the settings above and invite your party.'
 };
 return '<p>'+escapeHtml(steps[g.id])+'</p>'+(l.provider==='Plutonium'&&!l.test?'<p>Follow each other on Plutonium first. Share your Plutonium display name below.</p>':'');
}
function connectionHelp(l,isHost){
 const c=l.connection;
 if(isHost)return 'Keep the host session open.';
 if(c.strategy==='friends')return 'After the host loads in, press F10 or Home, open Friends List and double-click '+c.value+'.';
 if(c.strategy==='clipboard')return 'Rally will copy the connection command for you to paste into the console.';
 return 'Accept the in-game invite from '+c.value+'.';
}
const showNotice=(text,success=false)=>{$('notice').hidden=false;$('notice').classList.toggle('success',success);$('notice').textContent=text};
const hideNotice=()=>{$('notice').hidden=true;};
function send(type,payload={}){if(socket?.readyState!==WebSocket.OPEN){showNotice('Not connected to the coordinator. Reconnect in settings.');return;}if(payload.installed)payload.clients=Object.fromEntries(payload.installed.map(id=>[id,providers(id)]));socket.send(JSON.stringify({type,...payload}));}
const localMode=()=>!!api&&url===defaultUrl;
const directFile=()=>!api&&location.protocol==='file:';
function connectionStatus(text,online=false){$('status').textContent=text;$('statusDot').classList.toggle('online',online);}
function connectButton(busy=false){const b=$('signForm').querySelector('button[type=submit]');b.disabled=busy;b.textContent=busy?'Connecting…':'Connect';}
function disconnectCurrent(){connectionEpoch++;if(socket){socket.onclose=null;socket.close();socket=null;}connectButton(false);connectionStatus('Disconnected');}
async function prepareLocal(){
 if(!localMode())return;
 connectionStatus('Starting local coordinator…');
 try{
   await api.ensureCoordinator();
   if(localMode()&&!socket)connectionStatus('Local coordinator ready');
 }catch(error){if(localMode()&&!socket){connectionStatus('Local coordinator unavailable');showNotice(error.message||String(error));}}
}
async function connect(name){
 if(directFile()){showNotice('This HTML file cannot start the server. Launch Rally using npm run desktop, or run npm start and open http://127.0.0.1:4317/ in your browser.');return;}
 if(!token&&!name){showNotice('Enter a display name.');return;}
 disconnectCurrent();const attempt=connectionEpoch, target=url, currentToken=token;
 hideNotice();connectButton(true);
 connectionStatus(localMode()?'Starting local coordinator…':'Connecting…');
 try{
   if(localMode())await api.ensureCoordinator();
   if(attempt!==connectionEpoch)return;
   connectionStatus('Connecting…');
   const ws=new WebSocket(target);socket=ws;
   const current=()=>attempt===connectionEpoch&&socket===ws;
   let authenticated=false,failed=false;
   const timeout=setTimeout(()=>{if(current()&&!authenticated){failed=true;showNotice('The coordinator did not finish signing in. Check the address and try again.');ws.close();connectButton(false);}},8000);
   ws.onopen=()=>{if(current())ws.send(JSON.stringify({type:'hello',...(currentToken?{token:currentToken}:{name})}));};
   ws.onmessage=e=>{
     if(!current())return;
     let m;try{m=JSON.parse(e.data);}catch{return;}
     if(m.type==='hello'){if(m.token){token=m.token;localStorage.setItem(tokenKey(),token);}hideNotice();}
     if(m.type==='error'){failed=true;showNotice(m.message);if(!authenticated){clearTimeout(timeout);connectButton(false);}}
     if(m.type==='state'){
       authenticated=true;clearTimeout(timeout);connectButton(false);
       if(lobby?.id!==m.lobby?.id||lobby?.provider!==m.lobby?.provider){running=false;simulatedSoloId=null;resetMatchLaunch();}
       profile=m.profile;lobby=m.lobby;connectionStatus('Connected · '+profile.name,true);
       $('signin').hidden=true;$('workspace').hidden=false;render();checkProcess();
     }
   };
   ws.onerror=()=>{
     if(!current())return;
     failed=true;clearTimeout(timeout);connectButton(false);
     showNotice(localMode()?'The local coordinator is running, but the WebSocket connection could not be opened. Verify the default address in Connection settings and try Connect again.':'Unable to reach '+target+'. Start the trusted coordinator and check its address.');
   };
   ws.onclose=()=>{
     clearTimeout(timeout);if(!current())return;
     socket=null;connectButton(false);connectionStatus('Disconnected');
     if(!failed)showNotice('Connection closed. Select Connect to retry.');
     if(profile){$('workspace').hidden=true;$('signin').hidden=false;$('name').value=profile.name;}
     if(api)api.overlay({visible:false});
   };
 }catch(error){
   if(attempt!==connectionEpoch)return;
   connectButton(false);connectionStatus('Connection unavailable');showNotice(error.message||String(error));
 }
}
function formButton(text,action,disabled=false,style=''){return '<button type="button" '+(disabled?'disabled ':'')+'class="'+style+'" data-action="'+action+'">'+escapeHtml(text)+'</button>';}
function render(){
 $('lobbyView').hidden=view!=='lobby';$('gamesView').hidden=view!=='games';$('profileView').hidden=view!=='profile';
 document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 renderRoster();renderGames();renderProfile();renderLobby();
}
function renderRoster(){
 $('players').innerHTML=lobby?lobby.players.map(p=>'<div class="player"><div class="avatar">'+escapeHtml(p.name.slice(0,2).toUpperCase())+'</div><div><strong>'+escapeHtml(p.name)+'</strong><small>'+[p.id===profile.id?'You':null,p.id===lobby.ownerId?'Leader':null,p.id===lobby.hostId?'Host':null,p.loaded?'Loaded':p.installed.length+' game(s)'].filter(Boolean).join(' · ')+'</small></div></div>').join(''):'<p class="muted">Create or join a private lobby to see your party.</p>';
}
const localTests=new Map();
let discoveries=[],scanning=false,scanStatus='';
async function scanLibrary(custom){
 if(scanning)return;
 scanning=true;renderDiscovery();
 try{
  const rows=await api.discover(custom);
  if(rows!==null){
   discoveries=rows;
   scanStatus=rows.length?'Review detected files. Link each game before its launcher.':'No matches found. Try scanning a specific folder.';
  }
 }catch{scanStatus='Scan failed. You can still choose files manually.';}
 finally{scanning=false;renderDiscovery();}
}
function renderDiscovery(){
 if(!api?.discover)return;
 const box=$('discovery'),locked=scanning||!!lobby&&lobby.phase!=='queue';
 box.hidden=false;
 box.innerHTML='<strong>Local discovery</strong> '+formButton('Rescan','scan',scanning)+' '+formButton('Scan folder','scan:folder',scanning)+
  '<p role="status">'+(scanning?'Scanning local libraries…':scanStatus)+'</p>'+discoveries.map(row=>{
   const game=games.find(g=>g.id===row.id),base=installations[row.id];
   const current=(row.client?clientFiles:installations)[row.id];
   const needsBase=row.client&&(!base||game.community==='AlterWare'&&base.slice(0,-base.split(/[\\/]/).pop().length)!==row.file.slice(0,-row.file.split(/[\\/]/).pop().length));
   const label=current===row.file?'Linked':needsBase?'Link game first':current?'Replace':'Use';
   return '<div class="detected"><span><b>'+escapeHtml(game.short+(row.client?' · '+game.community:''))+'</b><br>'+escapeHtml(row.file)+'</span>'+
    formButton(label,'use-discovery:'+row.key,locked||needsBase||current===row.file)+'</div>';
  }).join('');
}
function renderGames(){
 renderDiscovery();
 const activeMatch=!!lobby&&!['queue','complete','cancelled'].includes(lobby.phase);
 $('gameNotice').textContent=api?'Choose the base multiplayer executable first, then link a trusted community launcher. Community preferred allows Original / Steam when a party member lacks the launcher. Community only excludes that fallback. Local tests use the original game.':'Browser test mode: toggle simulated installations. There is no desktop file access or game launching in this preview.';
 $('gameCards').innerHTML=games.map(g=>{
   const configured=api?!!installations[g.id]:installed().includes(g.id),test=localTests.get(g.id),busy=!!test?.busy;
   const description=api&&configured?installations[g.id]:g.executables.join(', ');
   let buttons=formButton(api?'Choose executable':configured?'Remove test installation':'Simulate installation','install:'+g.id,!!lobby&&lobby.phase!=='queue'||busy,'subtle');
   if(api&&configured){
     buttons+=formButton('Remove','remove:'+g.id,!!lobby&&lobby.phase!=='queue'||busy,'subtle');
     buttons+=formButton(busy?'Checking…':'Test original','test-launch:'+g.id,activeMatch||busy);
     buttons+=formButton('Check running','test-running:'+g.id,activeMatch||busy,'subtle');
   }
   return '<article class="panel"><div class="gameyear">'+g.year+'</div><h3 class="game-title">'+escapeHtml(g.title)+'</h3><div class="filename">'+escapeHtml(description)+'</div><p class="badge">'+(configured?(api?'Installed':'Simulated installation'):'Not configured')+'</p><div class="game-actions">'+buttons+'</div>'+providerControls(g)+(api&&configured&&test?'<p class="muted game-test-status" role="status">'+escapeHtml(test.message)+'</p>':'')+'</article>';
 }).join('');
}
async function testInstallation(id,launch){
 if(!api||!installations[id]||localTests.get(id)?.busy||lobby&&!['queue','complete','cancelled'].includes(lobby.phase))return;
 localTests.set(id,{busy:true,message:launch?'Requesting launch and checking the process…':'Checking the process…'});renderGames();
 try{
   if(launch)await api.launch(id);
   let detected=await api.running(id);
   if(launch&&!detected){
     const deadline=Date.now()+8000;
     while(!detected&&Date.now()<deadline&&installations[id]){
       await new Promise(r=>setTimeout(r,1000));
       detected=await api.running(id);
     }
   }
   localTests.set(id,{busy:false,message:detected?'Game process detected. Local test successful.':launch?'Launch requested; process not detected yet. Open the game manually if needed, then select Check running.':'No matching game process detected. Open the game, then check again.'});
 }catch(error){localTests.set(id,{busy:false,message:'Test failed: '+(error.message||String(error))});}
 renderGames();
}
function renderProfile(){
 if(!profile)return;
 const win=profile.matches?Math.round(profile.wins/profile.matches*100):0;
 $('profileContent').innerHTML='<div class="panel"><h2>'+escapeHtml(profile.name)+'</h2><p>Level '+profile.level+' · '+profile.xp+' total XP</p><div class="progress"><span id="xpProgress"></span></div><p class="muted">'+(500-profile.xp%500)+' XP to next level</p><div class="metrics"><div class="metric"><b>'+profile.matches+'</b><span>Matches</span></div><div class="metric"><b>'+profile.wins+'</b><span>Wins</span></div><div class="metric"><b>'+win+'%</b><span>Win rate</span></div></div></div><div class="panel"><h2>Match history</h2>'+(!profile.history.length?'<p>No confirmed matches yet.</p>':profile.history.map(h=>'<div class="history"><span>'+escapeHtml(game(h.game)?.short||h.game)+' · '+escapeHtml(h.map)+' · '+escapeHtml(h.score)+'</span><span>'+ (h.won?'Win · ':'')+'+'+h.xp+' XP</span></div>').join(''))+'</div>';
 // Use an HTML progress element rather than a dynamic inline style under the CSP.
 $('xpProgress').parentElement.outerHTML='<progress max="500" value="'+(profile.xp%500)+'" aria-label="Experience progress" ></progress>';
}
const stages=[['queue','Party'],['vote_game','Game'],['vote_mode','Mode'],['vote_map','Map'],['host_election','Host'],['handshake','Launch'],['playing','Play'],['pending_results','Results'],['complete','Complete']];
function hostSetup(l,g){
 const mode=g.modes.find(m=>m.id===l.mode).name,setup=g.setup;
 const classic=setup?.strategy==='classic',menuFirst=setup?.strategy==='console-after-menu';
 const simulated=!api||(l.test&&simulatedSoloId===l.id);
 if(simulated)return '';
 let html='<div class="match-setup"><h3>Selected match</h3><div class="match-values"><div><span>Mode</span><strong>'+escapeHtml(mode)+'</strong></div><div><span>Map</span><strong>'+escapeHtml(l.map)+'</strong></div></div>';
 if(community(l)){html+=privateSetup(l,g);}else if(classic||menuFirst){
  const blocked=!running||!!l.connection||setupCopyPendingId===l.id||launchPendingId===l.id;
  if(menuFirst){
   const next=setupStep===2?'Paste the map command and press Enter. Confirm the selected match loaded.':setupStep===1?'Paste the mode command and press Enter. Wait for it to finish before copying the map.':'Wait until the multiplayer menu is fully loaded, then copy and enter the mode.';
   html+='<div class="callout"><strong>Menu-first launch — separate commands</strong><br>'+next+' Never combine these commands. Only use them in your own local/private game.</div>';
   html+='<div class="setup-commands"><div><code>/g_gametype '+escapeHtml(setup.modeCodes[l.mode])+'</code>'+formButton(setupStep>=1?'Copy mode again':'Copy mode','copy-setup:0',blocked,'subtle')+'</div><div><code>/map '+escapeHtml(setup.mapCodes[l.map])+'</code>'+formButton(setupStep===2?'Copy map again':'Mode entered: copy map','copy-setup:1',blocked||setupStep===0)+'</div></div><p class="muted">Open the console (~) and submit the two commands in separate entries, mode first. You can also use Start New Server to select the match manually.</p>';
  }else{
   html+='<p class="muted">Launch selected match passes the voted mode and map to this game. If it is already running or ignores the launch arguments, use its private game menu or the console commands below. Only enter these in your own local game, never a public server.</p>';
   html+='<div class="setup-commands"><div><code>/g_gametype '+escapeHtml(setup.modeCodes[l.mode])+'</code>'+formButton('Copy mode','copy-setup:0',blocked,'subtle')+'</div><div><code>/map '+escapeHtml(setup.mapCodes[l.map])+'</code>'+formButton('Copy map','copy-setup:1',blocked,'subtle')+'</div></div><p class="muted">Wait for multiplayer to load and enter mode first, then map, as separate commands.</p>';
  }
 }else{
  html+='<p class="muted">Manual setup: this client has no verified map/mode launch integration. Open '+escapeHtml(setup?.menu||'the private match menu')+' and choose the mode and map shown above. Add bots if the game supports them and you want to practice alone.</p>';
 }
 if(!l.connection)html+='<label class="check"><input id="matchVerified" type="checkbox" '+(!running?'disabled':'')+' required>I have checked the selected map and mode in my own game.</label>';
 return html+'</div>';
}
function verifyHostSetup(){
 if(api&&!running)throw Error('Confirm the multiplayer menu first.');
 if(api&&!(lobby?.test&&simulatedSoloId===lobby.id)&&!$('matchVerified')?.checked)throw Error('Check the selected map and mode in-game, then tick the confirmation first.');
}
function hostLaunchButtons(l,g){
 if(community(l))return communityControls(l,g);
 if(!api)return '';
 const classic=g.setup?.strategy==='classic',disabled=running||processState==='campaign-process'||launchPendingId===l.id||!installed().includes(g.id);
 return formButton(classic?'Launch selected match':g.setup?.strategy==='console-after-menu'?'Launch '+g.short+' & copy mode':'Launch '+g.short,'launch-match',disabled)+(classic?formButton('Open game only','launch',disabled,'subtle'):'');
}
function processLabel(l,simulated=false){
 if(simulated)return 'Simulated readiness';
 if(community(l)){
  if(running)return 'Menu confirmed';
  return ({launcher:'Launcher detected · select multiplayer','client-process':'Plutonium process detected · check the title',unavailable:'Manual menu confirmation'})[processState]||'Waiting for multiplayer';
 }
 if(!api)return running?'Game detected':'Waiting for simulation';
 if(processState==='campaign-process')return 'Campaign detected · select Multiplayer in WaW';
 if(running)return l.game==='waw'?'Multiplayer process detected · wait for its menu':'Game detected';
 if(launchPendingId===l.id)return 'Requesting launch…';
 if(processState==='unavailable')return 'Could not check the game process · retry';
 return launchRequestedId===l.id?'Waiting for the game · if it closed, launch again':'Waiting for game process';
}
function renderLobby(){
 if(!profile)return;
 const root=$('lobbyContent');
 if(!lobby){
   $('lobbyBadge').textContent='No active lobby';
   root.innerHTML='<div class="panel"><h2>Start a private session</h2><p>Share a private lobby code with friends. Voting only includes games installed by every player.</p><div class="actions">'+formButton('Create lobby','create',!installed().length)+formButton('Manage installations','games',false,'subtle')+'</div>'+(installed().length?'':'<p class="muted">Configure one or more game installations first.</p>')+'</div><div class="panel"><h2>Solo test</h2><p>Try the complete lobby workflow on your own, using a real game launch or simulation. No XP or match history is recorded.</p>'+formButton('Start solo test','create_test',!installed().length)+'</div><div class="panel"><h2>Join your friends</h2><form id="joinForm"><label for="code">Lobby code</label><div class="row"><input id="code" required maxlength="10" placeholder="Enter 10-character code"><button '+(installed().length?'':'disabled')+'>Join lobby</button></div></form></div>';
   $('joinForm').onsubmit=e=>{e.preventDefault();send('join',{code:$('code').value,installed:installed()});};
   return;
 }
 const l=lobby, solo=l.test===true, isOwner=l.ownerId===profile.id,isHost=l.hostId===profile.id,self=l.players.find(p=>p.id===profile.id),g=game(l.game);
 $('lobbyBadge').textContent=solo?'Solo test · 1/1':'Private · '+l.players.length+'/8';
 const active=stages.findIndex(x=>x[0]===l.phase);
 let html='<div class="steps">'+stages.map(([id,name],i)=>'<div class="step '+(i===active?'active':i<active?'done':'')+'">'+name+'</div>').join('')+'</div>';
 if(solo)html+='<div class="callout solo-banner"><strong>Solo test session</strong> · Practice only; no XP or match history.</div>';
 if(g)html+='<div class="callout"><strong>'+escapeHtml(g.short)+'</strong> · '+escapeHtml(clientName(l.provider||'original'))+ (l.mode?' · '+escapeHtml(g.modes.find(m=>m.id===l.mode).name):'')+(l.map?' · '+escapeHtml(l.map):'')+'</div>';
 if(l.phase==='queue'){
  const common=games.filter(g=>l.shared?l.shared[g.id]:l.players.every(p=>p.installed.includes(g.id)));
  html+='<div class="panel"><h2>Waiting for your party</h2><p>Give this code only to people you trust.</p><div class="row"><span class="code">'+l.code+'</span>'+formButton('Copy code','copycode',false,'subtle')+'</div><h3>Common installations</h3><p>'+escapeHtml(common.map(x=>x.short+' — '+clientName(l.shared?.[x.id]||'original')).join(' · ')||'No common game and client. Check Game installations.')+'</p><div class="actions">'+(isOwner?formButton('Start voting','start',l.players.length<2||!common.length)+(l.players.length===1?formButton('Start solo test','start_solo',!common.length,'subtle'):''):'')+formButton('Leave lobby','leave',false,'subtle')+'</div></div>';
 } else if(l.phase.startsWith('vote_')){
  const labels={vote_game:'Choose a game',vote_mode:'Choose a mode',vote_map:'Choose a map'};
  html+='<div class="panel"><h2>'+labels[l.phase]+'</h2><p>'+(solo?'Choose an option to continue.':Object.keys(l.votes).length+' of '+l.players.length+' voted. Voting closes when everyone has voted; ties follow registry order.')+'</p><div class="cards">'+l.options.map(o=>{
    const title=l.phase==='vote_game'?game(o).title+(api?' · '+clientName(l.shared?.[o]||'original'):''):l.phase==='vote_mode'?g.modes.find(m=>m.id===o).name:o;
    return formButton(solo?title:title+' · '+Object.values(l.votes).filter(x=>x===o).length+' votes','vote:'+o,false,'choice '+(l.votes[profile.id]===o?'selected':''));
  }).join('')+'</div></div>';
 } else if(l.phase==='host_election'&&solo){
  html+='<div class="panel"><h2>Host your solo test</h2><p>No other players are involved. Continue to test the local launch and ready-check workflow.</p>'+formButton('Host solo test','solo-host')+'</div>';
 } else if(l.phase==='host_election'){
  html+='<div class="panel"><h2>Host election</h2><p>Volunteer to host if you can. Lowest reported ping wins, with highest upload as a tiebreaker.</p><p>'+l.players.filter(p=>p.offer).length+' of '+l.players.length+' responded.</p><form id="offerForm"><div class="row"><div><label for="ping">Ping (ms)</label><input id="ping" type="number" min="0" max="2000" required value="30"></div><div><label for="upload">Upload (Mbps)</label><input id="upload" type="number" min="0" max="10000" required value="10"></div></div><div class="actions"><button>Volunteer</button>'+formButton('Pass','pass',false,'subtle')+'</div></form>'+(self.offer?'<p class="muted">Response recorded. You may update it until election completes.</p>':'')+(l.players.every(p=>p.offer&&!p.offer.volunteer)?'<p class="danger">At least one player must volunteer.</p>':'')+'</div>';
 }else if(l.phase==='handshake'&&solo){
  const simulated=simulatedSoloId===l.id;
  html+='<div class="panel"><h2>Test the game launch</h2><p>Launch the selected game to test a real match, or simulate readiness to test just Rally. No server address is needed for solo practice.</p><div class="actions">'+
    hostLaunchButtons(l,g)+
    formButton(simulated?'Simulated game ready':'Simulate game ready','solo-simulate',simulated||running,'subtle')+
    (simulated&&api?formButton('Use real game instead','solo-real',false,'subtle'):'')+
    '<span class="muted">'+processLabel(l,simulated)+'</span></div>';
  html+=hostSetup(l,g);
  if(!l.connection)html+='<div class="actions">'+formButton('Mark test session ready','solo-session-up',!running)+'</div>';
  else html+='<div class="callout">Practice session ready. Rally will not dispatch a remote game connection.</div>'+formButton(self.loaded?'Ready ✓':"I’m Loaded / Continue Test",'loaded',!running||self.loaded);
  html+='</div>';
 }else if(l.phase==='handshake'){
  html+='<div class="panel"><h2>'+ (isHost?'Prepare the session':'Launch your game')+'</h2><p>'+ (isHost?'Launch the game and verify the selected private match is ready.':'Host: '+escapeHtml(l.players.find(p=>p.id===l.hostId)?.name))+'</p><div class="actions">'+((isHost||community(l))&&api?hostLaunchButtons(l,g):formButton(api?'Launch '+g.short:'Simulate running game','launch',running||!installed().includes(g.id)))+'<span class="muted">'+processLabel(l)+'</span></div>';
  if(isHost&&!l.connection)html+=hostSetup(l,g)+'<form id="upForm"><label for="hostValue">'+(!community(l)&&g.connection==='clipboard'?'Private server IPv4:port':'Your invite display name')+'</label><input id="hostValue" required placeholder="'+(!community(l)&&g.connection==='clipboard'?'192.168.1.10:28960':'Host display name')+'"><div class="actions"><button '+(!running?'disabled':'')+'>Session is up</button></div></form>';
  if(!l.connection&&!isHost)html+='<p>Waiting for host to confirm that the session is up.</p>';
  if(l.connection){
   html+='<div class="callout">'+(l.connection.strategy==='clipboard'?'Private host endpoint: ':'Host: ')+escapeHtml(l.connection.value)+'</div><p>'+escapeHtml(connectionHelp(l,isHost))+'</p>'+formButton(self.loaded?'Ready ✓':"I’m Loaded / Join Session",'loaded',!running||self.loaded);
  }
  html+='<p class="muted">'+l.players.filter(p=>p.loaded).length+' of '+l.players.length+' confirmed loaded.</p></div>';
 } else if(l.phase==='playing'||l.phase==='pending_results'){
  html+='<div class="panel"><h2>'+(l.phase==='playing'?(solo?'Solo test in progress':'Session in progress'):(solo?'Confirm test results':'Confirm match results'))+'</h2><p>'+(solo?'Enter any practice score and confirm it to finish. Nothing is saved to your profile.':l.phase==='playing'?'Play in your game. Return here at the end of the match.':'Results remain pending until a strict majority of the original lobby confirms them.')+'</p>';
  if(l.result){
    const winners=l.players.filter(p=>l.result.winnerIds.includes(p.id)).map(p=>p.name);
    html+='<div class="callout">Score: '+escapeHtml(l.result.score)+' · Winners: '+escapeHtml(winners.join(', ')||'Draw')+'</div><p>'+l.confirmed.length+' / '+l.requiredConfirmations+' confirmations required</p>'+formButton(l.confirmed.includes(profile.id)?'Confirmed ✓':solo?'Confirm test results':'Confirm results','confirm',l.confirmed.includes(profile.id));
  }
  if(isHost) html+='<form id="resultsForm"><h3>'+(l.result?'Correct results (resets confirmations)':'Enter final score')+'</h3><label for="score">Score (e.g. 75 - 60)</label><input id="score" required placeholder="75 - 60" value="'+escapeHtml(l.result?.score||'')+'"><h3>Winning players (none = draw)</h3>'+l.players.map(p=>'<label class="check"><input name="winner" type="checkbox" value="'+p.id+'" '+(l.result?.winnerIds.includes(p.id)?'checked':'')+'>'+escapeHtml(p.name)+'</label>').join('')+'<button>'+ (l.result?'Update result':'Submit for confirmation')+'</button></form>';
  html+='</div>';
 }else if(l.phase==='complete'&&solo)html+='<div class="panel"><h2>Solo test complete</h2><p>Test workflow completed successfully. No XP was awarded and no match was saved to history.</p><div class="actions">'+formButton('Finish test','leave')+'</div></div>';
 else if(l.phase==='complete')html+='<div class="panel"><h2>Session complete</h2><p>Results were confirmed and global XP was awarded. Your match is saved in your history.</p><div class="actions">'+formButton('View profile','profile')+formButton('Leave lobby','leave',false,'subtle')+'</div></div>';
 else html+='<div class="panel"><h2>Session cancelled</h2><p>No XP was awarded.</p>'+formButton('Leave lobby','leave')+'</div>';
 if(isOwner&&!['queue','complete','cancelled'].includes(l.phase))html+='<div class="actions">'+formButton(solo?'Cancel test':'Cancel session','cancel',false,'subtle danger')+'</div>';
 // Preserve locally edited form inputs when a teammate's state change arrives.
 const values=[...root.querySelectorAll('input')].map(el=>({id:el.id,name:el.name,value:el.value,checked:el.checked,type:el.type}));
 const previousPhase=root.dataset.phase,formKey=[l.id,l.phase,l.provider].join('|');root.innerHTML=html;root.dataset.phase=formKey;
 if($('hostValue')&&l.provider==='Plutonium')$('hostValue').value=localStorage.getItem('plutonium-name')||'';
 if(previousPhase===formKey){
   for(const v of values){const el=v.id?$(v.id):[...root.querySelectorAll('input')].find(i=>i.name===v.name&&i.value===v.value);if(el){if(v.type==='checkbox')el.checked=!el.disabled&&v.checked;else el.value=v.value;}}
 }
 if($('offerForm'))$('offerForm').onsubmit=e=>{e.preventDefault();send('offer',{volunteer:true,ping:Number($('ping').value),upload:Number($('upload').value)});};
 if($('upForm'))$('upForm').onsubmit=e=>{e.preventDefault();try{verifyHostSetup();if(l.provider==='Plutonium')localStorage.setItem('plutonium-name',$('hostValue').value.trim());send('session_up',{value:$('hostValue').value});}catch(error){showNotice(error.message);}};
 if($('resultsForm'))$('resultsForm').onsubmit=e=>{e.preventDefault();send('submit',{score:$('score').value,winnerIds:[...document.querySelectorAll('[name=winner]:checked')].map(x=>x.value)});};
}
let processPollBusy=false;
async function checkProcess(){
 if(!api||processPollBusy)return;
 processPollBusy=true;
 try{
 const active=socket?.readyState===WebSocket.OPEN&&lobby?.phase==='handshake', selected=lobby?.game,lobbyId=lobby?.id,provider=lobby?.provider;
 const simulationAtStart=!!(lobby?.test&&simulatedSoloId===lobbyId);
 let detected=false,nextState='not-running';
 if(active&&selected&&!simulationAtStart){
  try{
   nextState=community(lobby)?await api.clientStatus(selected):selected==='waw'?await api.gameStatus(selected):await api.running(selected)?'multiplayer-process':'not-running';
   detected=nextState==='multiplayer-process';
  }catch{nextState='unavailable';}
 }
 // A process lookup can finish after a session changes. Ignore stale results.
 if(lobby?.provider!==provider||lobby?.id!==lobbyId||active!==(socket?.readyState===WebSocket.OPEN&&lobby?.phase==='handshake'))return;
 if(simulationAtStart!==!!(lobby?.test&&simulatedSoloId===lobbyId))return;
 const simulated=!!(active&&simulationAtStart);
 if(active&&community(lobby)&&!simulated){
  if(nextState==='client-process')clientObserved=true;
  if(clientObserved&&['launcher','not-running'].includes(nextState)){
   clientObserved=false;confirmedClient=null;
  }
  detected=confirmedClient===lobbyId;
 }
 detected=!!(detected||simulated);
 if(running&&!detected&&!simulated&&['not-running','campaign-process'].includes(nextState))setupStep=0;
 if(detected!==running||nextState!==processState){running=detected;processState=nextState;if(profile)renderLobby();}
 const ready=!!(active&&running&&lobby?.connection&&!lobby.players.find(p=>p.id===profile.id)?.loaded);
 const state={community:community(lobby),visible:active&&(running||community(lobby)&&nextState==="client-process"),menuConfirmed:running,ready,game:game(selected)?.short||'',sessionUp:!!lobby?.connection,test:lobby?.test===true,simulated,mode:lobby?.mode,map:lobby?.map,host:lobby?.hostId===profile?.id,setupStep:active&&!simulated?setupStep:0};
 const signature=JSON.stringify(state);
 if(signature!==overlaySignature){overlaySignature=signature;try{await api.overlay(state);}catch{overlaySignature='';}}
 }finally{processPollBusy=false;}
}
async function doAction(action){
 const [type,...rest]=action.split(':'),arg=rest.join(':');hideNotice();
 try{
 if(['games','profile','lobby'].includes(type)){view=type;render();return;}
 if(type==='scan'){await scanLibrary(arg==='folder');return;}
 if(type==='use-discovery'){
  if(scanning||lobby&&lobby.phase!=='queue')return;
  if(await api.useDiscovery(arg)){
   installations=await api.installations();clientFiles=await api.clients();
   localTests.delete(discoveries.find(row=>row.key===arg)?.id);
   if(lobby?.phase==='queue')send('manifest',{installed:installed()});
   render();
  }
  return;
 }
 if(type==='test-launch'||type==='test-running'){await testInstallation(arg,type==='test-launch');return;}
 if(type==='client'||type==='unlink'){
  if(!api||lobby&&lobby.phase!=='queue')return;
  clientFiles=type==='client'?await api.chooseClient(arg):await api.removeClient(arg);
  if(lobby?.phase==='queue')send('manifest',{installed:installed()});render();return;
 }
 if(['launch','launch-match'].includes(type)&&api&&lobby&&!community(lobby)&&!providers(lobby.game).includes('original'))throw Error('Original client disabled. Update the coordinator and rejoin.');
 if(type==='open-client'||type==='client-ready'){
  if(!api||lobby?.phase!=='handshake'||!community(lobby)||!providers(lobby.game).includes(lobby.provider))throw Error('Client unavailable. Return to the lobby to choose a shared client.');
  if(type==='open-client'){
   const {id,game:selected,provider}=lobby;
   if(launchPendingId===id||running)return;
   launchPendingId=id;renderLobby();
   try{
    const result=await api.openClient(selected);
    if(lobby?.id===id&&lobby.provider===provider)showNotice((result===true?'Launcher opened. ':'Already open. ')+'Select '+clientLabel(game(selected))+'.',true);
   }finally{if(lobby?.id===id&&lobby.provider===provider){launchPendingId=null;renderLobby();checkProcess();}}
  }
  else{confirmedClient=lobby.id;running=true;renderLobby();checkProcess();}
  return;
 }
 if(type==='install'||type==='remove'){
  localTests.delete(arg);
  if(api){installations=type==='install'?await api.choose(arg):await api.remove(arg);clientFiles=await api.clients();}
  else {demoInstalled=demoInstalled.includes(arg)?demoInstalled.filter(x=>x!==arg):[...demoInstalled,arg];localStorage.setItem('rally-demo',JSON.stringify(demoInstalled));}
  if(lobby?.phase==='queue')send('manifest',{installed:installed()});render();return;
 }
 if(type==='create'||type==='create_test'){running=false;simulatedSoloId=null;resetMatchLaunch();send(type,{installed:installed()});}
 else if(type==='solo-host'){if(lobby?.test)send('offer',{volunteer:true,ping:0,upload:0});}
 else if(type==='solo-simulate'){if(lobby?.test&&lobby.phase==='handshake'){resetMatchLaunch();simulatedSoloId=lobby.id;running=true;renderLobby();checkProcess();}}
 else if(type==='solo-real'){if(lobby?.test){simulatedSoloId=null;running=false;resetMatchLaunch();renderLobby();checkProcess();}}
 else if(type==='solo-session-up'){if(lobby?.test&&lobby.phase==='handshake'&&lobby.hostId===profile.id&&running){verifyHostSetup();send('session_up');}}
 else if(type==='vote')send('vote',{choice:arg});
 else if(type==='pass')send('offer',{volunteer:false});
 else if(type==='copycode'){if(api)await api.copyCode(lobby.code);else await navigator.clipboard.writeText(lobby.code);showNotice('Lobby code copied.',true);}
 else if(type==='launch-match'){
   if(!api||community(lobby)||lobby?.phase!=='handshake'||lobby.hostId!==profile.id||launchPendingId===lobby.id||simulatedSoloId===lobby.id)return;
   const current=lobby.id;
   launchPendingId=current;renderLobby();
   try{
    const result=await api.launchMatch(lobby.game,lobby.mode,lobby.map,lobby.test===true);
    if(lobby?.id!==current||lobby.phase!=='handshake'||result.status==='cancelled')return;
    launchRequestedId=current;
    setupStep=result.setupStep===1?1:0;
    const messages={'arguments-sent':'Selected map and mode sent to the game. Verify them after loading.',manual:'Game launch requested. Set the map and mode in its private/custom game menu.','menu-first':'WaW launched normally. Only the mode command was copied. At the multiplayer menu, paste and press Enter. Then select Mode entered: copy map.','already-open':'WaW is already open. Paste and enter the copied mode command at the multiplayer menu, then copy the map separately.','already-running':'The game is already running. Use the private match menu or console commands.'};
    showNotice(messages[result.status]||'Check the game to verify setup.',true);
   }finally{
    if(launchPendingId===current)launchPendingId=null;
    if(lobby?.id===current){renderLobby();checkProcess();}
   }
 }
 else if(type==='copy-setup'){
   if(!api||community(lobby)||lobby?.phase!=='handshake'||lobby.hostId!==profile.id||!running||lobby.connection||simulatedSoloId===lobby.id||setupCopyPendingId===lobby.id||launchPendingId===lobby.id)return;
   if(!['0','1'].includes(arg))return;
   const index=Number(arg),target=lobby.id,menuFirst=game(lobby.game)?.setup.strategy==='console-after-menu';
   if(menuFirst&&index===1&&setupStep===0){showNotice('Copy and enter the mode command first.');return;}
   setupCopyPendingId=target;renderLobby();
   try{
    await api.copyMatchCommand(lobby.game,lobby.mode,lobby.map,lobby.test===true,index);
    if(lobby?.id!==target||lobby.phase!=='handshake'||simulatedSoloId===target||lobby.connection)return;
    if(menuFirst)setupStep=index===0?1:2;
    showNotice(index===0?'Mode copied. Enter it by itself at the multiplayer menu, before copying the map.':'Map copied. Paste and enter it separately, then verify the loaded map and mode.',true);
   }finally{
    if(setupCopyPendingId===target)setupCopyPendingId=null;
    if(lobby?.id===target){renderLobby();checkProcess();}
   }
 }
 else if(type==='launch'){if(community(lobby))return;if(api){await api.launch(lobby.game);showNotice('Game launch requested.',true);}else{running=true;renderLobby();}}
 else if(type==='loaded'){
   if(!lobby?.connection||!running)return;
   const target=lobby.id;
   if(api&&!community(lobby)&&!(lobby.test&&simulatedSoloId===target)&&!await api.running(lobby.game))throw Error('The game process is no longer running.');
   if(lobby?.id!==target||lobby.phase!=='handshake')return;
   const c=lobby.connection;
   if(c.strategy==='clipboard'&&lobby.hostId!==profile.id){
     if(api)await api.copyConnection(c.value);
     else {await navigator.clipboard.writeText('/connect '+c.value);}
     showNotice('Connection command copied. Paste it into the game console.',true);
   }else if(lobby.hostId!==profile.id)showNotice(connectionHelp(lobby,false),true);
   send('loaded');
 }
 else if(type==='fallback'){
   if(community(lobby)&&!lobby.connection&&lobby.hostId===profile.id&&confirm('Switch everyone to Original / Steam and keep the votes? Close the community game before launching the original.'))send('fallback');
 }
 else if(type==='cancel'){if(confirm(lobby?.test?'Cancel this solo test?':'Cancel this session for everyone?'))send('cancel');}
 else if(type==='leave'){running=false;simulatedSoloId=null;resetMatchLaunch();send('leave');}
 else send(type);
 }catch(error){showNotice(error.message||String(error));}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b&&!b.disabled){e.preventDefault();doAction(b.dataset.action);}});
document.addEventListener('change',e=>{
 const id=e.target.dataset.provider;
 if(!id||lobby&&lobby.phase!=='queue')return;
 localStorage.setItem('provider:'+id,e.target.value);
 if(lobby)send('manifest',{installed:installed()});render();
});
document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>{view=b.dataset.view;render();});
$('signForm').onsubmit=e=>{e.preventDefault();connect($('name').value.trim());};
$('settingsButton').onclick=()=>{$('settings').hidden=!$('settings').hidden;if(!$('settings').hidden)$('updatesPanel').hidden=true;};
function selectCoordinator(value){
 const parsed=new URL(value);
 if(!['ws:','wss:'].includes(parsed.protocol)||parsed.pathname!=='/ws'||parsed.username||parsed.password||parsed.search||parsed.hash)throw Error('Use a trusted ws:// or wss:// address ending in /ws.');
 if(parsed.protocol==='ws:'&&!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)&&!confirm('Unencrypted connection: only continue on a trusted private network.'))return;
 disconnectCurrent();url=canonicalUrl(parsed.href);$('server').value=url;localStorage.setItem('rally-server',url);
 token=localStorage.getItem(tokenKey());profile=lobby=null;running=false;simulatedSoloId=null;resetMatchLaunch();$('workspace').hidden=true;$('signin').hidden=false;hideNotice();
 if(token)connect();
 else if(localMode()){prepareLocal();$('name').focus();}
 else $('name').focus();
}
$('saveServer').onclick=()=>{try{selectCoordinator($('server').value);}catch(e){showNotice(e.message);}};
$('useLocal').onclick=()=>{try{selectCoordinator(defaultUrl);}catch(e){showNotice(e.message);}};
$('server').value=url;
let updateBusy=false;
function displayUpdate(info){
 $('installedVersion').textContent='Installed '+info.version;
 $('buildLabel').textContent='DEVELOPMENT BUILD '+info.version;
 $('updateSource').textContent=info.origin||'Not configured';
 $('updateBranch').textContent=info.branch?'Branch: '+info.branch:'';
 const scheduled=!!info.scheduled;
 $('updateStatus').textContent=info.message+(scheduled?' Update queued for the next launch.':'');
 $('updateDetails').textContent=[info.latestVersion?'Remote version: '+info.latestVersion:null,info.commit?'Commit: '+info.commit.slice(0,12):null,info.checkedAt?'Checked '+new Date(info.checkedAt).toLocaleString():null].filter(Boolean).join(' · ');
 $('trustSource').hidden=!info.origin||info.trusted;
 $('checkUpdates').hidden=!info.trusted;
 $('scheduleUpdate').hidden=!info.canSchedule||info.auto===true;
 $('cancelUpdate').hidden=!scheduled;
 $('autoUpdateRow').hidden=!info.trusted;
 $('autoUpdates').checked=!!info.auto;
 $('updatesButton').textContent=info.state==='available'?'Updates available':'Updates';
 $('updateHelp').textContent=info.state==='not_checkout'?'This version was extracted from a ZIP. Clone the trusted Git repository once to enable updates; see the README.':info.state==='no_git'?'Install Git for Windows, then reopen Rally.':'Updates are installed before the desktop opens. Close and reopen through Start Rally.cmd or npm run desktop to apply a queued build. Local settings and the match database are not replaced.';
}
async function updateAction(method,...args){
 if(updateBusy)return;updateBusy=true;
 const controls=['trustSource','checkUpdates','scheduleUpdate','cancelUpdate','autoUpdates'];
 controls.forEach(id=>$(id).disabled=true);
 if(method==='updateCheck')$('updateStatus').textContent='Checking the trusted release branch…';
 try{displayUpdate(await api[method](...args));}
 catch(error){$('updateStatus').textContent=error.message||String(error);try{const info=await api.updateStatus();$('autoUpdates').checked=!!info.auto;}catch{}}
 finally{updateBusy=false;controls.forEach(id=>$(id).disabled=false);}
}

async function init(){
 if(directFile()){showNotice('Open the desktop app with npm run desktop, or start the coordinator with npm start and visit http://127.0.0.1:4317/. Do not open index.html directly.');return;}
 $('useLocal').hidden=!api;
 games=api?await api.games():await (await fetch('games.json')).json();
 if(api){
  $('updatesButton').hidden=false;
  $('updatesButton').onclick=()=>{$('updatesPanel').hidden=!$('updatesPanel').hidden;if(!$('updatesPanel').hidden){$('settings').hidden=true;updateAction('updateStatus');}};
  $('trustSource').onclick=()=>updateAction('updateTrust');
  $('checkUpdates').onclick=()=>updateAction('updateCheck');
  $('scheduleUpdate').onclick=()=>updateAction('updateSchedule');
  $('cancelUpdate').onclick=()=>updateAction('updateUnschedule');
  $('autoUpdates').onchange=e=>updateAction('updateAuto',e.target.checked);
  updateAction('updateStatus');
  $('environment').textContent='Desktop · local manifest';installations=await api.installations();clientFiles=await api.clients();$('desktopSettings').hidden=false;
  if(api.discover)void scanLibrary(false);
  const monitors=await api.monitors();$('monitor').innerHTML=monitors.map(m=>'<option value="'+m.id+'" '+(m.selected?'selected':'')+'>'+escapeHtml(m.label)+'</option>').join('');
  $('monitor').onchange=()=>api.setMonitor($('monitor').value);
  api.onPrepare(index=>{if([0,1].includes(index))doAction('copy-setup:'+index);});api.onJoin(()=>doAction('loaded'));processTimer=setInterval(checkProcess,1500);
 }else{
  try{demoInstalled=JSON.parse(localStorage.getItem('rally-demo')||'[]').filter(id=>game(id));}catch{demoInstalled=[];}
 }
 if(token)connect();
 else if(localMode())prepareLocal();
}
$('identityHelp').innerHTML='Saved identity stays on this device. <button id="resetIdentity" class="subtle" type="button">Reset identity</button>';
$('resetIdentity').onclick=()=>{if(confirm('Forget this local identity? Your existing XP will remain on the coordinator but cannot be accessed without the token.')){disconnectCurrent();localStorage.removeItem(tokenKey());token=null;profile=lobby=null;running=false;simulatedSoloId=null;resetMatchLaunch();$('workspace').hidden=true;$('signin').hidden=false;hideNotice();}};
init().catch(e=>showNotice(e.message));

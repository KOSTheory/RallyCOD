// The renderer can request only narrow operations. No arbitrary shell commands,
// remote URLs, scripts, memory reads, injections, or filesystem reads are exposed.
const {app,BrowserWindow,ipcMain,dialog,screen,clipboard}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFile}=require('node:child_process');
const {isIP}=require('node:net');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const {providerPlan}=require('./providers.cjs');
const games=require('../public/games.json');
const {matchPlan,launchPlannedMatch,singleMatchCommand}=require('./match-launch.cjs');
const {gameProcessState}=require('./game-process.cjs');
const {LocalCoordinator}=require('./local-coordinator.cjs');
const localCoordinator=new LocalCoordinator();
const {UpdateManager}=require('../scripts/git-updater.cjs');
const updater=new UpdateManager();
const root=path.join(__dirname,'..','public');
let main,overlay,monitorId,settingsPath,settings={paths:{},clients:{}},overlayState={};
function save(){
 fs.mkdirSync(path.dirname(settingsPath),{recursive:true});
 const tmp=settingsPath+'.tmp';fs.writeFileSync(tmp,JSON.stringify(settings,null,2));fs.renameSync(tmp,settingsPath);
}
function adapter(id){const g=games.find(g=>g.id===id);if(!g)throw Error('Unknown game.');return g;}
function verify(id,filename){
 const g=adapter(id);
 if(typeof filename!=='string'||!path.isAbsolute(filename)||!g.executables.some(n=>n.toLowerCase()===path.basename(filename).toLowerCase()))throw Error('Select the matching multiplayer executable: '+g.executables.join(', '));
 const real=fs.realpathSync(filename);if(!fs.statSync(real).isFile()||!g.executables.some(n=>n.toLowerCase()===path.basename(real).toLowerCase()))throw Error('Invalid executable.');
 return real;
}
function installations(){
 const result={};
 for(const g of games){try{result[g.id]=verify(g.id,settings.paths[g.id]);}catch{}}
 return result;
}
async function gameStatus(id){
 const g=adapter(id);
 if(process.platform!=='win32'||!installations()[id])return 'not-running';
 const tasklist=path.join(process.env.SystemRoot||'C:\\Windows','System32','tasklist.exe');
 return gameProcessState(g,async exe=>{
  const {stdout}=await exec(tasklist,['/FI','IMAGENAME eq '+exe,'/FO','CSV','/NH'],{windowsHide:true,timeout:3000,maxBuffer:256*1024});
  return stdout;
 });
}
async function running(id){return await gameStatus(id)==='multiplayer-process';}
function authorize(event,win){if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized IPC request.');}
function handle(name,fn){ipcMain.handle(name,(event,...args)=>{authorize(event,main);return fn(...args);});}
function lock(win){
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
}
function placeOverlay(){
 if(!overlay)return;
 const d=screen.getAllDisplays().find(d=>String(d.id)===monitorId)||screen.getPrimaryDisplay();
 const w=Math.min(620,d.workArea.width),h=114;
 overlay.setBounds({x:d.workArea.x+Math.round((d.workArea.width-w)/2),y:d.workArea.y+12,width:w,height:h});
}
function setOverlay(state){
 const g=games.find(g=>g.short===state?.game);
 const mode=g?.modes.find(m=>m.id===state?.mode);
 const selection=mode?.maps.includes(state?.map)?mode.name+' · '+state.map:'';
 const prepare=!!(state?.community!==true&&g?.setup.strategy==='console-after-menu'&&selection&&state?.visible===true&&state?.host===true&&state?.sessionUp!==true&&state?.simulated!==true);
 overlayState={menuConfirmed:state?.menuConfirmed===true,community:state?.community===true?g?.community:null,prepare,setupStep:prepare&&[1,2].includes(state?.setupStep)?state.setupStep:0,visible:state?.visible===true,ready:state?.ready===true,game:g?.short||'',selection,host:state?.host===true,sessionUp:state?.sessionUp===true,test:state?.test===true,simulated:state?.test===true&&state?.simulated===true};
 if(!overlay)return;
 if(overlayState.visible){
   placeOverlay();overlay.webContents.send('overlay-state',overlayState);
   if(!overlay.isVisible())overlay.showInactive();
 }else overlay.hide();
}
async function createWindows(){
 const webPreferences={contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true};
 main=new BrowserWindow({width:1230,height:800,minWidth:720,minHeight:560,backgroundColor:'#10151c',title:'Rally — Classic Multiplayer',webPreferences:{...webPreferences,preload:path.join(__dirname,'preload.cjs')}});
 overlay=new BrowserWindow({width:620,height:114,show:false,frame:false,alwaysOnTop:true,skipTaskbar:true,resizable:false,backgroundColor:'#19212b',webPreferences:{...webPreferences,preload:path.join(__dirname,'overlay-preload.cjs')}});
 lock(main);lock(overlay);
 await overlay.loadFile(path.join(__dirname,'overlay.html'));
 overlay.webContents.on('did-finish-load',()=>overlay.webContents.send('overlay-state',overlayState));
 main.on('closed',()=>{main=null;if(overlay&&!overlay.isDestroyed())overlay.close();overlay=null;app.quit();});
 overlay.on('closed',()=>{overlay=null;});
 await main.loadFile(path.join(root,'index.html'));
}
app.whenReady().then(async()=>{
 settingsPath=path.join(app.getPath('userData'),'installations.json');
 try{const parsed=JSON.parse(fs.readFileSync(settingsPath,'utf8'));settings={clients:parsed.clients||{},paths:parsed.paths||{},monitor:parsed.monitor};}catch{}
 monitorId=settings.monitor||String(screen.getPrimaryDisplay().id);
 // The bundled renderer may request startup of the fixed local coordinator.
 // Other URLs remain manually configured shared coordinators.
 handle('ensure-coordinator',()=>localCoordinator.ensure());
 handle('update-status',()=>updater.status());
 handle('update-check',()=>updater.check());
 handle('update-trust',async()=>{
  const info=await updater.inspect();
  if(!info.origin)throw Error(info.message);
  const result=await dialog.showMessageBox(main,{type:'warning',title:'Trust update repository?',message:'Trust this source for Rally software updates?',detail:info.origin+'\nBranch: '+info.branch+'\n\nUpdates run code from this branch on your device. Only approve a repository you control or explicitly trust.',buttons:['Cancel','Trust repository'],defaultId:0,cancelId:0});
  if(result.response!==1)return updater.status();
  return updater.trust(info.origin,info.branch);
 });
 handle('update-auto',value=>updater.setAuto(value));
 handle('update-schedule',()=>updater.schedule());
 handle('update-unschedule',()=>updater.unschedule());
 handle('games',()=>games);
 handle('installations',()=>installations());
 handle('choose',async id=>{
  const g=adapter(id);
  if(process.platform!=='win32')throw Error('Desktop executable launching is supported on Windows only.');
  const chosen=await dialog.showOpenDialog(main,{title:'Select '+g.title+' multiplayer executable',properties:['openFile'],filters:[{name:'Game executable',extensions:['exe']}]});
  if(!chosen.canceled){settings.paths[id]=verify(id,chosen.filePaths[0]);save();}
  return installations();
 });
 handle('remove',id=>{adapter(id);delete settings.paths[id];delete settings.clients[id];save();return installations();});
 function configuredClients(){
  const out={},bases=installations();
  for(const g of games){
   try{out[g.id]=providerPlan(g.id,bases[g.id],settings.clients[g.id]).file;}catch{}
  }
  return out;
 }
 handle('clients',configuredClients);
 const {discover,steamRoots}=require('./discovery.cjs');
 const {randomUUID}=require('node:crypto');
 let candidates=new Map();
 handle('discover',async custom=>{
  const folders=[];
  if(custom){
   const choice=await dialog.showOpenDialog(main,{title:'Scan game or launcher folder',properties:['openDirectory']});
   if(choice.canceled)return null;
   folders.push(choice.filePaths[0]);
  }
  const clients=['desktop','downloads'].map(k=>app.getPath(k));
  for(const root of [process.env.LOCALAPPDATA,process.env.ProgramFiles,...clients.slice()].filter(Boolean)){
   clients.push(path.join(root,'Plutonium'));
  }
  const found=await discover({steam:await steamRoots(),folders,clients,bases:installations()});
  candidates=new Map(found.map(row=>[randomUUID(),row]));
  return Array.from(candidates,([key,row])=>({...row,key}));
 });
 handle('use-discovery',async key=>{
  const row=candidates.get(key);
  if(!row)throw Error('Scan again to refresh these results.');
  const {id,file,client}=row,g=adapter(id);
  const target=client?settings.clients:settings.paths;
  const answer=await dialog.showMessageBox(main,{type:'question',buttons:['Cancel','Use file'],cancelId:0,defaultId:0,
   message:'Use this '+(client?g.community+' launcher':'game')+' for '+g.short+'?',
   detail:file+'\n\nOnly choose files you trust. Rally checks filenames, not publisher signatures.'+(target[id]?'\nReplaces '+target[id]:'')});
  if(answer.response!==1)return false;
  const verified=client?providerPlan(id,installations()[id],file).file:verify(id,file);
  if(verified!==file||!fs.lstatSync(file).isFile())throw Error('File changed. Scan again.');
  const previous=target[id];
  target[id]=file;
  try{save();}catch(error){target[id]=previous;throw error;}
  return true;
 });
 handle('choose-client',async id=>{
  const g=adapter(id);
  if(!g.community)throw Error('Unsupported launcher.');
  const chosen=await dialog.showOpenDialog(main,{title:'Choose trusted '+g.community+' launcher',properties:['openFile'],filters:[{name:'Launcher',extensions:['exe']}]});
  if(!chosen.canceled){settings.clients[id]=providerPlan(id,installations()[id],chosen.filePaths[0]).file;save();}
  return configuredClients();
 });
 handle('remove-client',id=>{adapter(id);delete settings.clients[id];save();return configuredClients();});
 async function clientStatus(id){
  if(adapter(id).community!=='Plutonium'||process.platform!=='win32')return 'unavailable';
  const tasklist=path.join(process.env.SystemRoot,'System32','tasklist.exe');
  const {stdout}=await exec(tasklist,['/FI','IMAGENAME eq plutonium*','/FO','CSV','/NH'],{windowsHide:true,timeout:3000,maxBuffer:262144});
  return require('./game-process.cjs').plutoniumState(stdout);
 }
 handle('client-status',clientStatus);
 let opening=false;
 handle('open-client',async id=>{
  if(opening)throw Error('A launcher is already opening.');
  opening=true;
  try{
  const {file,args}=providerPlan(id,installations()[id],settings.clients[id]);
  if(await gameStatus(id)!=='not-running')throw Error('Close the original game before switching clients.');
  const status=await clientStatus(id).catch(()=>'unavailable');
  if(status==='launcher'||status==='client-process')return status;
  await new Promise((resolve,reject)=>{
   const child=spawn(file,args,{cwd:path.dirname(file),detached:true,stdio:'ignore',shell:false});
   child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});
  });
  return true;
  }finally{opening=false;}
 });
 handle('running',id=>running(id));
 handle('game-status',id=>gameStatus(id));
 async function spawnGame(id,args=[]){
  if(process.platform!=='win32')throw Error('Game launching is Windows-only.');
  const file=verify(id,settings.paths[id]);
  const status=await gameStatus(id);
  if(status==='multiplayer-process'||status==='campaign-process')return false;
  await new Promise((resolve,reject)=>{
   const child=spawn(file,args,{cwd:path.dirname(file),detached:true,stdio:'ignore',shell:false,windowsHide:false});
   child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});
  });return true;
 }
 handle('launch',async id=>{await spawnGame(id);return true;});
 handle('launch-match',async (id,mode,map,solo)=>{
  const plan=matchPlan(id,mode,map,solo);
  if(plan.strategy==='classic'&&!solo){
   const result=await dialog.showMessageBox(main,{type:'warning',title:'Start a local listen match?',message:plan.mode+' · '+plan.map,detail:'Only host on a trusted private network. Rally does not configure firewall rules, passwords, or port forwarding. If you prefer to set up a private game yourself, use Open game only.',buttons:['Cancel','Launch selected match'],defaultId:0,cancelId:0});
   if(result.response!==1)return {status:'cancelled'};
  }
  // WaW receives no startup arguments. Staging its match means copying
  // a locally generated command; this never executes the command or simulates input.
  return launchPlannedMatch(plan,spawnGame,value=>clipboard.writeText(value));
 });
 handle('copy-match-command',async (id,mode,map,solo,index)=>{
  const plan=matchPlan(id,mode,map,solo);
  const command=singleMatchCommand(plan,index);
  if(plan.strategy==='console-after-menu'&&!await running(id))throw Error('Wait for the multiplayer process and return to the multiplayer menu.');
  clipboard.writeText(command);return true;
 });
 handle('copy-connection',value=>{
  if(typeof value!=='string'||value.length>32)throw Error('Invalid endpoint.');
  const m=/^([0-9.]+):([0-9]{1,5})$/.exec(value);
  if(!m||isIP(m[1])!==4||+m[2]<1||+m[2]>65535)throw Error('Invalid endpoint.');
  clipboard.writeText('/connect '+m[1]+':'+Number(m[2]));return true;
 });
 handle('copy-code',code=>{if(typeof code!=='string'||!/^[A-F0-9]{10}$/.test(code))throw Error('Invalid code.');clipboard.writeText(code);return true;});
 handle('monitors',()=>screen.getAllDisplays().map((d,i)=>({id:String(d.id),label:'Monitor '+(i+1)+' · '+d.size.width+' × '+d.size.height,selected:String(d.id)===monitorId})));
 handle('set-monitor',id=>{if(!screen.getAllDisplays().some(d=>String(d.id)===id))throw Error('Unknown monitor.');monitorId=id;settings.monitor=id;save();placeOverlay();});
 handle('overlay',state=>setOverlay(state));
 ipcMain.on('overlay-prepare',(event,index)=>{authorize(event,overlay);if(overlayState.prepare&&main&&[0,1].includes(index)&&(index===0||overlayState.setupStep>=1))main.webContents.send('overlay-prepare',index);});
 ipcMain.on('overlay-join',event=>{authorize(event,overlay);if(overlayState.ready&&main)main.webContents.send('overlay-join');});
 screen.on('display-removed',placeOverlay);screen.on('display-metrics-changed',placeOverlay);
 await createWindows();
}).catch(error=>{dialog.showErrorBox('Rally could not start',String(error));app.quit();});
app.on('window-all-closed',()=>app.quit());
let quitState='open';
app.on('before-quit',event=>{
 if(quitState==='closed')return;
 event.preventDefault();
 if(quitState==='closing')return;
 quitState='closing';
 localCoordinator.close().finally(()=>{quitState='closed';app.quit();});
});

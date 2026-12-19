// Only the bundled adapter registry can define executable arguments.
// Never turn a lobby/host-supplied string into a console or shell command.
const games=require('../public/games.json');
function matchPlan(gameId,modeId,mapName,solo){
 if(typeof solo!=='boolean')throw Error('Invalid match scope.');
 const game=games.find(g=>g.id===gameId),mode=game?.modes.find(m=>m.id===modeId);
 if(!mode||!mode.maps.includes(mapName))throw Error('Invalid game, mode or map selection.');
 const plan={gameId,mode:mode.name,map:mapName,strategy:game.setup.strategy,menu:game.setup.menu,args:[],commands:[]};
 if(['classic','console-after-menu'].includes(plan.strategy)){
  const modeCode=game.setup.modeCodes[modeId],mapCode=game.setup.mapCodes[mapName];
  if(typeof modeCode!=='string'||!/^[a-z0-9_]+$/.test(modeCode)||typeof mapCode!=='string'||!/^mp_[a-z0-9_]+$/.test(mapCode))throw Error('Missing local match mapping.');
  // A listen server includes the local player, unlike a dedicated server.
  // Request loopback for practice; normal hosting uses the game's usual bind.
  // WaW retail reported an asset-pool crash during direct startup map loading.
  // Keep its launch identical to the normal menu launch until verified in-game.
  if(plan.strategy==='classic')plan.args=['+set','dedicated','0','+set','net_ip',solo?'127.0.0.1':'localhost','+set','g_gametype',modeCode,'+map',mapCode];
  plan.commands=['/g_gametype '+modeCode,'/map '+mapCode];
 }
 return plan;
}
// Called only after a locally initiated launch request is validated and approved.
async function launchPlannedMatch(plan,spawnGame,copyText){
 const started=await spawnGame(plan.gameId,plan.args);
 if(plan.strategy==='console-after-menu'){
  // The retail game crashed when mode and map were batched in one line.
  // Only stage the mode; the map is a separate, explicitly requested handoff.
  copyText(singleMatchCommand(plan,0));
  return {status:started?'menu-first':'already-open',setupStep:1};
 }
 return {status:started?(plan.strategy==='classic'?'arguments-sent':'manual'):'already-running'};
}
function singleMatchCommand(plan,index){
 if(![0,1].includes(index))throw Error('Choose one command at a time.');
 const value=plan.commands[index];
 const pattern=index===0?/^\/g_gametype [a-z0-9_]+$/:/^\/map mp_[a-z0-9_]+$/;
 if(typeof value!=='string'||/[;\r\n]/.test(value)||!pattern.test(value))throw Error('No valid single console command for this selection.');
 return value;
}
module.exports={matchPlan,launchPlannedMatch,singleMatchCommand};

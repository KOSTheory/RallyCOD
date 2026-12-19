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
module.exports={matchPlan};

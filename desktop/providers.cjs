const fs=require('node:fs');
const path=require('node:path');
const games=require('../public/games.json');
function providerPlan(id,base,launcher){
 const provider=games.find(g=>g.id===id)?.community;
 if(!provider||!base||typeof launcher!=='string'||!path.isAbsolute(launcher))throw Error('Configure the game and a supported launcher first.');
 const file=fs.realpathSync(launcher);
 const name=provider==='Plutonium'?'plutonium.exe':'alterware-launcher.exe';
 if(path.basename(file).toLowerCase()!==name||!fs.statSync(file).isFile())throw Error('Choose '+name);
 if(provider==='AlterWare'&&path.dirname(file)!==path.dirname(base))throw Error('Choose the AlterWare launcher in the configured game directory.');
 return {file,args:provider==='AlterWare'?['s1-mod']:[]};
}
module.exports={providerPlan};

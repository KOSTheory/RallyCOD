// Classify the local executable state from a tasklist CSV listing.
// A multiplayer process is NOT proof that its menu or assets are fully initialized.
function hasExecutable(csv,exe){
 return String(csv).split(/\r?\n/).some(line=>line.toLowerCase().startsWith('"'+exe.toLowerCase()+'",'));
}
async function gameProcessState(game,query){
 for(const name of game.executables){
  if(hasExecutable(await query(name),name))return 'multiplayer-process';
 }
 // WaW can open the campaign executable and switch into the MP executable.
 // Never mark the campaign as a multiplayer-ready process.
 if(game.id==='waw'&&hasExecutable(await query('CoDWaW.exe'),'CoDWaW.exe'))return 'campaign-process';
 return 'not-running';
}
module.exports={gameProcessState,hasExecutable};

'use strict';
// Electron >= 42 has an official first-run binary downloader. Check the
// installed JS package and its exact version, not path.txt or dist, which may
// legitimately be absent until the CLI runs.
const fs=require('node:fs');
const path=require('node:path');

function inspectElectron(root){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 const expected=manifest.devDependencies?.electron;
 if(typeof expected!=='string'||!/^\d+\.\d+\.\d+$/.test(expected))throw Error('Rally requires a pinned Electron version in package.json.');
 const pkgDir=path.join(root,'node_modules','electron');
 const cli=path.join(pkgDir,'cli.js');
 let installed=null;
 try{installed=JSON.parse(fs.readFileSync(path.join(pkgDir,'package.json'),'utf8')).version||null;}catch{}
 return {expected,installed,cli,ready:installed===expected&&fs.existsSync(cli)&&fs.existsSync(path.join(pkgDir,'index.js'))&&fs.existsSync(path.join(pkgDir,'install.js'))};
}
async function ensureElectron(root,{install,log=console.log}={}){
 let status=inspectElectron(root);
 if(status.ready)return status.cli;
 if(typeof install!=='function')throw Error('Run npm install --no-package-lock in the launcher folder.');
 log('Electron '+status.expected+' is required. '+(status.installed?'Installed '+status.installed+'. ':'')+'Preparing the correct runtime…');
 await install(root);
 status=inspectElectron(root);
 if(!status.ready)throw Error('The pinned Electron package is incomplete or outdated. Run npm install --no-package-lock, then retry.');
 return status.cli;
}
module.exports={inspectElectron,ensureElectron};

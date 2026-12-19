'use strict';
const {UpdateManager}=require('./git-updater.cjs');
const manager=new UpdateManager();
manager.check().then(info=>{
 console.log('Installed build:',info.version);
 if(info.origin)console.log('Source:',info.origin,'('+info.branch+')');
 if(info.latestVersion)console.log('Latest candidate:',info.latestVersion);
 console.log(info.message);
 if(info.state==='available')console.log('Open Updates in the desktop app to schedule this build or enable auto-update.');
}).catch(e=>{console.error(e.message);process.exitCode=1;});

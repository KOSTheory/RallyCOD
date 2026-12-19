const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('rallyOverlay',{onState:cb=>ipcRenderer.on('overlay-state',(_e,state)=>cb(state)),join:()=>ipcRenderer.send('overlay-join')});

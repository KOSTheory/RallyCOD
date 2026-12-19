window.rallyOverlay.onState(state=>{
 document.getElementById('game').textContent=(state.test?'Solo test · ':'Rally · ')+state.game;
 document.getElementById('selection').textContent=state.selection||'';
 document.getElementById('state').textContent=state.test?(state.ready?'Ready to continue test':state.simulated?'Simulated game readiness':'Verify map and mode in-game'):state.ready?'Ready to join':state.sessionUp?'Waiting for other players':state.host?'Verify map and mode in-game':'Waiting for host';
 const button=document.getElementById('join');
 button.textContent=state.test?"I'm Loaded / Continue Test":"I'm Loaded / Join Session";
 button.disabled=!state.ready;
});
document.getElementById('join').onclick=()=>window.rallyOverlay.join();

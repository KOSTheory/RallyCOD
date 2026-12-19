window.rallyOverlay.onState(state=>{
 document.getElementById('game').textContent=(state.test?'Solo test · ':'Rally · ')+state.game;
 document.getElementById('state').textContent=state.test?(state.ready?'Ready to continue test':state.simulated?'Simulated game readiness':'Game detected · mark test ready'):state.ready?'Ready to join':state.sessionUp?'Waiting for other players':'Waiting for host';
 const button=document.getElementById('join');
 button.textContent=state.test?"I'm Loaded / Continue Test":"I'm Loaded / Join Session";
 button.disabled=!state.ready;
});
document.getElementById('join').onclick=()=>window.rallyOverlay.join();

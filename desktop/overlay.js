window.rallyOverlay.onState(state=>{
 document.getElementById('game').textContent='Rally · '+state.game;
 document.getElementById('state').textContent=state.ready?'Ready to join':state.sessionUp?'Waiting for other players':'Waiting for host';
 document.getElementById('join').disabled=!state.ready;
});
document.getElementById('join').onclick=()=>window.rallyOverlay.join();

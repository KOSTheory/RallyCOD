import {randomBytes,randomUUID} from 'node:crypto';
import {games,gameById,sharedClients,optionsFor,endpoint,invitation} from './registry.mjs';
const required=(condition,msg)=>{if(!condition)throw Error(msg);};
const votesComplete=l=>l.players.every(p=>Object.hasOwn(l.votes,p.id));
export class Coordinator {
  constructor(store){this.store=store;this.lobbies=new Map();this.memberships=new Map();}
  find(id){return this.lobbies.get(this.memberships.get(id));}
  snapshot(id){
    const l=this.find(id); if(!l)return null;
    return {...l,shared:sharedClients(l),options:optionsFor(l),votes:{...l.votes},requiredConfirmations:Math.floor(l.players.length/2)+1};
  }
  action(id,msg) {
    required(msg&&typeof msg==='object'&&!Array.isArray(msg),'Invalid request.');
    let l=this.find(id);
    const player=()=>l.players.find(p=>p.id===id);
    const owner=()=>required(l.ownerId===id,'Only the lobby leader can do that.');
    const host=()=>required(l.hostId===id,'Only the elected host can do that.');
    const phase=(...phases)=>required(phases.includes(l.phase),'That action is not available in this phase.');
    const manifest=()=>{
      required(Array.isArray(msg.installed)&&msg.installed.length<=games.length&&msg.installed.every(x=>gameById(x)),'Invalid game manifest.');
      return [...new Set(msg.installed)];
    };
    const clients=installed=>Object.fromEntries(installed.map(key=>{
      const choices=msg.clients===undefined?['original']:msg.clients?.[key];
      const allowed=['original',gameById(key).community].filter(Boolean);
      required(Array.isArray(choices)&&choices.length>0&&choices.length<=2&&choices.every(c=>allowed.includes(c))&&new Set(choices).size===choices.length,'Invalid launch provider.');
      return [key,[...choices]];
    }));
    const member=installed=>({clients:clients(installed),id,name:this.store.profile(id).name,installed,offer:null,loaded:false});
    switch(msg.type){
      case 'create':
      case 'create_test': {
        required(!l,'Leave the current lobby first.');const installed=manifest();
        const test=msg.type==='create_test';
        required(!test||installed.length>0,'Configure at least one installed game first.');
        let code;do{code=randomBytes(5).toString('hex').toUpperCase();}while(this.lobbies.has(code));
        l={id:randomUUID(),code,ownerId:id,test,phase:test?'vote_game':'queue',players:[member(installed)],votes:{},game:null,mode:null,map:null,hostId:null,connection:null,result:null,confirmed:[]};
        this.lobbies.set(code,l);this.memberships.set(id,code);return;
      }
      case 'join': {
        required(!l,'Leave the current lobby first.');const installed=manifest();
        required(typeof msg.code==='string','Enter a lobby code.');
        l=this.lobbies.get(msg.code.trim().toUpperCase());required(l&&!l.test&&l.phase==='queue','Lobby not found or already started.');
        required(l.players.length<8,'Lobby is full.');l.players.push(member(installed));this.memberships.set(id,l.code);return;
      }
      default: required(l,'Join or create a lobby first.');
    }
    switch(msg.type){
      case 'manifest': {phase('queue');const installed=manifest();Object.assign(player(),{installed,clients:clients(installed)});return;}
      case 'leave': {
        phase('queue','complete','cancelled');
        l.players=l.players.filter(p=>p.id!==id);this.memberships.delete(id);
        if(!l.players.length)this.lobbies.delete(l.code);
        else if(l.ownerId===id)l.ownerId=l.players[0].id;
        return;
      }
      case 'cancel': owner();required(!['complete','cancelled'].includes(l.phase),'Session already ended.');l.phase='cancelled';return;
      case 'start_solo': {
        owner();phase('queue');
        required(l.players.length===1,'Solo testing requires exactly one player. Leave your party first.');
        required(player().installed.length>0,'Configure at least one installed game first.');
        l.test=true;l.phase='vote_game';return;
      }
      case 'start': owner();phase('queue');required(l.players.length>=2,'At least two players are required.');
        l.phase='vote_game';if(!optionsFor(l).length){l.phase='queue';throw Error('No installed game is common to the entire lobby.');}return;
      case 'vote': {
        phase('vote_game','vote_mode','vote_map');const opts=optionsFor(l);
        required(opts.includes(msg.choice),'Vote is not an available option.');l.votes[id]=msg.choice;
        if(votesComplete(l)){
          const tally=choice=>Object.values(l.votes).filter(v=>v===choice).length;
          const winner=opts.reduce((a,b)=>tally(b)>tally(a)?b:a);
          if(l.phase==='vote_game'){l.game=winner;l.provider=sharedClients(l)[winner];l.phase='vote_mode';}
          else if(l.phase==='vote_mode'){l.mode=winner;l.phase='vote_map';}
          else{l.map=winner;l.phase='host_election';}
          l.votes={};
        }return;
      }
      case 'offer': {
        phase('host_election');required(typeof msg.volunteer==='boolean','Choose volunteer or pass.');
        if(msg.volunteer) required(Number.isFinite(msg.ping)&&msg.ping>=0&&msg.ping<=2000&&Number.isFinite(msg.upload)&&msg.upload>=0&&msg.upload<=10000,'Enter upload (0–10000 Mbps) and ping (0–2000 ms).');
        player().offer={volunteer:msg.volunteer,ping:msg.volunteer?msg.ping:null,upload:msg.volunteer?msg.upload:null};
        if(l.players.every(p=>p.offer!==null)){
          const candidates=l.players.filter(p=>p.offer.volunteer).sort((a,b)=>a.offer.ping-b.offer.ping||b.offer.upload-a.offer.upload||a.id.localeCompare(b.id));
          if(candidates.length){l.hostId=candidates[0].id;l.phase='handshake';}
        }return;
      }
      case 'fallback': {
        phase('handshake');host();
        required(!l.connection&&l.provider&&l.provider!=='original','Cannot switch this session.');
        required(l.players.every(p=>p.clients?.[l.game]?.includes('original')),'Every player must allow Original / Steam.');
        l.provider='original';
        return;
      }
      case 'session_up': {
        phase('handshake');host();required(!l.connection,'Session details are already locked.');
        if(l.test){l.connection={strategy:'test',value:'Solo practice'};return;}
        const strategy=l.provider==='Plutonium'?(l.game==='waw'?'friends':'invite'):gameById(l.game).connection;
        l.connection={strategy,value:strategy==='clipboard'?endpoint(msg.value):invitation(msg.value)};return;
      }
      case 'loaded': phase('handshake');required(l.connection,'Wait until the host confirms the session is up.');
        player().loaded=true;
        if(l.players.every(p=>p.loaded))l.phase='playing';
        return;
      case 'submit': {
        phase('playing','pending_results');host();
        required(Array.isArray(msg.winnerIds)&&msg.winnerIds.length<=l.players.length&&msg.winnerIds.every(x=>l.players.some(p=>p.id===x)),'Invalid winner list.');
        required(typeof msg.score==='string'&&/^\d{1,4}\s*[-:]\s*\d{1,4}$/.test(msg.score.trim()),'Enter a score such as 75 - 60.');
        l.result={score:msg.score.trim(),winnerIds:[...new Set(msg.winnerIds)],tier:3};l.confirmed=[];l.phase='pending_results';return;
      }
      case 'confirm': {
        phase('pending_results');required(!l.confirmed.includes(id),'You already confirmed.');
        const confirmed=[...l.confirmed,id];
        if(confirmed.length>l.players.length/2){if(!l.test)this.store.commit(l);l.phase='complete';}
        l.confirmed=confirmed;return;
      }
      default: throw Error('Unknown request.');
    }
  }
}

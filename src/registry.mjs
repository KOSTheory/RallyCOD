import {readFileSync} from 'node:fs';
import {isIP} from 'node:net';
export const games = JSON.parse(readFileSync(new URL('../public/games.json', import.meta.url), 'utf8'));
export const gameById = id => games.find(g => g.id === id);
export function endpoint(raw) {
  if (typeof raw !== 'string' || raw.length > 32) throw Error('Enter an IPv4 address and port, e.g. 192.168.1.10:28960.');
  const match = /^([0-9.]+):([0-9]{1,5})$/.exec(raw);
  if (!match || isIP(match[1]) !== 4 || +match[2] < 1 || +match[2] > 65535) throw Error('Invalid IPv4 address or port.');
  return match[1]+':'+Number(match[2]);
}
export function invitation(raw) {
  if (typeof raw !== 'string' || !/^[\p{L}\p{N} _.-]{1,40}$/u.test(raw.trim())) throw Error('Enter a valid host display name (letters, numbers, spaces, . _ -).');
  return raw.trim();
}
export const optionsFor = lobby => {
  if (lobby.phase === 'vote_game') return Object.keys(sharedClients(lobby));
  const g = gameById(lobby.game);
  if (lobby.phase === 'vote_mode') return g.modes.map(m=>m.id);
  if (lobby.phase === 'vote_map') return g.modes.find(m=>m.id===lobby.mode).maps;
  return [];
};

export function sharedClients(l){
 const result={};
 for(const g of games){
  if(!l.players.every(p=>p.installed.includes(g.id)))continue;
  const lists=l.players.map(p=>p.clients?.[g.id]??['original']);
  const client=lists[0].find(c=>lists.every(list=>list.includes(c)));
  if(client)result[g.id]=client;
 }
 return result;
}

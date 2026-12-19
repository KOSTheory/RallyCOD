import {DatabaseSync} from 'node:sqlite';
import {randomUUID, randomBytes, createHash} from 'node:crypto';
const hash = token=>createHash('sha256').update(token).digest('hex');
export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY, game TEXT, mode TEXT, map TEXT, score TEXT, winner_ids TEXT, played_at TEXT);
      CREATE TABLE IF NOT EXISTS participation(match_id TEXT REFERENCES matches(id), player_id TEXT REFERENCES profiles(id), xp INTEGER NOT NULL, won INTEGER NOT NULL, PRIMARY KEY(match_id,player_id));`);
  }
  create(name) {
    const id=randomUUID(), token=randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO profiles(id,token_hash,name) VALUES (?,?,?)').run(id,hash(token),name);
    return {id,token};
  }
  resume(token) {
    if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token)) return null;
    return this.db.prepare('SELECT id FROM profiles WHERE token_hash=?').get(hash(token))?.id;
  }
  profile(id) {
    const p=this.db.prepare('SELECT id,name,xp FROM profiles WHERE id=?').get(id);
    if(!p) return null;
    const history=this.db.prepare('SELECT m.id,m.game,m.mode,m.map,m.score,m.played_at,p.xp,p.won FROM participation p JOIN matches m ON p.match_id=m.id WHERE p.player_id=? ORDER BY m.played_at DESC LIMIT 25').all(id);
    const totals=this.db.prepare('SELECT count(*) AS matches,coalesce(sum(won),0) AS wins FROM participation WHERE player_id=?').get(id);
    return {...p,level:1+Math.floor(p.xp/500),...totals,history};
  }
  commit(lobby) {
    if(lobby.test===true)return; // Practice sessions must never award XP or enter match history.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r=lobby.result;
      const inserted=this.db.prepare('INSERT OR IGNORE INTO matches VALUES (?,?,?,?,?,?,?)').run(lobby.id,lobby.game,lobby.mode,lobby.map,r.score,JSON.stringify(r.winnerIds),new Date().toISOString());
      if(inserted.changes) for(const p of lobby.players) {
        const won=Number(r.winnerIds.includes(p.id)), xp=100+50*won;
        this.db.prepare('INSERT INTO participation VALUES (?,?,?,?)').run(lobby.id,p.id,xp,won);
        this.db.prepare('UPDATE profiles SET xp=xp+? WHERE id=?').run(xp,p.id);
      }
      this.db.exec('COMMIT');
    } catch(error) {this.db.exec('ROLLBACK'); throw error;}
  }
  close(){this.db.close();}
}

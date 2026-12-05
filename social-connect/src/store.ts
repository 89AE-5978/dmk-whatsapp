import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
export class Store {
  db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS messages(tenant TEXT, channel TEXT, peer TEXT, id TEXT, direction TEXT, text TEXT, media TEXT, at INTEGER, PRIMARY KEY(tenant,id));
      CREATE TABLE IF NOT EXISTS settings(tenant TEXT PRIMARY KEY, mode TEXT DEFAULT 'manual', stopped INTEGER DEFAULT 1);
      CREATE TABLE IF NOT EXISTS actions(tenant TEXT, key TEXT, user TEXT, peer TEXT, channel TEXT, kind TEXT, payload TEXT, state TEXT, at INTEGER, PRIMARY KEY(tenant,key));
      CREATE TABLE IF NOT EXISTS knowledge(tenant TEXT, kind TEXT, title TEXT, text TEXT);
      CREATE TABLE IF NOT EXISTS handoffs(tenant TEXT, channel TEXT, peer TEXT, reason TEXT, at INTEGER, PRIMARY KEY(tenant,channel,peer));`);
  }
  settings(t: string): any { return this.db.prepare('SELECT mode,stopped FROM settings WHERE tenant=?').get(t) || { mode:'manual', stopped:1 }; }
  configure(t: string, mode: string, stopped: boolean) { this.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?,?)').run(t,mode,+stopped); }
  ingest(t: string, channel: string, peer: string, id: string, text: string, media: unknown, at = Date.now()) {
    this.db.prepare('INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,?,?,?)').run(t,channel,peer,id,'in',text,JSON.stringify(media || null),at);
  }
  history(t: string, c: string, p: string, before: number, limit: number) { return this.db.prepare('SELECT * FROM messages WHERE tenant=? AND channel=? AND peer=? AND at<? ORDER BY at DESC LIMIT ?').all(t,c,p,before,limit); }
  conversations(t: string) { return this.db.prepare(`SELECT channel,peer,MAX(at) AS last_at FROM messages WHERE tenant=? GROUP BY channel,peer HAVING MAX(CASE WHEN direction='in' THEN at ELSE 0 END)>MAX(CASE WHEN direction='out' THEN at ELSE 0 END) ORDER BY last_at DESC LIMIT 100`).all(t); }
  audit(t: string) { return this.db.prepare('SELECT key,user,peer,channel,kind,payload,state,at FROM actions WHERE tenant=? ORDER BY at DESC LIMIT 100').all(t); }
  propose(t: string, user: string, key: string, channel: string, peer: string, kind: string, payload: unknown) {
    const p=payload as {replyTo?:string};
    if(channel.startsWith('baileys:')&&p.replyTo){const previous:any=this.db.prepare("SELECT * FROM actions WHERE tenant=? AND channel=? AND peer=? AND json_extract(payload,'$.replyTo')=?").get(t,channel,peer,p.replyTo);if(previous&&previous.key!==key)throw Error('Já existe uma ação para esta mensagem; consulte as atividades antes de criar outra resposta');}
    const existing: any = this.db.prepare('SELECT * FROM actions WHERE tenant=? AND key=?').get(t,key);
    if(existing) {
      if(existing.user!==user || existing.peer!==peer || existing.channel!==channel || existing.payload!==JSON.stringify(payload)) throw Error('Chave de idempotência já utilizada para outra ação');
      return existing;
    }
    this.db.prepare('INSERT INTO actions VALUES(?,?,?,?,?,?,?,?,?)').run(t,key,user,peer,channel,kind,JSON.stringify(payload),'pending',Date.now());
    return this.db.prepare('SELECT * FROM actions WHERE tenant=? AND key=?').get(t,key);
  }
  async deliver(t: string, key: string, send: (a:any)=>Promise<any>, max: number) {
    const a: any = this.db.prepare('SELECT * FROM actions WHERE tenant=? AND key=?').get(t,key);
    if(!a) throw Error('Proposta inexistente');
    if(a.state!=='pending') return {state:a.state,key};
    if(this.settings(t).stopped) throw Error('Envios interrompidos');
    if(this.db.prepare('SELECT 1 FROM handoffs WHERE tenant=? AND channel=? AND peer=?').get(t,a.channel,a.peer)) throw Error('Atendimento transferido para humano');
    const n: any = this.db.prepare("SELECT COUNT(*) AS n FROM actions WHERE tenant=? AND state IN ('sending','sent','uncertain') AND at>?").get(t,Date.now()-60000);
    if(n.n>=max) throw Error('Limite de envio por minuto atingido');
    // Reserva persistente antes da chamada externa: falhas ambíguas nunca são reenviadas automaticamente.
    if(!this.db.prepare("UPDATE actions SET state='sending',at=? WHERE tenant=? AND key=? AND state='pending'").run(Date.now(),t,key).changes) return {state:'sending',key};
    try {
      const result=await send(a);
      this.db.prepare("UPDATE actions SET state='sent' WHERE tenant=? AND key=?").run(t,key);
      this.db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?)').run(t,a.channel,a.peer,randomUUID(),'out',JSON.parse(a.payload).text || '[áudio]',null,Date.now());
      return {state:'sent',key,result};
    } catch { this.db.prepare("UPDATE actions SET state='uncertain' WHERE tenant=? AND key=?").run(t,key); throw Error('Envio sem confirmação. Conferir no canal antes de tentar outra chave.'); }
  }
}

import { z } from 'zod';
import type { Store } from './store.js';

const config = z.object({id:z.string().regex(/^[a-z0-9_-]{1,40}$/),tenant:z.string().min(1),subjects:z.array(z.string().min(1)).min(1),url:z.string().url(),tokenEnv:z.string().regex(/^[A-Z][A-Z0-9_]+$/)});
export type DmkConnection = z.infer<typeof config>;
export type DmkIdentity = {tenant:string;user:string};
export class Dmk {
  readonly configs:DmkConnection[];
  constructor(input:unknown, private store:Store, private request:typeof fetch=fetch) {
    this.configs=z.array(config).parse(input);
    const ids=new Set<string>();
    for(const c of this.configs){
      const u=new URL(c.url);
      if(u.username||u.password||u.search||u.hash||u.pathname!=='/api/public/dmk-connector/v1'||(u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','[::1]'].includes(u.hostname))))throw Error('URL DMK exige HTTPS ou loopback e caminho do protocolo');
      if(ids.has(c.tenant+':'+c.id))throw Error('Conexão DMK duplicada');ids.add(c.tenant+':'+c.id);
    }
    store.db.exec('CREATE TABLE IF NOT EXISTS bridge_events(tenant TEXT, connection TEXT, id INTEGER, payload TEXT, media BLOB, PRIMARY KEY(tenant,connection,id))');
  }
  allowed(i:DmkIdentity){return this.configs.filter(c=>c.tenant===i.tenant&&c.subjects.includes(i.user));}
  get(i:DmkIdentity,id:string){const c=this.allowed(i).find(c=>c.id===id);if(!c)throw Error('Conexão inexistente ou sem permissão');return c;}
  async call(c:DmkConnection,path:string,body?:unknown,bytes=false):Promise<any>{
    const token=process.env[c.tokenEnv];if(!token)throw Error('Credencial DMK não configurada');
    const r=await this.request(c.url+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json','X-DMK-Features':'routing,actions,purge'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error(`Conector DMK recusou operação (${r.status})`);
    if(!bytes)return r.json();
    // Limita também respostas sem Content-Length para não carregar anexos ilimitados.
    if(Number(r.headers.get('content-length')||0)>10*1024*1024)throw Error('Anexo acima de 10 MB');
    const reader=r.body?.getReader();if(!reader)throw Error('Anexo vazio');let size=0;const chunks:Uint8Array[]=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>10*1024*1024)throw Error('Anexo acima de 10 MB');chunks.push(value);}}finally{await reader.cancel();}
    return Buffer.concat(chunks);
  }
  // Somente conexão dedicada à IA: gravar -> confirmar. Nunca compartilhe a credencial de outro consumidor.
  async sync(c:DmkConnection){
    const page=await this.call(c,'/events');const ids:number[]=[];
    for(const event of page.events||[]){
      const existing=this.store.db.prepare('SELECT id FROM bridge_events WHERE tenant=? AND connection=? AND id=?').get(c.tenant,c.id,event.id);
      if(!existing){const media=event.type==='message'&&event.data?.media?await this.call(c,`/media/${event.id}`,undefined,true):null;
        this.store.db.prepare('INSERT OR IGNORE INTO bridge_events VALUES(?,?,?,?,?)').run(c.tenant,c.id,event.id,JSON.stringify(event),media);}
      ids.push(event.id);
    }
    if(ids.length)await this.call(c,'/ack',{ids});return page.status;
  }
  async list(i:DmkIdentity,id:string){const c=this.get(i,id);await this.sync(c);return this.call(c,'/conversations');}
  async history(i:DmkIdentity,id:string,peer:string,before?:string,limit=50){const c=this.get(i,id);const q=new URLSearchParams({to:peer,limit:String(limit)});if(before)q.set('before',before);return this.call(c,'/messages?'+q);}
  async unanswered(i:DmkIdentity,id:string){const list=await this.list(i,id);const conversations=[];for(const c of list.conversations||[]){if(c.owner&&!c.mine)continue;const h=await this.history(i,id,c.peer,undefined,1);const last=h.messages?.at(-1);if(last?.de==='cliente')conversations.push({...c,last_message_id:last.id});}return {connection:id,conversations};}
  async attachment(i:DmkIdentity,id:string,peer:string,messageId:string){
    const c=this.get(i,id),history=await this.history(i,id,peer,undefined,200),m=history.messages?.find((m:any)=>m.id===messageId);
    if(!m?.arquivo)throw Error('Anexo não encontrado entre as últimas 200 mensagens autorizadas');
    const bytes=await this.call(c,'/file?'+new URLSearchParams({path:m.arquivo.caminho}),undefined,true);
    return {mime:String(m.arquivo.tipo).split(';')[0],name:m.arquivo.nome,bytes};
  }
  async send(a:any){const id=a.channel.slice('baileys:'.length),c=this.get({tenant:a.tenant,user:a.user},id),p=JSON.parse(a.payload);await this.sync(c);
    if(a.kind!=='text')throw Error('Envio DMK disponível somente para texto nesta ferramenta');
    const history=await this.history({tenant:a.tenant,user:a.user},id,a.peer,undefined,1);
    if(p.replyTo && history.messages?.at(-1)?.id!==p.replyTo)throw Error('Conversa mudou desde a proposta; gere uma nova resposta');
    return this.call(c,'/send',{to:a.peer,text:p.text,request_id:'mcp_'+a.key});
  }
  async release(i:DmkIdentity,id:string,peer:string){return this.call(this.get(i,id),'/release',{to:peer});}
  async status(i:DmkIdentity){return Promise.all(this.allowed(i).map(async c=>{try{return {id:c.id,provider:'BAILEYS',status:await this.sync(c)};}catch{return {id:c.id,provider:'BAILEYS',status:'unavailable'};}}));}
}

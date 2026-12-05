export type Channel = { tenant:string; type:'whatsapp'|'instagram'|'messenger'; account:string; tokenEnv:string; appSecretEnv:string; verifyTokenEnv:string };
export class Channels {
  constructor(public configs:Channel[], private version:string) {
    const ids=new Set<string>();
    for(const c of configs) { const id=c.type+':'+c.account; if(ids.has(id)) throw Error('Conta Meta duplicada'); ids.add(id); }
  }
  get(t:string,c:string) { const cfg=this.configs.find(x=>x.tenant===t && x.type===c); if(!cfg) throw Error('Canal não autorizado'); return cfg; }
  async graph(c:Channel,path:string,body?:unknown) {
    const token=process.env[c.tokenEnv]; if(!token) throw Error('Token do canal não configurado');
    const r=await fetch(`https://graph.facebook.com/${this.version}/${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
    if(!r.ok) throw Error(`Meta recusou a operação (${r.status})`);
    return r.json();
  }
  async send(a:any) {
    const c=this.get(a.tenant,a.channel), p=JSON.parse(a.payload);
    if(c.type==='whatsapp') return this.graph(c,`${c.account}/messages`,{messaging_product:'whatsapp',to:a.peer,type:a.kind==='audio'?'audio':'text',...(a.kind==='audio'?{audio:{id:p.mediaId}}:{text:{body:p.text}})});
    return this.graph(c,`${c.account}/messages`,{recipient:{id:a.peer},message:a.kind==='audio'?{attachment:{type:'audio',payload:{attachment_id:p.mediaId}}}:{text:p.text}});
  }
  async status(t:string) { return Promise.all(this.configs.filter(c=>c.tenant===t).map(async c=>{try { await this.graph(c,`${c.account}?fields=id`); return {channel:c.type,connected:true}; } catch {return {channel:c.type,connected:false};}})); }
}

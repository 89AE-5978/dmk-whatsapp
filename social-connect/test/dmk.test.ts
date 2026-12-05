import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import express from 'express';
import {Dmk} from '../src/dmk.js';
import {Store} from '../src/store.js';
import {registerDmkTools} from '../src/dmk-tools.js';
const require=createRequire(import.meta.url);
test('MCP real sobre conector simulado: histórico, anexo, aprovação, isolamento, contexto e envio único',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dmk-mcp-')),key='a'.repeat(64);
 const app=require('../../conector.js').criarServidor({dataDir:dir,chaveAdmin:key,fabricaMotor:require('../../lib/motor-simulado.js'),simulado:true,log:{error(){}}});
 const store=new Store(':memory:');let client:Client|undefined;let mcpHttp:ReturnType<ReturnType<typeof express>['listen']>|undefined;
 t.after(async()=>{await client?.close();if(mcpHttp)await new Promise<void>(ok=>mcpHttp!.close(()=>ok()));await app.encerrar();store.db.close();rmSync(dir,{recursive:true,force:true});delete process.env.DMK_TEST_CONNECTION;});
 await new Promise<void>(ok=>app.servidor.listen(0,'127.0.0.1',ok));const url='http://127.0.0.1:'+app.servidor.address().port;
 async function request(path:string,body?:unknown,token=key){const r=await fetch(url+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});assert.equal(r.status,200);return r.json();}
 // Criação retorna 201: usar chamada direta neste passo.
 const created=await fetch(url+'/admin/v1/sessoes',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({nome:'IA',dono:'gestao'})});const session=await created.json();assert.equal(created.status,201);
 await request(`/admin/v1/sessoes/${session.id}/conectar`,{});await request(`/admin/v1/sessoes/${session.id}/simular-leitura-qr`,{telefone:'5581911110000'});
 const grantResponse=await fetch(url+`/admin/v1/sessoes/${session.id}/autorizacoes`,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({nome:'Claude IA',sistema:'ia',confirmado:true})});const grant=await grantResponse.json();
 const exchange=await request('/api/public/dmk-connector/v1/exchange',{code:grant.code,protocol:2},'');process.env.DMK_TEST_CONNECTION=exchange.token;
 const config={id:'ia',tenant:'a',subjects:['u'],url:url+'/api/public/dmk-connector/v1',tokenEnv:'DMK_TEST_CONNECTION'};
 const dmk=new Dmk([config],store),identity={tenant:'a',user:'u',scopes:new Set(['dmk:read','dmk:send','dmk:auto'])};
 assert.equal(dmk.allowed({tenant:'b',user:'u'}).length,0);assert.equal(dmk.allowed({tenant:'a',user:'outro'}).length,0);assert.throws(()=>dmk.get({tenant:'b',user:'u'},'ia'));
 await app.sessoes.motor.receber(session.id,{de:'5581999990001',nome:'Cliente',texto:'Qual o horário?',id:'MSG1',midia:{buffer:Buffer.from('imagem-teste'),mimetype:'image/jpeg',filename:'foto.jpg'}});
 // Exercita Streamable HTTP real em loopback; OAuth externo é homologado separadamente.
 const web=express();web.use(express.json());web.post('/mcp',async(q,r)=>{
   if(q.headers.authorization!=='Bearer teste-local'){r.sendStatus(401);return;}
   const s=new McpServer({name:'test',version:'1'});registerDmkTools(s,identity,dmk,store,true);
   const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
   r.on('close',()=>{void transport.close();void s.close();});await s.connect(transport);await transport.handleRequest(q,r,q.body);
 });web.all('/mcp',(_q,r)=>r.sendStatus(405));
 mcpHttp=await new Promise<any>(ok=>{const http=web.listen(0,'127.0.0.1',()=>ok(http));});
 const address=mcpHttp!.address();assert.ok(address&&typeof address!=='string');
 client=new Client({name:'test-client',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`),{requestInit:{headers:{Authorization:'Bearer teste-local'}}}));
 assert.equal((await client.listTools()).tools.length,8);
 const listed:any=await client.callTool({name:'dmk_unanswered',arguments:{connection:'ia'}});assert.ok(!listed.isError);const data=JSON.parse(listed.content[0].text).data;assert.equal(data.conversations[0].last_message_id,'MSG1');
 assert.equal((store.db.prepare('SELECT COUNT(*) AS n FROM bridge_events').get() as any).n,1);
 const attachment:any=await client.callTool({name:'dmk_attachment',arguments:{connection:'ia',peer:'5581999990001',messageId:'MSG1'}});assert.equal(attachment.content[0].type,'image');assert.equal(Buffer.from(attachment.content[0].data,'base64').toString(),'imagem-teste');
 const args={connection:'ia',peer:'5581999990001',key:randomUUID(),text:'Olá! Vou confirmar nosso horário.',replyTo:'MSG1'};
 const disabled:any=await client.callTool({name:'dmk_propose_text',arguments:args});assert.equal(disabled.isError,true);
 store.configure('a','assisted',false);
 const proposed:any=await client.callTool({name:'dmk_propose_text',arguments:args});assert.ok(!proposed.isError);assert.equal(app.sessoes.motor.enviados.length,0);
 await store.deliver('a',args.key,a=>dmk.send(a),10);await store.deliver('a',args.key,a=>dmk.send(a),10);assert.equal(app.sessoes.motor.enviados.length,1);
 assert.throws(()=>store.propose('a','u',randomUUID(),'baileys:ia',args.peer,'text',{text:'Outra',replyTo:'MSG1'}));
 const after:any=await client.callTool({name:'dmk_unanswered',arguments:{connection:'ia'}});assert.equal(JSON.parse(after.content[0].text).data.conversations.length,0);
 await app.sessoes.motor.receber(session.id,{de:'5581999990001',texto:'Obrigada',id:'MSG2'});
 const stale=randomUUID();store.propose('a','u',stale,'baileys:ia',args.peer,'text',{text:'Resposta anterior',replyTo:'MSG2'});
 await app.sessoes.motor.receber(session.id,{de:'5581999990001',texto:'Espere',id:'MSG3'});
 await assert.rejects(store.deliver('a',stale,a=>dmk.send(a),10));assert.equal(app.sessoes.motor.enviados.length,1);
 const automaticArgs={...args,key:randomUUID(),replyTo:'MSG3',text:'Certo, vou aguardar.'};
 assert.equal((await client.callTool({name:'dmk_send_text',arguments:automaticArgs})).isError,true);
 store.configure('a','automatic',false);
 assert.ok(!(await client.callTool({name:'dmk_send_text',arguments:automaticArgs})).isError);
 await client.callTool({name:'dmk_send_text',arguments:automaticArgs});assert.equal(app.sessoes.motor.enviados.length,2);
 const handoff=await client.callTool({name:'dmk_handoff',arguments:{connection:'ia',peer:args.peer,reason:'Cliente pediu humano'}});assert.ok(!handoff.isError);
 await app.sessoes.motor.receber(session.id,{de:'5581999990001',texto:'Quero falar com atendente',id:'MSG4'});
 assert.equal((await client.callTool({name:'dmk_send_text',arguments:{...automaticArgs,key:randomUUID(),replyTo:'MSG4'}})).isError,true);assert.equal(app.sessoes.motor.enviados.length,2);
});

'use strict';
// Exercita a função HTTP realmente entregue ao navegador, com respostas simuladas.
// Regressão: o 401 de TOTP inválido não pode apagar o acesso usado no cadastro.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function apiComResposta401(){
 const source=fs.readFileSync(path.join(__dirname,'../publico/painel.js'),'utf8');
 const start=source.indexOf('async function api('),end=source.indexOf('  const chamar',start);
 assert.ok(start>=0&&end>start);let saidas=0;
 const api=vm.runInNewContext(source.slice(start,end)+'; api',{
   chave:'credencial-de-laboratorio',entrar:()=>{saidas++;},Error,
   fetch:async()=>({status:401,ok:false,json:async()=>({error:'Código inválido'})}),
 });
 return {api,saidas:()=>saidas};
}
test('painel: permite corrigir TOTP inválido sem encerrar a sessão de cadastro',async()=>{
 const {api,saidas}=apiComResposta401();
 await assert.rejects(api('POST','/auth/confirm',{password:'teste',code:'000000'}),/Código inválido/);
 assert.equal(saidas(),0);
});
test('painel: sessão administrativa expirada continua voltando para o login',async()=>{
 const {api,saidas}=apiComResposta401();
 await assert.rejects(api('GET','/sessoes'),/Acesso inválido ou expirado/);
 assert.equal(saidas(),1);
});

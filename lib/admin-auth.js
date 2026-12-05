'use strict';
// TOTP RFC 6238 (Google Authenticator), senha pessoal e sessões curtas.
// O segredo é cifrado com chave derivada de admin.key; nunca enviado após o cadastro.
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const fail = (message, status = 401) => Object.assign(Error(message), { status });
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buffer) { let bits=0,value=0,out=''; for(const b of buffer){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out; }
function decode(secret) { let bits=0,value=0,out=[];for(const c of secret){const n=alphabet.indexOf(c);if(n<0)throw Error('Segredo inválido');value=(value<<5)|n;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out); }
function totp(secret, step) {const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(step));const mac=crypto.createHmac('sha1',decode(secret)).update(b).digest(),o=mac[19]&15;return String((mac.readUInt32BE(o)&0x7fffffff)%1000000).padStart(6,'0');}
module.exports = function createAuth({dataDir,adminKey,now=Date.now}) {
 const file=path.join(dataDir,'admin-auth.json'),key=crypto.createHash('sha256').update('dmk-admin-totp:'+adminKey).digest();
 let state=null,pending=null;const sessions=new Map(), attempts=new Map();
 if(fs.existsSync(file))state=JSON.parse(fs.readFileSync(file,'utf8')); // falha fechada se o arquivo estiver corrompido
 const save=()=>{fs.mkdirSync(dataDir,{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});fs.renameSync(file+'.tmp',file);};
 const encrypt=(s)=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([c.update(s,'utf8'),c.final()]);return {iv:iv.toString('hex'),tag:c.getAuthTag().toString('hex'),data:data.toString('hex')};};
 const secret=()=>{const e=state.secret,c=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'hex'));c.setAuthTag(Buffer.from(e.tag,'hex'));return Buffer.concat([c.update(Buffer.from(e.data,'hex')),c.final()]).toString('utf8');};
 const password=(p,salt)=>crypto.scryptSync(String(p),salt,32).toString('hex');
 function throttle(ip) {const id=String(ip),t=attempts.get(id);if(t&&t.until>now()&&t.n>=5)throw fail('Muitas tentativas. Aguarde 5 minutos.',429);if(attempts.size>1000){for(const [k,v]of attempts)if(v.until<=now())attempts.delete(k);if(attempts.size>1000)throw fail('Muitas tentativas.',429);}attempts.set(id,{n:t&&t.until>now()?t.n+1:1,until:now()+300000});}
 function stepFor(s,code,last=-1){if(!/^\d{6}$/.test(String(code)))return -1;const step=Math.floor(now()/30000);for(const n of [step,step-1,step+1])if(n>last&&same(totp(s,n),code))return n;return -1;}
 function issue() {for(const [k,v]of sessions)if(v<=now())sessions.delete(k);if(sessions.size>=100)sessions.delete(sessions.keys().next().value);const token=crypto.randomBytes(32).toString('hex');sessions.set(hash(token),now()+3600000);return {token,expiresIn:3600};}
 const enabled=()=>!!state?.secret;
 const authorized=token=>{const expiry=sessions.get(hash(token));return !!expiry&&expiry>now();};
 const canSetup=given=>state ? !enabled()&&authorized(given) : same(given,adminKey);
 const validPassword=p=>!!state&&typeof p==='string'&&p.length<=128&&same(password(p,state.salt),state.password);
 function verify(p,code,ip){
   throttle(ip);
   if(!validPassword(p))throw fail('Senha ou código inválido');
   if(!enabled())return;
   if(typeof code!=='string'||code.length>100)throw fail('Senha ou código inválido');
   const step=stepFor(secret(),code,state.last),recovery=state.recovery.indexOf(hash(code));
   if(step<0&&recovery<0)throw fail('Senha ou código inválido');
   if(step>=0)state.last=step;else state.recovery.splice(recovery,1);
 }
 return {
  enabled,
  configured:()=>!!state,
  authorized,
  logout(token){sessions.delete(hash(token));},
  begin(given,ip){
    throttle(ip);if(!canSetup(given))throw fail('Cadastro não autorizado');
    if(!pending||pending.until<=now()||pending.owner!==hash(given))pending={secret:base32(crypto.randomBytes(20)),until:now()+600000,owner:hash(given)};
    const s=pending.secret;return {secret:s,uri:`otpauth://totp/DMK%20Zap?secret=${s}&issuer=DMK%20Zap&algorithm=SHA1&digits=6&period=30`};
  },
  confirm(given,p,code,ip){
    throttle(ip);if(!canSetup(given)||!pending||pending.until<now()||pending.owner!==hash(given))throw fail('Cadastro expirado ou não autorizado');
    if(typeof p!=='string'||p.length<12||p.length>128)throw fail('Use uma senha pessoal de 12 a 128 caracteres.',400);
    if(state&&!validPassword(p))throw fail('Informe sua senha pessoal atual');
    const step=stepFor(pending.secret,code);if(step<0)throw fail('Código inválido');
    const salt=state?.salt||crypto.randomBytes(16).toString('hex'),recovery=Array.from({length:8},()=>crypto.randomBytes(12).toString('hex'));
    state={secret:encrypt(pending.secret),salt,password:state?.password||password(p,salt),last:step,recovery:recovery.map(hash)};
    save();pending=null;sessions.clear();attempts.delete(String(ip));return {...issue(),recovery};
  },
  login(p,code,ip){verify(p,code,ip);save();attempts.delete(String(ip));return issue();},
  disable(given,p,code,ip){
    if(!authorized(given)||!enabled())throw fail('Entre novamente para desativar o autenticador');
    verify(p,code,ip);
    // Preserva a senha; elimina o segredo TOTP e os códigos de recuperação antigos.
    state={salt:state.salt,password:state.password};save();pending=null;sessions.clear();attempts.delete(String(ip));
    return {...issue(),totp:false,password:true};
  }
 };
};
module.exports.totp=totp;

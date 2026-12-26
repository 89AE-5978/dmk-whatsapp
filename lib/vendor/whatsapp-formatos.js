'use strict';
// Mensagens "de empresa" do WhatsApp (conector 1.3.4; o mesmo arquivo vive no DMK Prisma, mod 1.523): interativas, com botões, listas, modelos e enquetes — o formato
// que concessionárias, bancos e lojas usam (ex.: a Celpe/Neoenergia) —, além de contatos e localizações.
// Antes viravam "Visualização deste formato indisponível". Aqui cada uma vira:
//   estrutura(m): um objeto pequeno e padronizado (título, corpo, rodapé, opções, contatos, local) para o chat
//                 desenhar como cartão;
//   texto(m):     o mesmo conteúdo em texto simples, para sistemas que só mostram texto, busca e citação.
// limpar(r) confere e apara uma estrutura recebida de fora (o conector é outro serviço): nada passa sem conferir.
// Funções puras (recebem o conteúdo já desembrulhado da mensagem) para testar sem o Baileys.
const aleatorio=n=>require('node:crypto').randomBytes(n);
const limpo=v=>String(v??'').replace(/\r/g,'').trim();
const json=v=>{try{const o=JSON.parse(String(v||''));return o&&typeof o==='object'?o:{}}catch{return {}}};
const anexo=h=>h?.imageMessage?'imagem':h?.videoMessage?'vídeo':h?.documentMessage?'documento':h?.locationMessage?'localização':'';
const TIPOS_BOTAO={cta_url:'link',cta_copy:'copiar',cta_call:'ligar',quick_reply:'resposta',single_select:'lista'};
// Botão de fluxo nativo: o rótulo e o destino vêm num JSON em texto.
// DMK WhatsApp (1.3.21): botão de pagamento (payment_info / review_and_pay, o Pix de bancos e lojas) vira "copiar a
// chave Pix" com o valor; e nome técnico sem rótulo vira um nome legível, nunca o identificador cru ("payment_info").
const NOMES={cta_url:'Abrir link',cta_copy:'Copiar código',cta_call:'Ligar',cta_reminder:'Lembrete',quick_reply:'Responder',single_select:'Ver opções',payment_info:'Pagamento',review_and_pay:'Revisar e pagar',review_order:'Ver pedido',order_details:'Detalhes do pedido',send_location:'Enviar localização',address_message:'Informar endereço',galaxy_message:'Formulário',mpm:'Ver produtos',catalog_message:'Ver catálogo',open_webview:'Abrir página'};
const nomeLegivel=v=>/^[a-z]+(_[a-z0-9]+)+$/.test(v)?NOMES[v]||'Ação do WhatsApp':v;
function pagamento(b){const p=json(b?.buttonParamsJson),pix=(p.payment_settings||[]).map(x=>x?.pix_static_code).find(x=>x?.key),t=p.total_amount,valor=t&&Number(t.value)>0?(Number(t.value)/(Number(t.offset)>0?Number(t.offset):100)).toLocaleString('pt-BR',{style:'currency',currency:String(p.currency||'BRL')}):'';
 if(pix)return {rotulo:'Copiar chave Pix'+(pix.merchant_name?' · '+limpo(pix.merchant_name):''),tipo:'copiar',valor:limpo(pix.key),descricao:valor?'Valor: '+valor:''};
 return {rotulo:NOMES[b?.name]+(valor?' · '+valor:''),tipo:'resposta'}}
function botaoNativo(b){if(['payment_info','review_and_pay'].includes(b?.name))return pagamento(b);const p=json(b?.buttonParamsJson),rotulo=nomeLegivel(limpo(p.display_text||p.title||b?.name));if(!rotulo)return null;const linhas=(p.sections||[]).flatMap(s=>(s.rows||[]).map(r=>limpo(r.title))).filter(Boolean),valor=limpo(p.url||p.copy_code||p.phone_number);return {rotulo,tipo:TIPOS_BOTAO[b?.name]||(p.url?'link':p.copy_code?'copiar':p.phone_number?'ligar':linhas.length?'lista':'resposta'),valor,linhas}}
const interativa=(i,tipo='interativa')=>{const h=i.header||{},cartoes=(i.carouselMessage?.cards||[]).map(c=>limpo(c.header?.title||c.body?.text)).filter(Boolean);return {tipo,titulo:h.title||h.subtitle,corpo:i.body?.text||(cartoes.length?cartoes.join('\n'):''),rodape:i.footer?.text,midia:anexo(h),opcoes:(i.nativeFlowMessage?.buttons||[]).map(botaoNativo)}};
function modelo(t){if(t.interactiveMessageTemplate)return interativa(t.interactiveMessageTemplate,'modelo');const h=t.hydratedTemplate||t.hydratedFourRowTemplate||t.fourRowTemplate;if(!h)return null;return {tipo:'modelo',titulo:h.hydratedTitleText,corpo:h.hydratedContentText,rodape:h.hydratedFooterText,midia:anexo(h),opcoes:(h.hydratedButtons||[]).map(b=>{const u=b.urlButton,c=b.callButton,q=b.quickReplyButton;return u?{rotulo:u.displayText,tipo:'link',valor:u.url}:c?{rotulo:c.displayText,tipo:'ligar',valor:c.phoneNumber}:{rotulo:q?.displayText,tipo:'resposta'}})}}
// Cartão de contato (vCard): nome e telefones (o número do WhatsApp vem no parâmetro waid quando existe).
function contato(c){const v=String(c?.vcard||''),tel=[...v.matchAll(/^(?:item\d+\.)?TEL[^:\n]*:(.+)$/gim)].map(m=>{const w=/waid=(\d{8,15})/i.exec(m[0]);return w?'+'+w[1]:limpo(m[1])}).filter(Boolean);return {nome:limpo(c?.displayName)||limpo((/^FN:(.+)$/im.exec(v)||[])[1])||'Contato',telefones:[...new Set(tel)]}}
function bruta(m={}){
 if(m.interactiveMessage)return interativa(m.interactiveMessage);
 if(m.templateMessage)return modelo(m.templateMessage);
 if(m.buttonsMessage){const b=m.buttonsMessage;return {tipo:'botoes',titulo:b.headerText||b.text,corpo:b.contentText,rodape:b.footerText,midia:anexo(b),opcoes:(b.buttons||[]).map(x=>({rotulo:x.buttonText?.displayText,tipo:'resposta'}))}}
 if(m.listMessage){const l=m.listMessage;return {tipo:'lista',titulo:l.title,corpo:l.description,rodape:l.footerText,rotulo_opcoes:l.buttonText,opcoes:(l.sections||[]).flatMap(s=>(s.rows||[]).map(r=>({rotulo:r.title,descricao:r.description,tipo:'item'})))}}
 const enquete=Object.keys(m).filter(k=>/^pollCreationMessage(V\d+)?$/.test(k)).map(k=>m[k]?.message?.pollCreationMessage||m[k]).find(x=>x?.name);if(enquete)return {tipo:'enquete',titulo:'Enquete: '+limpo(enquete.name),opcoes:(enquete.options||[]).map(o=>({rotulo:o.optionName,tipo:'item'}))};
 if(m.contactMessage)return {tipo:'contato',contatos:[contato(m.contactMessage)]};
 if(m.contactsArrayMessage)return {tipo:'contato',titulo:m.contactsArrayMessage.displayName,contatos:(m.contactsArrayMessage.contacts||[]).map(contato)};
 const local=m.locationMessage||m.liveLocationMessage;if(local)return {tipo:'localizacao',local:{lat:Number(local.degreesLatitude),lng:Number(local.degreesLongitude),nome:local.name,endereco:local.address}};
 return null;
}
const TIPOS=['interativa','botoes','lista','modelo','enquete','contato','localizacao'],TIPOS_OPCAO=['link','copiar','ligar','resposta','lista','item'];
function limpar(r){if(!r||typeof r!=='object'||!TIPOS.includes(r.tipo))return null;const t=(v,n)=>limpo(v).slice(0,n),out={tipo:r.tipo};
 for(const [k,n] of [['titulo',200],['corpo',3000],['rodape',300],['midia',20],['rotulo_opcoes',60]]){const v=t(r[k],n);if(v)out[k]=v}
 if(out.titulo&&out.titulo===out.corpo)delete out.titulo;
 const opcoes=(Array.isArray(r.opcoes)?r.opcoes:[]).slice(0,30).map(o=>{if(!o||typeof o!=='object')return null;const rotulo=nomeLegivel(t(o.rotulo,120));if(!rotulo)return null;const x={rotulo,tipo:TIPOS_OPCAO.includes(o.tipo)?o.tipo:'resposta'},valor=t(o.valor,500),descricao=t(o.descricao,200),linhas=(Array.isArray(o.linhas)?o.linhas:[]).slice(0,20).map(l=>t(l,80)).filter(Boolean);if(valor)x.valor=valor;if(descricao)x.descricao=descricao;if(linhas.length)x.linhas=linhas;return x}).filter(Boolean);if(opcoes.length)out.opcoes=opcoes;
 const contatos=(Array.isArray(r.contatos)?r.contatos:[]).slice(0,10).map(c=>c&&typeof c==='object'?{nome:t(c.nome,120)||'Contato',telefones:(Array.isArray(c.telefones)?c.telefones:[]).slice(0,5).map(x=>t(x,30)).filter(Boolean)}:null).filter(Boolean);if(contatos.length)out.contatos=contatos;
 const l=r.local;if(l&&typeof l==='object'&&Number.isFinite(Number(l.lat))&&Number.isFinite(Number(l.lng))&&Math.abs(Number(l.lat))<=90&&Math.abs(Number(l.lng))<=180&&(Number(l.lat)||Number(l.lng))){out.local={lat:Number(l.lat),lng:Number(l.lng)};for(const k of ['nome','endereco']){const v=t(l[k],200);if(v)out.local[k]=v}}
 return Object.keys(out).length>1?out:null}
const estrutura=m=>limpar(bruta(m));
// Texto simples das mensagens de empresa. Contato e localização devolvem vazio aqui: o motor já tem a frase deles.
function texto(m={}){const r=estrutura(m);if(!r||['contato','localizacao'].includes(r.tipo)){if(m.interactiveResponseMessage){const x=m.interactiveResponseMessage,p=json(x.nativeFlowResponseMessage?.paramsJson);return limpo(x.body?.text||p.id||p.display_text||p.title)}return ''}
 const partes=[r.titulo,r.corpo,r.rodape].filter(Boolean);if(r.midia)partes.push('[Enviado com '+r.midia+': veja no WhatsApp do celular]');
 if(r.opcoes)partes.push((r.rotulo_opcoes||'Opções')+': '+r.opcoes.map(o=>o.rotulo+(o.valor?' ('+o.valor+')':'')+(o.descricao?' — '+o.descricao:'')+(o.linhas?': '+o.linhas.join(' · '):'')).join(' · '));
 return partes.join('\n').slice(0,3000)}
// Escolha do cliente numa lista ou botão nosso (1.5.0): { id, label, messageId } — id é o que o sistema mandou no item.
function escolha(m={}){
 const b=m.buttonsResponseMessage,t=m.templateButtonReplyMessage,l=m.listResponseMessage,i=m.interactiveResponseMessage,r=b||t||l||i;if(!r)return null;
 const p=json(i?.nativeFlowResponseMessage?.paramsJson),id=limpo(b?.selectedButtonId||t?.selectedId||l?.singleSelectReply?.selectedRowId||p.id).slice(0,200),label=limpo(b?.selectedDisplayText||t?.selectedDisplayText||l?.title||i?.body?.text||p.display_text||p.title).slice(0,200),messageId=limpo(r.contextInfo?.stanzaId).slice(0,120);
 return id?{id,...(label?{label}:{}),...(messageId?{messageId}:{})}:null}
// ---- Pix (1.5.0) ----
// Conferência da chave antes de sair: chave errada é dinheiro na conta errada. CNPJ aceita o formato alfanumérico.
const digito=(v,pesos)=>{const r=pesos.reduce((s,p,i)=>s+(v.charCodeAt(i)-48)*p,0)%11;return r<2?0:11-r};
const seq=(de,n)=>Array.from({length:n},(_,i)=>de-i);
function cpfOk(v){return /^\d{11}$/.test(v)&&!/^(\d)\1+$/.test(v)&&digito(v,seq(10,9))===+v[9]&&digito(v,seq(11,10))===+v[10]}
function cnpjOk(v){const p=[5,4,3,2,9,8,7,6,5,4,3,2];return /^[A-Z0-9]{12}\d{2}$/.test(v)&&!/^(.)\1+$/.test(v)&&digito(v,p)===+v[12]&&digito(v,[6,...p])===+v[13]}
const CHAVES={
 CPF:v=>{const d=v.replace(/[.\-\s]/g,'');return cpfOk(d)?d:''},
 CNPJ:v=>{const d=v.replace(/[.\-/\s]/g,'').toUpperCase();return cnpjOk(d)?d:''},
 EMAIL:v=>{const e=v.toLowerCase();return e.length<=77&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)?e:''},
 PHONE:v=>{let d=v.replace(/[\s().+-]/g,'');if(/^\d{10,11}$/.test(d))d='55'+d;return /^55[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(d)?'+'+d:''},
 EVP:v=>/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)?v.toLowerCase():''};
// Devolve o Pix conferido ou lança Error com o motivo (o /send responde 400 com ele).
function conferirPix(p){
 const ruim=t=>{throw Error('Pix inválido: '+t)};if(!p||typeof p!=='object')ruim('informe pix com key, key_type e name.');
 const key_type=limpo(p.key_type).toUpperCase(),name=limpo(p.name).replace(/\s+/g,' ');
 if(!Object.hasOwn(CHAVES,key_type))ruim('key_type deve ser CPF, CNPJ, EMAIL, PHONE ou EVP (chave aleatória).');
 const key=CHAVES[key_type](limpo(p.key));if(!key)ruim('a chave não confere com o tipo '+key_type+'.');
 if(!name||name.length>60)ruim('informe name (nome do recebedor, até 60 letras).');
 const out={key,key_type,name};
 if(p.amount!==undefined&&p.amount!==null){
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(String(p.amount))||!['number','string'].includes(typeof p.amount))ruim('amount é o valor em reais, com ponto e até 2 casas (ex.: 129.90).');
  const cents=Math.round(Number(p.amount)*100);if(cents<1)ruim('amount deve ser maior que zero.');out.cents=cents;
  out.description=limpo(p.description).replace(/\s+/g,' ').slice(0,60)||'Cobrança';
  const ref=limpo(p.reference);if(ref&&!/^[A-Za-z0-9_-]{1,35}$/.test(ref))ruim('reference aceita até 35 letras, números, _ ou -.');if(ref)out.reference=ref;
 }
 return out}
const reais=c=>'R$ '+(c/100).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const NOMES_CHAVE={CPF:'CPF',CNPJ:'CNPJ',EMAIL:'e-mail',PHONE:'telefone',EVP:'aleatória'};
// Botões de ação: abrir link, copiar código e ligar. Item inválido recusa o pedido inteiro (não some um link de pagamento).
function conferirAcoes(itens){
 const ruim=t=>{throw Error('Botões de ação inválidos: '+t)};if(!Array.isArray(itens)||!itens.length||itens.length>3)ruim('informe de 1 a 3 itens.');
 return itens.map(i=>{const label=limpo(i?.label);if(!label||label.length>25)ruim('cada item precisa de label com até 25 letras.');
  if(i.type==='link'){let u;try{u=new URL(limpo(i.url))}catch{}if(!u||!/^https?:$/.test(u.protocol)||u.username||u.href.length>2000)ruim('link precisa de url começando com https://.');return {type:'link',label,url:u.href}}
  if(i.type==='copy'){const code=limpo(i.code);if(!code||code.length>1000)ruim('copy precisa de code (até 1000 caracteres).');return {type:'copy',label,code}}
  if(i.type==='call'){const d=limpo(i.phone).replace(/\D/g,'');if(!/^\d{10,15}$/.test(d))ruim('call precisa de phone com DDI e DDD.');return {type:'call',label,phone:'+'+d}}
  ruim('type deve ser link, copy ou call.')})}
// Texto de reserva dos formatos da 1.5.0: sempre traz a chave, o link ou o código, para ninguém ficar sem pagar.
function reserva(s){
 if(s?.style==='pix'){const p=s.pix;return [s.body,p.cents?p.description+': '+reais(p.cents):'','Pix para '+p.name,'Chave ('+NOMES_CHAVE[p.key_type]+'): '+p.key,s.footer].filter(Boolean).join('\n')}
 if(s?.style==='actions')return [s.body,...s.items.map(i=>i.label+': '+(i.url||i.code||i.phone)),s.footer].filter(Boolean).join('\n');
 return ''}
function textoComReserva(s,texto){const t=String(texto||'');if(!['pix','actions'].includes(s?.style))return t;if(!limpo(t))return reserva(s);
 const faltam=s.style==='pix'?(t.includes(s.pix.key)?[]:['Chave Pix ('+NOMES_CHAVE[s.pix.key_type]+'): '+s.pix.key+' — '+s.pix.name]):s.items.filter(i=>!t.includes(i.url||i.code||i.phone)).map(i=>i.label+': '+(i.url||i.code||i.phone));
 return [t,...faltam].join('\n')}
// ---- Envio de lista e botões nativos (experimental, conector 1.3.4 / mod 1.524) ----
// O WhatsApp não garante esse formato fora da API oficial: pode não aparecer em alguns aparelhos. Por isso o
// envio nativo é opcional e quem envia manda junto o texto numerado, que serve de reserva.
// limparEnvio confere o pedido; conteudoEnvio monta a mensagem; NOS_ENVIO são os nós extras que o WhatsApp exige.
function limparEnvio(s){if(!s||typeof s!=='object')return null;
 if(s.style==='pix'||s.style==='actions'){try{return conferirEnvio(s)}catch{return null}}
 const itens=(Array.isArray(s.items)?s.items:[]).slice(0,10).map(i=>({id:limpo(i?.id).slice(0,40),label:limpo(i?.label).slice(0,72),description:limpo(i?.description).slice(0,72)})).filter(i=>/^[A-Za-z0-9_.:-]{1,40}$/.test(i.id)&&i.label),corpo=limpo(s.body).slice(0,1000);if(!corpo||!itens.length)return null;
 // Botões: no máximo 3 e rótulos curtos; fora disso vira lista, que aceita até 10 linhas.
 // 1.3.21: descrição por opção (só na lista; no botão não existe). Item sem descrição fica como antes (sem o campo).
 const botoes=s.style==='buttons'&&itens.length<=3&&itens.every(i=>i.label.length<=20&&!i.description);return {style:botoes?'buttons':'list',body:corpo,footer:limpo(s.footer).slice(0,60),button:limpo(s.button).slice(0,20)||'Ver opções',items:itens.map(({description,...i})=>description?{...i,description}:i)}}
// Pix e botões de ação: igual ao limparEnvio, mas diz o motivo da recusa. Idempotente (pode conferir de novo no motor).
function conferirEnvio(s){const comum={body:limpo(s.body).slice(0,1000),footer:limpo(s.footer).slice(0,60)};
 if(s.style==='pix'){const p=s.pix||{};return {style:'pix',...comum,pix:conferirPix(p.cents?{...p,amount:(p.cents/100).toFixed(2)}:p)}}
 if(!comum.body)throw Error('Botões de ação inválidos: informe body.');return {style:'actions',...comum,items:conferirAcoes(s.items)}}
// Pix no formato do próprio WhatsApp Business. Sem valor: "payment_info" (cartão da chave, com copiar). Com valor:
// "review_and_pay" (cobrança; centavos com offset 100). Campos conferidos com mensagem real e com a wa-js (docs/API.md 6.9).
function botaoPix(p){
 const total={value:p.cents||0,offset:100},ref=p.reference||'PIX'+aleatorio(6).toString('hex').toUpperCase();
 const base={currency:'BRL',total_amount:total,reference_id:ref,type:'physical-goods',payment_settings:[{type:'pix_static_code',pix_static_code:{merchant_name:p.name,key:p.key,key_type:p.key_type}}],share_payment_status:false};
 return p.cents
  ?{name:'review_and_pay',buttonParamsJson:JSON.stringify({...base,order:{status:'payment_requested',subtotal:total,order_type:'ORDER',items:[{retailer_id:'custom-item-'+ref,name:p.description,amount:total,quantity:1,isCustomItem:true,isQuantitySet:true}]}})}
  :{name:'payment_info',buttonParamsJson:JSON.stringify({...base,order:{status:'pending',subtotal:total,order_type:'ORDER',items:[{name:'',amount:total,quantity:0,sale_amount:total}]},referral:'chat_attachment'})}}
const botaoAcao=i=>i.type==='link'?{name:'cta_url',buttonParamsJson:JSON.stringify({display_text:i.label,url:i.url,merchant_url:i.url})}:i.type==='copy'?{name:'cta_copy',buttonParamsJson:JSON.stringify({display_text:i.label,copy_code:i.code})}:{name:'cta_call',buttonParamsJson:JSON.stringify({display_text:i.label,phone_number:i.phone})};
// 1.5.0: mensagem no formato do Baileys 7.2 (sem embrulho viewOnce e com messageVersion 1, sem o qual o WhatsApp Web
// mostra só um aviso). O messageSecret vai como no WhatsApp Web.
function conteudoEnvio(s){const botoes=s.style==='pix'?[botaoPix(s.pix)]:s.style==='actions'?s.items.map(botaoAcao):s.style==='buttons'?s.items.map(i=>({name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:i.label,id:i.id})})):[{name:'single_select',buttonParamsJson:JSON.stringify({title:s.button,sections:[{title:'',rows:s.items.map(i=>i.label.length<=24?{id:i.id,title:i.label,description:i.description||''}:{id:i.id,title:i.label.slice(0,23)+'…',description:i.description?(i.label+' — '+i.description).slice(0,72):i.label})}]})}];
 return {messageContextInfo:{messageSecret:aleatorio(32)},interactiveMessage:{...(s.body?{body:{text:s.body}}:{}),...(s.footer?{footer:{text:s.footer}}:{}),nativeFlowMessage:{buttons:botoes,messageVersion:1}}}}
// Nó <biz> que o WhatsApp exige junto. Quem monta é a biblioteca (getBizNodeForMessage, igual ao WhatsApp Web).
const nosEnvio=(conteudo,montar)=>[montar(conteudo)].filter(Boolean);
// ---- Envio de enquete, localização e contato (conector 1.3.12) ----
// São formatos que a biblioteca envia de forma oficial (sendMessage): não dependem dos nós experimentais acima.
// limparNativo confere o pedido do sistema; conteudoNativo monta o conteúdo para o sendMessage do Baileys.
function limparNativo(n){
 if(!n||typeof n!=='object')return null;
 if(n.type==='poll'){const nome=limpo(n.name).slice(0,255),ops=[...new Set((Array.isArray(n.options)?n.options:[]).map(o=>limpo(o).slice(0,100)).filter(Boolean))];if(!nome||ops.length<2||ops.length>12)return null;return {type:'poll',name:nome,options:ops,multiple:n.multiple===true}}
 if(n.type==='location'){const lat=Number(n.lat),lng=Number(n.lng);if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||(!lat&&!lng))return null;return {type:'location',lat,lng,name:limpo(n.name).slice(0,120),address:limpo(n.address).slice(0,200)}}
 if(n.type==='contact'){const nome=limpo(n.name).replace(/[\n;:]/g,' ').slice(0,120),tel=String(n.phone||'').replace(/\D/g,'');if(!nome||!/^\d{10,15}$/.test(tel))return null;return {type:'contact',name:nome,phone:tel}}
 return null}
function conteudoNativo(n){
 if(n.type==='poll')return {poll:{name:n.name,values:n.options,selectableCount:n.multiple?0:1}};
 if(n.type==='location')return {location:{degreesLatitude:n.lat,degreesLongitude:n.lng,...(n.name?{name:n.name}:{}),...(n.address?{address:n.address}:{})}};
 return {contacts:{displayName:n.name,contacts:[{displayName:n.name,vcard:`BEGIN:VCARD\nVERSION:3.0\nFN:${n.name}\nTEL;type=CELL;type=VOICE;waid=${n.phone}:+${n.phone}\nEND:VCARD`}]}}}
// Voto de enquete: o WhatsApp manda o voto cifrado; depois de decifrado vêm os SHA-256 das opções escolhidas.
function textoVoto(enquete,hashes,crypto){
 const nomes=(enquete?.options||[]).map(o=>limpo(o.optionName)).filter(Boolean),por=new Map(nomes.map(x=>[crypto.createHash('sha256').update(x).digest('hex'),x]));
 const escolhidas=(hashes||[]).map(h=>por.get(Buffer.from(h).toString('hex'))).filter(Boolean);
 return 'Enquete "'+limpo(enquete?.name)+'": '+(escolhidas.length?escolhidas.join(', '):'retirou o voto')}
module.exports={texto,estrutura,limpar,escolha,limparEnvio,conferirEnvio,conteudoEnvio,nosEnvio,textoComReserva,limparNativo,conteudoNativo,textoVoto};

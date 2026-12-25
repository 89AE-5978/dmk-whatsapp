'use strict';
// 1.5.0: motor com a biblioteca Baileys DE VERDADE (só o socket é falso; não há rede). Confere o que o motor com
// biblioteca falsa não prova: o proto aceita Pix/botões/lista, o nó <biz> sai certo e o voto cifrado de enquete abre.
// Sem node_modules é pulado.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { EventEmitter } = require('node:events');
let instalado = true; try { require.resolve('@whiskeysockets/baileys/package.json'); require.resolve('qrcode'); } catch { instalado = false; }
const pular = instalado ? false : 'dependências não instaladas';
const EU = '5500900000001:7@s.whatsapp.net', EU_LID = '900000000001:7@lid', CLIENTE = '5500900001001@s.whatsapp.net', CLIENTE_LID = '900000001001@lid';
const conta = { id: 1, client_key: 'real-1', label: 'Teste', enabled: 1 }, esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function subir(t) {
  const fetchOriginal = global.fetch, avisos = []; global.fetch = async () => { throw Error('sem rede no teste'); };
  const warn = console.warn, log = console.log; console.warn = (...a) => avisos.push(a.join(' ')); console.log = () => {};
  const B = await import('@whiskeysockets/baileys'), { createBaileysManager } = require('../lib/vendor/whatsapp-baileys');
  const relays = [], recebidas = [], runtimes = new Map(), guardados = new Map(), raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dmk-wa-real-'));
  let sock;
  const modulo = { ...B, fetchLatestWaWebVersion: undefined, fetchLatestBaileysVersion: undefined, makeWASocket(opcoes) {
    sock = { ev: new EventEmitter(), ws: new EventEmitter(), opcoes, user: { id: EU, lid: EU_LID }, end() {}, sendNode: async () => {},
      onWhatsApp: async (n) => [{ exists: true, jid: n + '@s.whatsapp.net' }],
      relayMessage: async (jid, message, o) => { relays.push({ jid, message, o }); },
      sendMessage: async (jid, c, o) => B.generateWAMessage(jid, c, { ...o, userJid: EU }) };
    setImmediate(() => sock.ev.emit('connection.update', { connection: 'open' })); return sock; } };
  const motor = createBaileysManager({ runtimeMap: runtimes, authRoot: raiz, loadModule: () => modulo, onMessage: async (_, m) => { recebidas.push(m); },
    saveMessage: async (_, { key, bytes }) => guardados.set(key.id, bytes), loadMessage: async (_, key) => guardados.get(key.id) });
  t.after(async () => { await motor.stop(conta); global.fetch = fetchOriginal; console.warn = warn; console.log = log; fs.rmSync(raiz, { recursive: true, force: true }); });
  await motor.start(conta); for (let i = 0; i < 200 && runtimes.get(1)?.status !== 'CONECTADO'; i++) await esperar(10);
  assert.equal(runtimes.get(1).status, 'CONECTADO');
  return { B, motor, sock, relays, recebidas, guardados, avisos, raiz };
}
const EVP = '00000000-0000-4000-8000-000000000000';

test('Baileys real: Pix, ações, botões e lista passam pelo proto e levam o nó <biz> certo', { skip: pular }, async (t) => {
  const { B, motor, relays, guardados } = await subir(t), pix = { key: EVP, key_type: 'EVP', name: 'Loja Fictícia' }, itens = [{ id: 'a', label: 'A' }];
  const casos = [
    [{ style: 'pix', pix }, 'payment_info', 'payment_info'], [{ style: 'pix', pix: { ...pix, amount: 10.5 } }, 'review_and_pay', 'order_details'],
    [{ style: 'actions', body: 'x', items: [{ type: 'copy', label: 'Copiar', code: '123' }] }, 'cta_copy', 'cta_copy'],
    [{ style: 'buttons', body: 'x', items: itens }, 'quick_reply', 'quick_reply'], [{ style: 'list', body: 'x', items: itens }, 'single_select', 'mixed'],
  ];
  for (const [interactive, botao, fluxo] of casos) {
    const out = await motor.sendText(conta, CLIENTE, 'reserva', { interactive, replyToExternalId: 'CITADA1', replyQuote: { body: 'pergunta' } });
    assert.equal(out.native, true, botao);
    const { message, o } = relays.at(-1), lido = B.proto.Message.decode(B.proto.Message.encode(message).finish());
    const n = lido.interactiveMessage.nativeFlowMessage;
    assert.equal(n.buttons[0].name, botao); assert.equal(n.messageVersion, 1); assert.equal(lido.messageContextInfo.messageSecret.length, 32);
    assert.equal(lido.interactiveMessage.contextInfo.stanzaId, 'CITADA1', 'a resposta citada vale também aqui');
    assert.equal(o.additionalNodes.length, 1); assert.equal(o.additionalNodes[0].content[0].content[0].attrs.name, fluxo);
    assert.ok(guardados.has(out.externalId), 'guardada para reenvio');
  }
});

test('Baileys real: voto cifrado abre por número, por LID e misturado; voto adulterado não vira mensagem', { skip: pular }, async (t) => {
  const { B, motor, sock, recebidas, guardados, avisos } = await subir(t);
  const { externalId } = await motor.sendText(conta, CLIENTE, 'Dia?', { native: { type: 'poll', name: 'Dia?', options: ['Segunda', 'Terça'] } });
  const segredo = Buffer.from(B.proto.Message.decode(guardados.get(externalId)).messageContextInfo.messageSecret); assert.equal(segredo.length, 32);
  // Cifra o voto como o celular do cliente faz (HKDF-SHA256 + AES-256-GCM, uso "Poll Vote"), sem usar a função testada.
  const cifrar = (criador, votante, opcao) => {
    const chave = crypto.hkdfSync('sha256', segredo, Buffer.alloc(32), Buffer.concat([Buffer.from(externalId + criador + votante + 'Poll Vote')]), 32), iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(chave), iv); c.setAAD(Buffer.from(`${externalId}\u0000${votante}`));
    const aberto = B.proto.Message.PollVoteMessage.encode({ selectedOptions: [crypto.createHash('sha256').update(opcao).digest()] }).finish();
    return { encPayload: Buffer.concat([c.update(aberto), c.final(), c.getAuthTag()]), encIv: iv };
  };
  const eu = '5500900000001@s.whatsapp.net', euLid = '900000000001@lid';
  const votar = async (vote, key) => { sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { fromMe: false, id: 'V' + crypto.randomBytes(4).toString('hex'), ...key }, message: { pollUpdateMessage: { pollCreationMessageKey: { remoteJid: key.remoteJid, id: externalId, fromMe: true }, vote } } }] }); await esperar(60); };
  for (const [criador, votante, key] of [
    [eu, CLIENTE, { remoteJid: CLIENTE }], [euLid, CLIENTE_LID, { remoteJid: CLIENTE_LID, remoteJidAlt: CLIENTE }],
    [euLid, CLIENTE_LID, { remoteJid: CLIENTE, remoteJidAlt: CLIENTE_LID }], [eu, CLIENTE_LID, { remoteJid: CLIENTE_LID, remoteJidAlt: CLIENTE }] ]) {
    recebidas.length = 0; await votar(cifrar(criador, votante, 'Terça'), key);
    assert.deepEqual(recebidas.map((m) => [m.text, m.phone]), [['Enquete "Dia?": Terça', '5500900001001']], `${criador} / ${votante}: ${avisos.join(' | ')}`);
  }
  recebidas.length = 0; const ruim = cifrar(eu, CLIENTE, 'Terça'); ruim.encPayload[0] ^= 1; await votar(ruim, { remoteJid: CLIENTE });
  assert.equal(recebidas.length, 0); assert.match(avisos.join(), /não pôde ser lido/);
});

test('Baileys real: o segredo de cada mensagem não vira arquivo na pasta da credencial', { skip: pular }, async (t) => {
  const { sock, raiz } = await subir(t), chaves = sock.opcoes.auth.keys;
  await chaves.set({ 'message-secret': { a: { secret: Buffer.alloc(32) } }, 'pre-key': { 9: { public: Buffer.alloc(32), private: Buffer.alloc(32) } } });
  await chaves.set({ 'message-secret': { b: { secret: Buffer.alloc(32) } } });
  const arquivos = fs.readdirSync(path.join(raiz, 'real-1')); assert.ok(arquivos.includes('pre-key-9.json'), 'o resto continua gravado'); assert.ok(!arquivos.some((f) => f.startsWith('message-secret')), arquivos.join());
});

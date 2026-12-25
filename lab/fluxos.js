'use strict';
// Laboratório: semeia dados FICTÍCIOS e confere os fluxos principais contra um conector rodando em MODO SIMULADO.
// Nada aqui fala com o WhatsApp: o "celular" e o "cliente" são feitos pelas rotas simular-* do próprio conector,
// que só existem com DMK_WA_SIMULADO=1. Pode rodar quantas vezes quiser (reaproveita sessões e credenciais).
//
//   node lab/fluxos.js                 (usa dados/lab-simulado e a porta 8098)
//   DMK_WA_DADOS=... DMK_WA_PORTA=... node lab/fluxos.js
const fs = require('node:fs'), path = require('node:path');
const RAIZ = path.resolve(__dirname, '..');
const DADOS = path.resolve(process.env.DMK_WA_DADOS || path.join(RAIZ, 'dados', 'lab-simulado'));
const PORTA = Number(process.env.DMK_WA_PORTA || 8098), URL_BASE = `http://127.0.0.1:${PORTA}`;
const BASE = '/api/public/dmk-connector/v1', ARQ_CRED = path.join(DADOS, 'lab-credenciais.json');
const FEATURES = 'actions, routing, purge';

// Tudo fictício: empresa, sistemas, números (faixa 5500 9xxxx, sem DDD válido) e contatos.
const SESSAO = { nome: 'Laboratório Atendimento', dono: 'lab-empresa' }, TELEFONE_SESSAO = '5500900000001';
const SISTEMAS = [{ chave: 'prisma', nome: 'DMK Prisma (lab)', sistema: 'prisma-lab' }, { chave: 'gestao', nome: 'Gestão (lab)', sistema: 'gestao-lab' }];
const CLIENTE = { de: '5500900001001', nome: 'Cliente Fictício Um' };

const resultados = [];
async function passo(nome, fn) {
  try { const info = await fn(); resultados.push({ nome, ok: true }); console.log(`  ✔ ${nome}${info ? ' — ' + info : ''}`); }
  catch (e) { resultados.push({ nome, ok: false }); console.log(`  ✖ ${nome} — ${e.message}`); }
}
const exigir = (cond, msg) => { if (!cond) throw Error(msg); };

async function http(metodo, caminho, { corpo, token, headers = {} } = {}) {
  const r = await fetch(URL_BASE + caminho, { method: metodo, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, corpo: j };
}

(async () => {
  const chave = fs.readFileSync(path.join(DADOS, 'admin.key'), 'utf8').trim();
  const admin = (m, c, corpo) => http(m, '/admin/v1' + c, { corpo, token: chave });
  const pub = (m, c, token, corpo) => http(m, BASE + c, { corpo, token, headers: { 'X-DMK-Features': FEATURES } });
  let cred = {}; try { cred = JSON.parse(fs.readFileSync(ARQ_CRED, 'utf8')); } catch {}
  let sessao, ids = {};
  const sufixo = Date.now().toString(36);

  console.log(`DMK WhatsApp — laboratório (${URL_BASE}, dados em ${DADOS})\n`);

  await passo('Saúde do serviço (/health) em modo simulado', async () => {
    const r = await http('GET', '/health'); exigir(r.status === 200 && r.corpo.ok, 'conector não respondeu');
    exigir(r.corpo.simulado === true, 'o conector NÃO está em modo simulado — este roteiro só roda no simulado'); return `versão ${r.corpo.versao}, Node ${r.corpo.node}`;
  });
  if (!resultados[0].ok) return fim();

  await passo('Painel web responde (/painel)', async () => { const r = await http('GET', '/painel'); exigir(r.status === 200 && String(r.corpo).includes('<'), 'painel não carregou'); });
  await passo('Administração recusa chave errada', async () => { const r = await http('GET', '/admin/v1/sessoes', { token: '0'.repeat(64) }); exigir(r.status === 401, 'esperava 401, veio ' + r.status); });

  await passo('Sessão de laboratório criada (ou reaproveitada)', async () => {
    const l = (await admin('GET', '/sessoes')).corpo.sessoes; sessao = l.find((s) => s.nome === SESSAO.nome);
    if (!sessao) { const r = await admin('POST', '/sessoes', SESSAO); exigir(r.status === 201, JSON.stringify(r.corpo)); sessao = r.corpo; }
    return `sessão ${sessao.id}`;
  });
  if (!sessao) return fim();

  await passo('Conexão: conectar mostra QR (simulado) e a leitura do QR conecta', async () => {
    let s = (await admin('GET', `/sessoes/${sessao.id}`)).corpo;
    if (s.status !== 'CONECTADO') {
      if (s.status !== 'AGUARDANDO_QR') { const c = await admin('POST', `/sessoes/${sessao.id}/conectar`); exigir(c.status === 200, JSON.stringify(c.corpo)); }
      s = (await admin('GET', `/sessoes/${sessao.id}`)).corpo; exigir(s.status === 'AGUARDANDO_QR' && s.qr_texto, 'sem QR: ' + s.status);
      s = (await admin('POST', `/sessoes/${sessao.id}/simular-leitura-qr`, { telefone: TELEFONE_SESSAO })).corpo;
    }
    exigir(s.status === 'CONECTADO', 'estado ' + s.status); return `conectado como ${s.telefone || TELEFONE_SESSAO}`;
  });

  for (const sis of SISTEMAS) {
    await passo(`Ligar sistema "${sis.nome}" (código → credencial)`, async () => {
      if (cred[sis.chave] && (await pub('GET', '/routing', cred[sis.chave])).status === 200) return 'credencial já existente';
      const a = await admin('POST', `/sessoes/${sessao.id}/autorizacoes`, { nome: sis.nome, sistema: sis.sistema, confirmado: true });
      exigir(a.status === 201 && a.corpo.code, JSON.stringify(a.corpo));
      const t = await http('POST', BASE + '/exchange', { corpo: { code: a.corpo.code, protocol: 2 } }); exigir(t.status === 200 && t.corpo.token, JSON.stringify(t.corpo));
      cred[sis.chave] = t.corpo.token; fs.writeFileSync(ARQ_CRED, JSON.stringify(cred, null, 2), { mode: 0o600 });
      return 'nova credencial guardada em dados (fora do Git)';
    });
  }
  const P = cred.prisma, G = cred.gestao;
  if (!P || !G) return fim();

  await passo('Routing: cada conexão sabe quem é e o modo de distribuição', async () => {
    const [a, b] = await Promise.all([pub('GET', '/routing', P), pub('GET', '/routing', G)]);
    exigir(a.corpo.connection?.id && b.corpo.connection?.id && a.corpo.connection.id !== b.corpo.connection.id, 'conexões sem ID próprio');
    ids = { P: a.corpo.connection.id, G: b.corpo.connection.id }; return `modo ${a.corpo.mode}`;
  });

  // Esvazia o que sobrou de rodadas anteriores para conferir só os eventos desta.
  for (const tk of [P, G]) for (let i = 0; i < 50; i++) { const e = (await pub('GET', '/events', tk)).corpo.events || []; if (!e.length) break; await pub('POST', '/ack', tk, { ids: e.map((x) => x.id) }); }

  const msgId = 'LAB' + sufixo.toUpperCase();
  await passo('Recebimento: mensagem do cliente fictício chega como lead às duas conexões', async () => {
    const r = await admin('POST', `/sessoes/${sessao.id}/simular-mensagem`, { ...CLIENTE, texto: 'Olá! Mensagem de teste do laboratório ' + sufixo, id: msgId });
    exigir(r.status === 200, JSON.stringify(r.corpo)); await new Promise((ok) => setTimeout(ok, 300));
    for (const [rot, tk] of [['Prisma', P], ['Gestão', G]]) {
      const ev = (await pub('GET', '/events', tk)).corpo.events.filter((e) => e.type === 'message' && e.data.messageId === msgId);
      exigir(ev.length === 1, `${rot} não recebeu a mensagem`); exigir(ev[0].data.routing?.state === 'NOVO', `${rot}: routing ${JSON.stringify(ev[0].data.routing)}`);
      await pub('POST', '/ack', tk, { ids: ev.map((e) => e.id) });
    }
    return 'routing NOVO nas duas';
  });

  await passo('Atendimento: DMK Prisma assume e a Gestão é avisada (assigned, mine:false)', async () => {
    const c = await pub('POST', '/claim', P, { to: CLIENTE.de }); exigir(c.status === 200, JSON.stringify(c.corpo));
    await new Promise((ok) => setTimeout(ok, 200));
    const ev = (await pub('GET', '/events', G)).corpo.events; const a = ev.find((e) => e.type === 'assigned');
    exigir(a && a.data.mine === false, 'Gestão não recebeu assigned'); await pub('POST', '/ack', G, { ids: ev.map((e) => e.id) });
  });
  await passo('Atendimento: Gestão não consegue responder conversa assumida pelo Prisma (409)', async () => {
    const r = await pub('POST', '/send', G, { to: CLIENTE.de, text: 'não deveria sair', request_id: 'lab-gestao-' + sufixo + '-0001' }); exigir(r.status === 409, 'esperava 409, veio ' + r.status);
  });
  await passo('Envio: DMK Prisma responde o cliente (motor simulado)', async () => {
    const r = await pub('POST', '/send', P, { to: CLIENTE.de, text: 'Olá, Cliente Fictício! Resposta do laboratório.', request_id: 'lab-prisma-' + sufixo + '-0001' });
    exigir(r.status === 200 && r.corpo.externalId, JSON.stringify(r.corpo));
    const de2 = await pub('POST', '/send', P, { to: CLIENTE.de, text: 'Olá, Cliente Fictício! Resposta do laboratório.', request_id: 'lab-prisma-' + sufixo + '-0001' });
    exigir(de2.corpo.externalId === r.corpo.externalId, 'request_id repetido gerou outro envio'); return `externalId ${r.corpo.externalId} (repetição não duplica)`;
  });
  await passo('Envio interativo: lista com reserva em texto', async () => {
    const r = await pub('POST', '/send', P, { to: CLIENTE.de, text: '1) Vendas\n2) Suporte', request_id: 'lab-prisma-' + sufixo + '-0002', interactive: { style: 'list', body: 'Escolha um setor', items: [{ id: 'vendas', label: 'Vendas' }, { id: 'suporte', label: 'Suporte', description: 'Dúvidas e problemas' }] } });
    exigir(r.status === 200, JSON.stringify(r.corpo)); return `interactive=${r.corpo.interactive}`;
  });
  // 1.5.0: formatos do WhatsApp. O simulado confere o pedido e monta a mensagem; NÃO prova que o celular mostra.
  const enviarP = (n, corpo) => pub('POST', '/send', P, { to: CLIENTE.de, request_id: 'lab-prisma-' + sufixo + '-' + n, ...corpo });
  const clienteResponde = async (mensagemId, opcao) => {
    const r = await admin('POST', `/sessoes/${sessao.id}/simular-resposta`, { ...CLIENTE, mensagemId, opcoes: [opcao] }); exigir(r.status === 200, JSON.stringify(r.corpo));
    await new Promise((ok) => setTimeout(ok, 200));
    const ev = (await pub('GET', '/events', P)).corpo.events; await pub('POST', '/ack', P, { ids: ev.map((e) => e.id) });
    const m = ev.filter((e) => e.type === 'message' && !e.data.outgoing).at(-1); exigir(m, 'a resposta do cliente não chegou'); return m.data;
  };
  await passo('Enquete: envio e voto do cliente', async () => {
    const r = await enviarP('0003', { text: 'Melhor dia? 1) Segunda 2) Terça', native: { type: 'poll', name: 'Melhor dia?', options: ['Segunda', 'Terça'] } }); exigir(r.status === 200, JSON.stringify(r.corpo));
    const m = await clienteResponde(r.corpo.externalId, 'Terça'); exigir(m.text === 'Enquete "Melhor dia?": Terça', m.text); return m.text;
  });
  await passo('Lista: a linha escolhida volta com o id', async () => {
    const r = await enviarP('0004', { text: '1) Segunda via\n2) Atendente', interactive: { style: 'list', body: 'Como podemos ajudar?', items: [{ id: 'boleto', label: 'Segunda via' }, { id: 'humano', label: 'Quero falar com um atendente' }] } }); exigir(r.corpo.interactive === true, JSON.stringify(r.corpo));
    const m = await clienteResponde(r.corpo.externalId, 'humano'); exigir(m.choice?.id === 'humano', JSON.stringify(m.choice)); return `choice.id=${m.choice.id}`;
  });
  await passo('Botões: o botão tocado volta com o id', async () => {
    const r = await enviarP('0005', { text: 'Confirma? 1) Sim 2) Não', interactive: { style: 'buttons', body: 'Confirma?', items: [{ id: 'sim', label: 'Sim' }, { id: 'nao', label: 'Não' }] } }); exigir(r.corpo.interactive === true, JSON.stringify(r.corpo));
    const m = await clienteResponde(r.corpo.externalId, 'sim'); exigir(m.choice?.id === 'sim' && m.choice.label === 'Sim', JSON.stringify(m.choice)); return `choice.id=${m.choice.id}`;
  });
  await passo('Botões de ação: abrir link, copiar código e ligar', async () => {
    const r = await enviarP('0006', { interactive: { style: 'actions', body: 'Sua fatura (fictícia)', items: [{ type: 'link', label: 'Abrir fatura', url: 'https://exemplo.test/fatura' }, { type: 'copy', label: 'Copiar código', code: '0000-FICTICIO' }, { type: 'call', label: 'Ligar', phone: '5500900000001' }] } }); exigir(r.corpo.interactive === true, JSON.stringify(r.corpo));
  });
  const PIX = { key: '00000000-0000-4000-8000-000000000000', key_type: 'EVP', name: 'Loja Fictícia' };
  await passo('Pix: cartão da chave, sem valor', async () => { const r = await enviarP('0007', { interactive: { style: 'pix', pix: PIX } }); exigir(r.corpo.interactive === true, JSON.stringify(r.corpo)); });
  await passo('Pix: cobrança com valor (repetir o pedido não cobra duas vezes)', async () => {
    const corpo = { interactive: { style: 'pix', body: 'Mensalidade (fictícia)', pix: { ...PIX, amount: 10.5, description: 'Mensalidade', reference: 'LAB-' + sufixo } } };
    const a = await enviarP('0008', corpo), b = await enviarP('0008', corpo); exigir(a.corpo.interactive === true, JSON.stringify(a.corpo)); exigir(a.corpo.externalId === b.corpo.externalId, 'repetiu o envio');
  });
  await passo('Pix: chave errada é recusada com o motivo (400)', async () => {
    const r = await enviarP('0009', { interactive: { style: 'pix', pix: { ...PIX, key: '11111111111', key_type: 'CPF' } } }); exigir(r.status === 400, 'esperava 400, veio ' + r.status); return r.corpo.error;
  });
  await passo('Localização, contato, resposta citada, reação e edição', async () => {
    const envios = [['0010', { text: 'Estamos aqui', native: { type: 'location', lat: -8.0714, lng: -39.1247, name: 'Loja Fictícia' } }], ['0011', { text: 'Suporte', native: { type: 'contact', name: 'Suporte Fictício', phone: '5500900000001' } }], ['0012', { text: 'Respondendo', reply: { id: msgId, from_me: false, body: 'Olá!' } }]];
    let ultimo; for (const [n, c] of envios) { ultimo = await enviarP(n, c); exigir(ultimo.status === 200, JSON.stringify(ultimo.corpo)); }
    const re = await pub('POST', '/react', P, { to: CLIENTE.de, messageId: msgId, emoji: '👍' }); exigir(re.status === 200, JSON.stringify(re.corpo));
    const ed = await pub('POST', '/edit', P, { to: CLIENTE.de, messageId: ultimo.corpo.externalId, text: 'Respondendo (editado)' }); exigir(ed.status === 200, JSON.stringify(ed.corpo));
  });
  await passo('Mensagem de voz (ogg/opus)', async () => { const r = await enviarP('0013', { text: '🎤 Voz', media: { base64: Buffer.from('OggS-ficticio').toString('base64'), mimetype: 'audio/ogg; codecs=opus', filename: 'voz.ogg', voz: true } }); exigir(r.status === 200, JSON.stringify(r.corpo)); });
  await passo('Histórico: /conversations e /messages da conexão que atende', async () => {
    const conv = (await pub('GET', '/conversations', P)).corpo; const lista = conv.conversations || conv;
    const c = (Array.isArray(lista) ? lista : []).find((x) => String(x.phone || x.peer).includes(CLIENTE.de)); exigir(c && c.mine, 'conversa não aparece como minha');
    const m = await pub('GET', '/messages?to=' + CLIENTE.de + '&limit=10', P); exigir(m.status === 200, JSON.stringify(m.corpo));
    const n = (m.corpo.messages || m.corpo).length; exigir(n >= 2, 'histórico com ' + n + ' mensagem(ns)'); return `${n} mensagens no histórico`;
  });
  await passo('Painel/admin: aba Atendimentos mostra quem atende', async () => {
    const r = (await admin('GET', `/sessoes/${sessao.id}/atendimentos`)).corpo; const c = r.conversas.find((x) => String(x.phone || x.peer).includes(CLIENTE.de));
    exigir(c && c.owner, 'sem dono na lista'); return `dono: ${c.owner.label || c.owner.id}`;
  });
  await passo('Atendimento: finalizar devolve a conversa como lead (released)', async () => {
    const r = await pub('POST', '/release', P, { to: CLIENTE.de }); exigir(r.status === 200, JSON.stringify(r.corpo));
    await new Promise((ok) => setTimeout(ok, 200));
    const ev = (await pub('GET', '/events', G)).corpo.events; exigir(ev.some((e) => e.type === 'released'), 'Gestão não recebeu released');
    await pub('POST', '/ack', G, { ids: ev.map((e) => e.id) });
  });
  await passo('Chatbot: modelos prontos e estado do fluxo disponíveis', async () => {
    const m = await pub('GET', '/bot/modelos', P); exigir(m.status === 200, JSON.stringify(m.corpo));
    const b = await pub('GET', '/bot', P); exigir(b.status === 200, JSON.stringify(b.corpo));
    const e = await admin('GET', `/sessoes/${sessao.id}/chatbot/estados`); exigir(e.status === 200, JSON.stringify(e.corpo));
  });
  await passo('Teste da sessão (botão Testar do painel)', async () => {
    const r = await admin('POST', `/sessoes/${sessao.id}/teste`, {}); exigir(r.status === 200, JSON.stringify(r.corpo));
    const c = r.corpo.checks || [], falhas = c.filter((x) => x.ok === false);
    exigir(r.corpo.ok, 'falhou: ' + falhas.map((x) => x.nome + ' (' + x.detalhe + ')').join('; '));
    return `${c.length} conferências, ${falhas.length} com problema`;
  });
  for (const tk of [P, G]) { const e = (await pub('GET', '/events', tk)).corpo.events || []; if (e.length) await pub('POST', '/ack', tk, { ids: e.map((x) => x.id) }); }
  fim();
})().catch((e) => { console.error('Falha geral:', e.message); process.exitCode = 1; });

function fim() {
  const f = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - f} de ${resultados.length} passos ok${f ? ` · ${f} falharam` : ''}. Tudo simulado: nenhum número real foi usado.`);
  process.exitCode = f ? 1 : 0;
}

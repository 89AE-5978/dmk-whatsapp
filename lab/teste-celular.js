'use strict';
// Laboratório: manda UM exemplo de cada formato para UM celular de teste e mostra o que voltar (toques e votos).
// ENVIA MENSAGEM DE VERDADE quando o conector está em modo real. Só roda com o número e a confirmação:
//
//   powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1 -Real        (sessão criada e QR lido no painel)
//   node lab/teste-celular.js --para 5587999990000 --confirmo
//
// Sem --confirmo, só mostra o que seria enviado. Use números de teste seus, nunca o de um cliente.
// O Pix usa uma chave que não existe: serve para conferir a aparência. NÃO PAGUE.
const fs = require('node:fs'), path = require('node:path');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i < 0 ? '' : process.argv[i + 1] || ''; };
const para = arg('para').replace(/\D/g, ''), confirmo = process.argv.includes('--confirmo'), minutos = Number(arg('minutos')) || 5;
const DADOS = path.resolve(process.env.DMK_WA_DADOS || path.join(__dirname, '..', 'dados', 'lab-real')), PORTA = Number(process.env.DMK_WA_PORTA || 8098);
const URL_BASE = `http://127.0.0.1:${PORTA}`, BASE = '/api/public/dmk-connector/v1', rodada = Date.now().toString(36);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms)), pix = { key: '00000000-0000-4000-8000-000000000000', key_type: 'EVP', name: 'TESTE - NAO PAGUE' };
const itens = [{ id: 'opcao-a', label: 'Opção A' }, { id: 'opcao-b', label: 'Opção B' }];
const CASOS = [
  ['1. Enquete', { text: '1. Enquete', native: { type: 'poll', name: '1. Enquete: aparece e dá para votar?', options: ['Sim', 'Não'] } }],
  ['2. Lista', { text: '2. Lista\n1) Opção A\n2) Opção B', interactive: { style: 'list', body: '2. Lista: abra e escolha uma linha', button: 'Abrir lista', items: itens } }],
  ['3. Botões', { text: '3. Botões\n1) Opção A\n2) Opção B', interactive: { style: 'buttons', body: '3. Botões: toque em um', items: itens } }],
  ['4. Abrir link, copiar e ligar', { interactive: { style: 'actions', body: '4. Botões de ação: teste os três', items: [{ type: 'link', label: 'Abrir link', url: 'https://example.com/' }, { type: 'copy', label: 'Copiar código', code: 'TESTE-123' }, { type: 'call', label: 'Ligar', phone: para || '5500900000001' }] } }],
  ['5. Pix sem valor', { interactive: { style: 'pix', body: '5. Pix sem valor (TESTE, não pague)', pix } }],
  ['6. Pix com valor', { interactive: { style: 'pix', body: '6. Cobrança Pix (TESTE, não pague)', pix: { ...pix, amount: 1, description: 'Teste', reference: 'TESTE-' + rodada } } }],
  ['7. Localização', { text: '7. Localização', native: { type: 'location', lat: -8.0714, lng: -39.1247, name: '7. Localização' } }],
  ['8. Contato', { text: '8. Contato', native: { type: 'contact', name: '8. Contato de teste', phone: para || '5500900000001' } }],
];

async function http(metodo, caminho, corpo, token) {
  const r = await fetch(URL_BASE + caminho, { method: metodo, headers: { Authorization: 'Bearer ' + token, 'X-DMK-Features': 'routing', ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(`${r.status}: ${j.error || 'sem detalhe'}`); return j;
}
(async () => {
  if (!/^\d{12,13}$/.test(para)) throw Error('Informe --para com DDI e DDD, só números. Exemplo: --para 5587999990000');
  console.log(`Destino: ${para}\n` + CASOS.map(([n]) => '  ' + n).join('\n'));
  if (!confirmo) return console.log('\nNada foi enviado. Para enviar, repita com --confirmo.');
  const chave = fs.readFileSync(path.join(DADOS, 'admin.key'), 'utf8').trim(), saude = await (await fetch(URL_BASE + '/health')).json();
  console.log(`\nConector ${saude.versao}, modo ${saude.simulado ? 'SIMULADO (nada chega a um celular)' : 'REAL'}`);
  const ligadas = (await http('GET', '/admin/v1/sessoes', null, chave)).sessoes.filter((s) => s.status === 'CONECTADO');
  if (ligadas.length !== 1) throw Error(`Precisa de exatamente uma sessão conectada; há ${ligadas.length}. Abra o painel e leia o QR com o número de teste.`);
  const s = ligadas[0], a = await http('POST', `/admin/v1/sessoes/${s.id}/autorizacoes`, { nome: 'Teste de celular', sistema: 'teste-celular', confirmado: true }, chave);
  try {
    const token = (await http('POST', BASE + '/exchange', { code: a.code, protocol: 2 })).token;
    for (const [i, [nome, corpo]] of CASOS.entries()) {
      const r = await http('POST', BASE + '/send', { to: para, request_id: `teste-celular-${rodada}-${i}`, ...corpo }, token).catch((e) => ({ erro: e.message }));
      console.log(`  ${r.erro ? '✖' : '✔'} ${nome} — ${r.erro || 'entregue ao WhatsApp'}`); await esperar(2500);
    }
    console.log(`\nConfira no celular (e no WhatsApp Web) o que apareceu. Toque nos botões e vote: mostro aqui por ${minutos} min (Ctrl+C encerra).`);
    for (const fim = Date.now() + minutos * 60000; Date.now() < fim; await esperar(2000)) {
      const ev = (await http('GET', BASE + '/events', null, token)).events || [];
      for (const e of ev) if (e.type === 'message' && !e.data.outgoing) console.log(`  ← ${e.data.text}${e.data.choice ? ' (id: ' + e.data.choice.id + ')' : ''}`);
      if (ev.length) await http('POST', BASE + '/ack', { ids: ev.map((e) => e.id) }, token);
    }
  } finally { await http('POST', `/admin/v1/sessoes/${s.id}/autorizacoes/${a.id}/revogar`, {}, chave).catch(() => {}); }
})().catch((e) => { console.error('Parou:', e.message); process.exitCode = 1; });

'use strict';
// Painel do DMK WhatsApp. Sem framework: um arquivo só, fala com /admin/v1 usando a chave guardada
// nesta aba (sessionStorage — some ao fechar a aba; nunca vai para localStorage nem para o servidor
// fora do cabeçalho Authorization).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const telaEntrada = $('#entrada'), tela = $('#tela'), fundo = $('#fundo');
  let chave = '';
  let usa2fa = false;
  let usaSenha = false;
  let sessoes = [];
  let filtroTexto = '';
  let filtroEstados = new Set(); // vazio = todos
  let atualizando = null;

  function avisar(mensagem) {
    const t = $('#toast'); $('#toastTexto').textContent = mensagem; t.hidden = false;
    try { new (window.AudioContext || window.webkitAudioContext)().close(); } catch {}
    clearTimeout(avisar._t); avisar._t = setTimeout(() => { t.hidden = true; }, 5000);
  }
  async function api(metodo, caminho, corpo) {
    let r;
    try { r = await fetch('/admin/v1' + caminho, { method: metodo, headers: { Authorization: 'Bearer ' + chave, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch { throw Error('Não consegui falar com o conector. Confira se o serviço está ativo.'); }
    // Um TOTP incorreto não invalida a chave usada para configurar o autenticador.
    if (r.status === 401 && !caminho.startsWith('/auth/')) { entrar(''); throw Error('Acesso inválido ou expirado. Entre novamente.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(j.error || `Erro ${r.status}`);
    return j;
  }
  const chamar = (metodo, caminho, corpo, botao) => {
    if (botao) botao.disabled = true;
    return api(metodo, caminho, corpo).catch((e) => { avisar(e.message); throw e; }).finally(() => { if (botao) botao.disabled = false; });
  };

  // ---------- entrada ----------
  function entrar(valor) {
    chave = valor;
    if (valor) { sessionStorage.setItem('dmk-wa-chave', valor); telaEntrada.hidden = true; tela.hidden = false; iniciar(); }
    else { sessionStorage.removeItem('dmk-wa-chave'); $$('.modal').forEach(m => m.remove()); fundo.hidden = true; telaEntrada.hidden = false; tela.hidden = true; clearInterval(atualizando); }
  }
  function atualizarLogin2fa() {
    $('#loginSenha').hidden = !usaSenha; $('#senhaPessoal').required = usaSenha;
    $('#chave').hidden = usaSenha && !usa2fa; $('#chave').required = !usaSenha || usa2fa;
    $('label[for="chave"]').hidden = usaSenha && !usa2fa;
    $('label[for="chave"]').textContent = usa2fa ? 'Código do Google Authenticator ou recuperação' : 'Chave de administrador';
    $('#chave').placeholder = usa2fa ? 'Código de 6 dígitos ou recuperação' : '64 caracteres';
    $('#chave').autocomplete = usa2fa ? 'one-time-code' : 'off';
    $('#cmdChave').closest('.codigo').hidden = usaSenha;
    $('.ajuda', telaEntrada).textContent = usa2fa ? 'Entre com sua senha pessoal e o código da conta DMK Zap no aplicativo.' : usaSenha ? 'Entre com sua senha pessoal. O autenticador está desativado.' : 'A chave fica na VPS — copie o comando e rode no terminal dela:';
  }
  $('#formEntrada').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const valor = $('#chave').value.trim();
    if (usaSenha) {
      try {
        const r = await fetch('/admin/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#senhaPessoal').value, code: valor }) });
        const j = await r.json(); if (!r.ok) throw Error(j.error || 'Não foi possível entrar.');
        $('#senhaPessoal').value = ''; $('#chave').value = ''; entrar(j.token);
      } catch (e) { avisar(e.message); }
      return;
    }
    chave = valor; // precisa estar valendo antes do teste, senão a chamada abaixo sempre vai sem chave (Bearer vazio) e qualquer chave digitada parece errada
    try { await api('GET', '/sessoes'); } catch (e) {
      chave = ''; if (!/inválida/.test(e.message)) return avisar(e.message); return avisar('Chave incorreta.');
    }
    entrar(valor);
  });
  $('#btSair').addEventListener('click', async () => { try { await api('POST', '/auth/logout', {}); } finally { entrar(''); } });
  $('#btSeguranca').addEventListener('click', abrirSeguranca);
  async function abrirSeguranca() {
    const m = abrirModal({ titulo: 'Segurança da conta', icone: 'chave', corpo: '<p class="nota" role="status">Verificando a proteção do painel…</p>' });
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Segurança da conta');
    const corpo = $('.corpo-modal', m);
    const erro = mensagem => { const alvo = $('[data-erro-2fa]', m); if (alvo) { alvo.textContent = mensagem; alvo.hidden = false; alvo.focus(); } else avisar(mensagem); };
    try {
      const status = await api('GET', '/auth/status'); usa2fa = status.totp; usaSenha = !!status.password || usa2fa; atualizarLogin2fa();
      if (!m.isConnected) return;
      if (usa2fa) {
        corpo.innerHTML = `<p class="aviso ok">Google Authenticator ativado</p>
          <p class="nota">Os novos cadastros usam o nome <b>DMK Zap</b>. Uma conta já salva como Administrador não muda de nome automaticamente: renomeie no aplicativo para DMK Zap, ou desative e cadastre novamente.</p>
          <section class="seguranca-etapa campos-espaco"><h3>Desativar o autenticador</h3>
          <p class="aviso">Depois da desativação, o login usará somente sua senha pessoal. As outras sessões do painel serão encerradas e os códigos de recuperação atuais deixarão de valer.</p>
          <form class="campos campos-espaco" id="formDesativar2fa">
            <div class="campo"><label for="senhaDesativar2fa">Senha pessoal atual</label><input id="senhaDesativar2fa" type="password" autocomplete="current-password" required maxlength="128"></div>
            <div class="campo"><label for="codigoDesativar2fa">Código do autenticador ou de recuperação</label><input id="codigoDesativar2fa" type="text" autocomplete="one-time-code" required maxlength="100"><span class="dica">Se usou o código para entrar, aguarde o próximo código do aplicativo.</span></div>
            <label class="seguranca-guardado"><input type="checkbox" required><span>Quero desativar o 2FA e entrar somente com a senha pessoal.</span></label>
            <p class="aviso perigo seguranca-erro" data-erro-2fa role="alert" tabindex="-1" hidden></p>
            <button class="bt bt-perigo" type="submit">Desativar 2FA</button>
          </form></section>`;
        $('#formDesativar2fa',m).addEventListener('submit',async event=>{
          event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;
          const bt=$('button[type=submit]',form);bt.disabled=true;$('[data-fechar]',m).disabled=true;
          try{
            const r=await api('POST','/auth/disable',{password:$('#senhaDesativar2fa',m).value,code:$('#codigoDesativar2fa',m).value.trim()});
            chave=r.token;sessionStorage.setItem('dmk-wa-chave',chave);usa2fa=false;usaSenha=true;atualizarLogin2fa();
            corpo.innerHTML='<p class="aviso ok">2FA desativado. Seu próximo login usará somente a senha pessoal.</p><p class="nota">O segredo anterior e os códigos de recuperação foram invalidados. Para ativar novamente com o nome DMK Zap, feche esta janela e abra Segurança outra vez.</p>';
          }catch(e){erro(e.message);}finally{bt.disabled=false;$('[data-fechar]',m).disabled=false;}
        });return;
      }
      corpo.innerHTML = `<div class="campos"><p>Proteja o painel com sua senha pessoal e um código do Google Authenticator.</p>
        <p class="nota">O cadastro tem três etapas: adicionar a conta DMK Zap ao aplicativo, ${usaSenha ? 'confirmar sua senha pessoal atual' : 'escolher sua senha'} e confirmar o código. Seu acesso atual continua válido até concluir a ativação.</p>
        <button type="button" class="bt bt-principal" data-gerar-2fa>Começar configuração</button>
        <p class="aviso perigo seguranca-erro" data-erro-2fa role="alert" tabindex="-1" hidden></p></div>`;
      $('[data-gerar-2fa]', m).addEventListener('click', async ev => {
        const bt = ev.currentTarget; bt.disabled = true;
        try {
          const j = await api('POST', '/auth/setup', {}); if (!m.isConnected) return;
          corpo.innerHTML = `<form id="form2fa" class="seguranca-etapas">
            <section class="seguranca-etapa"><h3>1. Adicione a conta no aplicativo</h3><div class="seguranca-qr">
              <img data-qr-2fa alt="QR code para cadastrar a conta DMK no Google Authenticator">
              <div><p>No Google Authenticator, toque em <b>+</b> e em <b>Ler código QR</b>. A conta aparecerá como <b>DMK Zap</b>.</p><p class="nota">Se estiver usando o mesmo celular, escolha “Inserir chave de configuração”, nome DMK Zap e tipo baseado em tempo.</p>
              <div class="campo campos-espaco"><label for="segredo2fa">Chave para cadastro manual</label><input id="segredo2fa" class="seguranca-segredo" readonly spellcheck="false"><button type="button" class="bt" data-copiar-segredo>Copiar chave</button></div></div>
            </div><p class="nota">Esta configuração vale por 10 minutos. Não compartilhe o QR code nem a chave.</p></section>
            <section class="seguranca-etapa"><h3>2. ${usaSenha ? 'Confirme sua senha pessoal atual' : 'Escolha sua senha pessoal'}</h3><div class="campos">
              <div class="campo"><label for="novaSenha2fa">${usaSenha ? 'Senha pessoal atual' : 'Nova senha (12 a 128 caracteres)'}</label><input id="novaSenha2fa" type="password" autocomplete="${usaSenha ? 'current-password' : 'new-password'}" required minlength="12" maxlength="128"></div>
              <div class="campo"><label for="confirmaSenha2fa">Repita a senha</label><input id="confirmaSenha2fa" type="password" autocomplete="new-password" required maxlength="128"></div>
            </div></section>
            <section class="seguranca-etapa"><h3>3. Confirme o código do aplicativo</h3><div class="campo"><label for="confirma2fa">Código de 6 dígitos</label><input id="confirma2fa" class="seguranca-codigo" type="text" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="000000"></div>
              <p class="nota">Use o código da conta DMK Zap que você acabou de adicionar. Se estiver terminando o tempo, aguarde o próximo.</p></section>
            <p class="aviso perigo seguranca-erro" data-erro-2fa role="alert" tabindex="-1" hidden></p>
            <button type="submit" class="bt bt-principal" data-confirmar-2fa>Ativar Google Authenticator</button>
          </form>`;
          $('[data-qr-2fa]', m).src = j.qr; $('#segredo2fa', m).value = j.secret;
          $('[data-copiar-segredo]', m).addEventListener('click', async () => { if (await copiar($('#segredo2fa', m).value)) avisar('Chave copiada. Cole no Google Authenticator.'); });
          $('#form2fa', m).addEventListener('submit', async event => {
            event.preventDefault(); const form = event.currentTarget, confirmar = $('[data-confirmar-2fa]', m);
            if (!form.reportValidity()) return;
            const senha = $('#novaSenha2fa', m).value;
            if (senha !== $('#confirmaSenha2fa', m).value) { erro('As senhas não coincidem. Confira os dois campos.'); return; }
            confirmar.disabled = true; $('[data-fechar]', m).disabled = true; $('[data-erro-2fa]', m).hidden = true;
            try {
              const r = await api('POST', '/auth/confirm', { password: senha, code: $('#confirma2fa', m).value.trim() });
              usa2fa = true; usaSenha = true; chave = r.token; sessionStorage.setItem('dmk-wa-chave', chave); atualizarLogin2fa();
              if (!m.isConnected) return;
              corpo.innerHTML = `<p class="aviso ok">Google Authenticator ativado com sucesso.</p><p class="nota">Guarde estes códigos de recuperação agora. Cada um substitui o código do aplicativo uma única vez, junto da sua senha. Eles não serão exibidos novamente.</p>
                <div class="seguranca-recuperacao">${r.recovery.map(c => `<code>${esc(c)}</code>`).join('')}</div>
                <button class="bt" type="button" data-copiar-recuperacao>Copiar códigos de recuperação</button>
                <label class="seguranca-guardado"><input type="checkbox" data-guardado><span>Guardei os códigos em um local seguro.</span></label>
                <button class="bt bt-principal grupo-rodape" type="button" data-concluir-2fa disabled>Concluir</button>`;
              $('[data-copiar-recuperacao]', m).addEventListener('click', async () => { if (await copiar(r.recovery.join('\n'))) avisar('Códigos copiados. Guarde em local seguro.'); });
              $('[data-guardado]', m).addEventListener('change', e => { $('[data-concluir-2fa]', m).disabled = !e.currentTarget.checked; $('[data-fechar]', m).disabled = !e.currentTarget.checked; });
              $('[data-concluir-2fa]', m).addEventListener('click', () => { $('[data-fechar]', m).click(); $('#btSeguranca').focus(); });
            } catch (e) { erro(e.message + ' Confira o código da conta DMK e tente novamente.'); }
            finally { confirmar.disabled = false; if ($('[data-confirmar-2fa]', m)) $('[data-fechar]', m).disabled = false; }
          });
          $('#novaSenha2fa', m).focus();
        } catch (e) { erro(e.message); bt.disabled = false; }
      });
    } catch (e) { if (m.isConnected) corpo.innerHTML = `<p class="aviso perigo" role="alert">${esc(e.message)}</p>`; }
  }

  // Copiar com retorno visual (o ícone vira um check por um instante). Sem avisos nativos; se o
  // navegador negar a área de transferência, o texto fica selecionado para copiar com Ctrl+C.
  async function copiar(texto, bt) {
    // 1.3.5: alguns navegadores (janela embutida, aba sem permissão) negam navigator.clipboard e o botão não fazia
    // nada. Segunda tentativa pelo método antigo, com um campo temporário; se as duas falharem, avisa o que fazer.
    let ok = false;
    try { await navigator.clipboard.writeText(texto); ok = true; } catch {}
    if (!ok) {
      const t = document.createElement('textarea'); t.value = texto; t.setAttribute('readonly', ''); t.className = 'fora-da-tela';
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, texto.length);
      try { ok = document.execCommand('copy'); } catch {}
      t.remove();
    }
    if (!ok) { avisar('O navegador não deixou copiar. O texto ficou selecionado: aperte Ctrl+C.'); return false; }
    if (bt) { const use = bt.querySelector('use'), antes = use.getAttribute('href'); use.setAttribute('href', '#i-ok'); bt.classList.add('copiado'); setTimeout(() => { use.setAttribute('href', antes); bt.classList.remove('copiado'); }, 1600); }
    return true;
  }
  $('#btCopiarComando').addEventListener('click', async () => { if (!await copiar($('#cmdChave').value, $('#btCopiarComando'))) $('#cmdChave').select(); });

  // Lista vazia nunca é só texto solto: ilustração + título + explicação (padrão do sistema).
  const vazioHtml = (titulo, texto) => `<svg aria-hidden="true"><use href="#i-vazio"/></svg><strong>${esc(titulo)}</strong><span>${esc(texto)}</span>`;
  const vazioCelula = (colunas, titulo, texto) => `<tr><td colspan="${colunas}" class="vazio">${vazioHtml(titulo, texto)}</td></tr>`;

  // ---------- direitos, termos e privacidade ----------
  // Fica no painel (sem internet) e aponta para os documentos do repositório, que são a versão oficial.
  function abrirDireitos() {
    abrirModal({ titulo: 'Direitos, termos e privacidade', icone: 'escudo', estreito: true, corpo: `
      <p class="nota"><b>DMK WhatsApp</b> — conector de mensagens desenvolvido por <b>Danilo Silva dos Santos (DMK Soluções)</b>.
        © 2026. Todos os direitos reservados.</p>
      <ul class="pontos">
        <li><b>Uso</b><span>Só com autorização por escrito do titular, mesmo com o repositório público.</span></li>
        <li><b>Repositório</b><span>Público para consulta, auditoria e atualização — isso não é permissão de uso.</span></li>
        <li><b>Dados pessoais</b><span>LGPD: a empresa que usa é a controladora; a DMK Soluções atua como operadora.</span></li>
        <li><b>Conversas</b><span>Histórico e anexos ficam no servidor da própria empresa, por 180 dias.</span></li>
        <li><b>Contato</b><span>Danilo Silva dos Santos — DMK Soluções — dmksolucoessmart@gmail.com</span></li>
      </ul>
      <p class="nota">A conexão com o WhatsApp é feita pela biblioteca de código aberto <b>Baileys</b>
        (MIT — WhiskeySockets), executada no próprio servidor. Este conector <b>não é produto do WhatsApp nem da Meta</b>,
        não tem relação nem aprovação dessas empresas e não usa a API oficial. "WhatsApp" é marca da Meta Platforms, Inc.</p>
      <p class="nota">Documentos completos no repositório <code>89AE-5978/dmk-whatsapp</code>: <code>LICENSE</code>,
        <code>docs/TERMOS-DE-USO.md</code>, <code>docs/POLITICA-DE-PRIVACIDADE.md</code> e <code>docs/CREDITOS.md</code>.</p>` });
  }
  $('#btDireitos').addEventListener('click', abrirDireitos);
  $('#btDireitosEntrada').addEventListener('click', abrirDireitos);

  // ---------- atualização do conector pelo painel ----------
  // GET /atualizacao compara as versões; POST grava o pedido que o systemd (root) atende com o
  // atualizar.sh de sempre (backup e volta automática). Aqui só acompanhamos pelo /health.
  $('#btAtualizacao').addEventListener('click', () => {
    const m = abrirModal({ titulo: 'Atualização do conector', estreito: true, corpo: `
      <div class="dados">
        <div class="dado"><span>Instalada</span><b data-at-atual>…</b></div>
        <div class="dado"><span>Publicada</span><b data-at-nova>consultando…</b></div>
      </div>
      <p class="aviso" data-at-aviso hidden></p>
      <p class="nota">A atualização guarda backup e, se algo não voltar, o conector repõe a versão anterior sozinho. As sessões reconectam com a credencial salva.</p>`,
      rodape: [
        { texto: 'Buscar de novo', onClick: (mm, bt) => consultarAtualizacao(mm, bt) },
        { texto: 'Atualizar agora', principal: true, onClick: (mm, bt) => pedirAtualizacao(mm, bt) },
      ] });
    $('[data-acao="1"]', m).disabled = true;
    consultarAtualizacao(m);
  });
  async function consultarAtualizacao(m, bt) {
    const aviso = $('[data-at-aviso]', m); aviso.hidden = true; aviso.className = 'aviso';
    try {
      const e = await chamar('GET', '/atualizacao', null, bt);
      $('[data-at-atual]', m).textContent = e.versao_atual;
      $('[data-at-nova]', m).textContent = e.versao_nova || '—';
      $('[data-acao="1"]', m).disabled = !(e.ha_nova && e.gatilho_pronto);
      if (e.erro) { aviso.textContent = e.erro; aviso.hidden = false; }
      else if (!e.ha_nova) { aviso.textContent = 'Já está na versão mais nova.'; aviso.classList.add('ok'); aviso.hidden = false; }
      else if (!e.gatilho_pronto) { aviso.textContent = 'Há versão nova, mas o gatilho ainda não existe nesta VPS. Rode uma vez, como root: bash /opt/dmk-whatsapp/instalar/atualizar.sh — das próximas vezes este botão resolve sozinho.'; aviso.hidden = false; }
      else { aviso.textContent = 'Versão nova disponível. A atualização leva por volta de um minuto e o painel reconecta sozinho.'; aviso.hidden = false; }
    } catch {}
  }
  async function pedirAtualizacao(m, bt) {
    if (m.dataset.pronta) return location.reload();
    const aviso = $('[data-at-aviso]', m), daqui = $('[data-at-atual]', m).textContent;
    const r = await chamar('POST', '/atualizacao', {}, bt).catch(() => null); if (!r) return;
    bt.disabled = true; $('[data-acao="0"]', m).disabled = true;
    aviso.className = 'aviso'; aviso.hidden = false;
    aviso.textContent = `Atualizando ${r.de} → ${r.para}… O conector reinicia sozinho; esta tela avisa quando terminar.`;
    const inicio = Date.now();
    const olhar = async () => {
      if (!document.body.contains(m)) return;
      try {
        const h = await (await fetch('/health', { cache: 'no-store' })).json();
        if (h.versao && h.versao !== daqui) {
          m.dataset.pronta = '1'; aviso.className = 'aviso ok';
          aviso.textContent = `Atualizado para ${h.versao}. Recarregue a página para ver tudo novo.`;
          const b1 = $('[data-acao="1"]', m); b1.textContent = 'Recarregar'; b1.disabled = false; return;
        }
      } catch {}
      if (Date.now() - inicio > 5 * 60000) { aviso.className = 'aviso perigo'; aviso.textContent = 'Não concluiu em 5 minutos — pode ter voltado sozinha para a versão anterior. Na VPS: journalctl -u dmk-wa-atualizar -n 40 --no-pager'; return; }
      setTimeout(olhar, 3000);
    };
    setTimeout(olhar, 5000);
  }

  // ---------- carregar / render ----------
  const ESTADOS = { CONECTADO: ['Conectado', 'on'], AGUARDANDO_QR: ['Aguardando QR', 'qr'], INICIANDO: ['Iniciando', 'qr'], RECONECTANDO: ['Reconectando', 'qr'], DESCONECTADO: ['Desconectado', 'off'], SUBSTITUIDA: ['Aberta em outro lugar', 'erro'], ERRO: ['Erro', 'erro'] };
  // 1.3.8 — "Conectado" não garante recebimento: quando o conector sabe que o WhatsApp não está entregando
  // mensagens a esta sessão (recebendo === false), o selo muda para "Conectado · sem receber".
  const seloSessao = (s) => s.status === 'CONECTADO' && s.recebendo === false ? '<span class="selo erro" title="O WhatsApp não está entregando mensagens a este aparelho. Conectado, mas sem receber. Use Reiniciar.">Sem receber</span>' : selo(s.status);
  // "há 5 min", "há 3 h", "há 2 d" — para ver de relance se a sessão parou de receber.
  const haQuanto = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 2880 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`; };
  function selo(estado) { const [texto, classe] = ESTADOS[estado] || [estado, 'off']; return `<span class="selo ${classe}">${texto}</span>`; }
  function kpis() {
    const total = sessoes.length, conectadas = sessoes.filter((s) => s.status === 'CONECTADO').length;
    const sistemas = sessoes.reduce((n, s) => n + s.autorizacoes, 0), fila = sessoes.reduce((n, s) => n + s.eventos_pendentes, 0);
    const erro = sessoes.filter((s) => s.erro || (s.status === 'CONECTADO' && s.recebendo === false)).length;
    $('#kpis').innerHTML = [
      ['i-wifi', total, 'sessão(ões)'], ['i-fone', conectadas, 'conectada(s)'],
      ['i-chave', sistemas, 'sistema(s) ligado(s)'], ['i-fila', fila, 'evento(s) na fila'],
      ['i-alerta', erro, 'com erro'],
    ].map(([icone, numero, rotulo]) => `<div class="kpi"><svg><use href="#${icone}"/></svg><div><b>${numero}</b><span>${rotulo}</span></div></div>`).join('');
  }
  function linhas() {
    const termo = filtroTexto.trim().toLowerCase();
    return sessoes.filter((s) => (!filtroEstados.size || filtroEstados.has(s.status)) &&
      (!termo || [s.id, s.nome, s.dono, s.telefone].some((v) => String(v || '').toLowerCase().includes(termo))));
  }
  function render() {
    kpis();
    const lista = linhas();
    $('#corpo').innerHTML = lista.map((s) => `<tr data-id="${s.id}">
      <td class="id">${s.id}</td><td>${seloSessao(s)}</td><td>${s.telefone || '—'}</td>
      <td>${esc(s.dono)}</td><td>${esc(s.nome)}</td><td class="num">${s.autorizacoes}</td><td class="num">${s.eventos_pendentes}</td>
    </tr>`).join('');
    $('#vazio').hidden = lista.length > 0;
    $('#vazio').innerHTML = sessoes.length
      ? vazioHtml('Nenhuma sessão com esse filtro', 'Limpe a pesquisa ou os filtros para ver as outras sessões.')
      : vazioHtml('Tudo certo por aqui', 'Nenhuma sessão criada ainda. Clique em "Nova sessão" para ligar o primeiro número.');
    $('#contaFiltros').hidden = !filtroEstados.size; $('#contaFiltros').textContent = filtroEstados.size;
    $$('#corpo tr').forEach((tr) => tr.addEventListener('click', () => abrirFicha(Number(tr.dataset.id))));
  }
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function carregar() {
    const { sessoes: lista } = await api('GET', '/sessoes');
    sessoes = lista.slice().sort((a, b) => a.id - b.id); render();
    const aberto = $('.modal[data-id]');
    if (aberto) { const id = Number(aberto.dataset.id); atualizarFichaAberta(id); atualizarQrSeNecessario(id); }
  }
  function iniciar() {
    fetch('/health').then((r) => r.json()).then((j) => { $('#versao').textContent = 'v' + j.versao + (j.simulado ? ' · SIMULADO' : ''); }).catch(() => {});
    const tentar = () => carregar().then(() => $('#pontoServico').classList.remove('off')).catch((e) => { $('#pontoServico').classList.add('off'); avisar(e.message); });
    tentar();
    clearInterval(atualizando); atualizando = setInterval(tentar, 4000);
  }
  $('#btAtualizar').addEventListener('click', () => carregar().catch((e) => avisar(e.message)));
  $('#busca').addEventListener('input', (ev) => { filtroTexto = ev.target.value; render(); });

  // ---------- filtros (diálogo único do sistema) ----------
  function abrirFiltros() {
    const atual = new Set(filtroEstados);
    // Sem caixa de marcar do navegador (saía gigante e desalinhada, herdando o estilo dos campos de texto):
    // cada estado é um botão de liga/desliga com o mesmo selo colorido da lista.
    const m = abrirModal({ titulo: 'Filtros', icone: 'filtro', estreito: true, corpo: `<div class="campos">
      <div class="campo"><label>Estado da sessão</label><div class="opcoes-filtro" role="group" aria-label="Estado da sessão">${Object.keys(ESTADOS).map((valor) =>
        `<button type="button" class="opcao-filtro" data-valor="${valor}" aria-pressed="${atual.has(valor)}"><span class="marca-filtro"><svg><use href="#i-ok"/></svg></span>${selo(valor)}</button>`).join('')}</div>
        <span class="dica">Toque nos estados que quer ver. Sem nenhum marcado, a lista mostra todos.</span></div>
    </div>`, rodape: [
      { texto: 'Limpar', onClick: (mm) => { filtroEstados = new Set(); render(); mm.remove(); fundo.hidden = true; } },
      { texto: 'Aplicar', principal: true, onClick: (mm) => {
        filtroEstados = new Set($$('.opcao-filtro[aria-pressed=true]', mm).map((c) => c.dataset.valor)); render(); mm.remove(); fundo.hidden = true; } },
    ] });
    $$('.opcao-filtro', m).forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  }
  $('#btFiltros').addEventListener('click', abrirFiltros);

  // ---------- modal genérico ----------
  function abrirModal({ titulo, corpo, rodape = [], estreito = false, id, icone = 'marca', abas = '' }) {
    fundo.hidden = false;
    const m = document.createElement('div'); m.className = 'modal' + (estreito ? ' estreito' : ''); if (id) m.dataset.id = id;
    // Cabeçalho padrão: ícone + título + fechar. Abas (quando há) ficam numa faixa própria, fora do corpo que rola.
    // Sem botões, não há rodapé (antes sobrava uma faixa vazia esticada embaixo da ficha).
    m.innerHTML = `<header><span class="chip-modal"><svg><use href="#i-${icone}"/></svg></span><h2>${esc(titulo)}</h2><button class="bt bt-icone" data-fechar title="Fechar" aria-label="Fechar"><svg><use href="#i-fechar"/></svg></button></header>
      ${abas}<div class="corpo-modal">${corpo}</div>
      ${rodape.length ? `<footer>${rodape.map((b, i) => `<button class="bt ${b.principal ? 'bt-principal' : ''} ${b.perigo ? 'bt-perigo' : ''}" data-acao="${i}">${esc(b.texto)}</button>`).join('')}</footer>` : ''}`;
    document.body.appendChild(m);
    const fechar = () => { if ($('[data-fechar]', m).disabled) return; m.remove(); if (!$('.modal')) fundo.hidden = true; };
    $('[data-fechar]', m).addEventListener('click', fechar);
    fundo.onclick = () => $$('.modal').forEach((x) => { if (x === document.body.lastElementChild) fechar(); });
    rodape.forEach((b, i) => $(`[data-acao="${i}"]`, m).addEventListener('click', (ev) => b.onClick(m, ev.currentTarget)));
    return m;
  }

  // ---------- nova sessão ----------
  $('#btNova').addEventListener('click', () => {
    const m = abrirModal({ titulo: 'Nova sessão', estreito: true, corpo: `<div class="campos">
      <div class="campo"><label for="novoNome">Nome</label><input id="novoNome" maxlength="60" placeholder='Ex.: "Atendimento"'></div>
      <div class="campo"><label for="novoDono">Sistema dono</label><input id="novoDono" maxlength="40" placeholder="Ex.: gestao, smartcore, prisma-loja1">
        <span class="dica">Minúsculas, números e hífen. Cada sistema diferente usa um nome diferente.</span></div>
    </div>`, rodape: [{ texto: 'Criar', principal: true, onClick: async (mm, bt) => {
      const nome = $('#novoNome', mm).value.trim(), dono = $('#novoDono', mm).value.trim();
      if (!nome || !dono) return avisar('Informe nome e sistema dono.');
      const s = await chamar('POST', '/sessoes', { nome, dono }, bt); mm.remove(); fundo.hidden = true; await carregar(); abrirFicha(s.id);
    } }] });
    $('#novoNome', m).focus();
  });

  // ---------- ficha da sessão (abas) ----------
  async function abrirFicha(id) {
    const s = sessoes.find((x) => x.id === id); if (!s) return;
    const m = abrirModal({ titulo: `${s.nome} · sessão ${s.id}`, id, icone: 'fone', abas: `
      <div class="abas" role="tablist">
        <button class="aba" role="tab" aria-selected="true" data-aba="geral">Geral</button>
        <button class="aba" role="tab" aria-selected="false" data-aba="atendimentos">Atendimentos</button>
        <button class="aba" role="tab" aria-selected="false" data-aba="chatbot">Chatbot</button>
        <button class="aba" role="tab" aria-selected="false" data-aba="sistemas">Sistemas ligados</button>
      </div>`, corpo: `
      <div data-painel="geral"></div><div data-painel="atendimentos" hidden></div><div data-painel="chatbot" hidden></div><div data-painel="sistemas" hidden></div>`, rodape: [] });
    $$('.aba', m).forEach((a) => a.addEventListener('click', () => {
      $$('.aba', m).forEach((x) => x.setAttribute('aria-selected', String(x === a)));
      $$('[data-painel]', m).forEach((p) => p.hidden = p.dataset.painel !== a.dataset.aba);
      if (a.dataset.aba === 'sistemas') carregarAutorizacoes(m, id);
      if (a.dataset.aba === 'atendimentos') carregarAtendimentos(m, id, true);
      if (a.dataset.aba === 'chatbot') carregarChatbot(m, id);
    }));
    desenharGeral(m, s);
    atualizarFichaAberta(id);
    atualizarQrSeNecessario(id);
  }
  // A lista (GET /sessoes, usada no polling) não traz o QR; só o detalhe de uma sessão (GET /sessoes/:id) traz.
  // Por isso, com a ficha aberta e aguardando QR, busca o detalhe à parte em vez de confiar só na lista.
  async function atualizarQrSeNecessario(id) {
    const s = sessoes.find((x) => x.id === id);
    if (!s || s.status !== 'AGUARDANDO_QR') return;
    try { Object.assign(s, await api('GET', `/sessoes/${id}`)); atualizarFichaAberta(id); } catch {}
  }
  function desenharGeral(m, s) {
    const painel = $('[data-painel=geral]', m);
    painel.innerHTML = `
      <div class="dados">
        <div class="dado"><span>Estado</span>${seloSessao(s)}</div>
        <div class="dado"><span>Número</span><b>${s.telefone || '—'}</b></div>
        <div class="dado"><span>Dono</span><b>${esc(s.dono)}</b></div>
        <div class="dado"><span>Criada em</span><b>${new Date(s.criada_em).toLocaleString('pt-BR')}</b></div>
        <div class="dado"><span>Última recebida</span><b title="${s.ultima_recebida ? new Date(s.ultima_recebida).toLocaleString('pt-BR') : ''}">${s.ultima_recebida ? haQuanto(s.ultima_recebida) : '—'}</b></div>
        <div class="dado"><span>Eventos na fila</span><b>${s.eventos_pendentes}</b></div>
        <div class="dado"><span>Distribuição</span><b title="${s.distribuicao === 'todos' ? 'Todas as conexões recebem tudo' : 'Lead aparece para todas; quem assume fica com a conversa'}">${s.distribuicao === 'todos' ? 'Todos' : 'Leads'}</b></div>
        <div class="dado"><span>Em atendimento · leads</span><b>${s.atendimentos ? s.atendimentos.em_atendimento + ' · ' + s.atendimentos.leads : '—'}</b></div>
      </div>
      ${s.erro ? `<p class="aviso perigo">${esc(s.erro)}</p>` : ''}
      ${s.status === 'CONECTADO' && s.recebendo === false ? '<p class="aviso perigo">Conectado, mas o WhatsApp não está entregando mensagens a este aparelho. Use Reiniciar. Se continuar, será preciso parear de novo (Trocar número, com o mesmo celular).</p>' : ''}
      <div data-qr></div>
      <div class="grupo-bt grupo-rodape">
        ${s.ativa && s.status !== 'CONECTADO' ? '' : s.ativa
          ? '<button class="bt" data-acao-ficha="pausar"><svg><use href="#i-pausa"/></svg><span>Pausar</span></button>'
          : '<button class="bt bt-principal" data-acao-ficha="conectar"><svg><use href="#i-play"/></svg><span>Conectar</span></button>'}
        <button class="bt" data-acao-ficha="reiniciar"><svg><use href="#i-girar"/></svg><span>Reiniciar</span></button>
        <button class="bt" data-acao-ficha="teste"><svg><use href="#i-ok"/></svg><span>Testar</span></button>
        <button class="bt" data-acao-ficha="autorizar"><svg><use href="#i-chave"/></svg><span>Ligar sistema</span></button>
        <button class="bt bt-perigo" data-acao-ficha="trocar-numero"><svg><use href="#i-wifi"/></svg><span>Trocar número</span></button>
        <button class="bt bt-perigo" data-acao-ficha="excluir" title="Excluir esta sessão"><svg><use href="#i-lixo"/></svg><span>Excluir</span></button>
      </div>`;
    $$('[data-acao-ficha]', m).forEach((bt) => bt.addEventListener('click', () => acaoFicha(m, s.id, bt.dataset.acaoFicha, bt)));
  }
  function atualizarFichaAberta(id) {
    const s = sessoes.find((x) => x.id === id), m = $(`.modal[data-id="${id}"]`); if (!s || !m) return;
    const aba = $('.aba[aria-selected=true]', m)?.dataset.aba || 'geral';
    if (aba === 'geral') desenharGeral(m, s);
    if (aba === 'atendimentos') carregarAtendimentos(m, id, false);
    if (aba === 'chatbot') carregarChatbot(m, id);
    const alvoQr = $('[data-qr]', m);
    if (alvoQr) alvoQr.innerHTML = s.status === 'AGUARDANDO_QR' && s.qr ? `<div class="quadro-qr"><img src="${s.qr}" alt="QR Code do WhatsApp" width="240" height="240"><p>No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho, e aponte para este código. Ele é renovado sozinho enquanto não for lido.</p></div>` : '';
  }
  async function acaoFicha(m, id, acao, bt) {
    if (acao === 'teste') return abrirTeste(id);
    if (acao === 'conectar' || acao === 'reiniciar') { await chamar('POST', `/sessoes/${id}/${acao}`, null, bt); await carregar(); return atualizarQrSeNecessario(id); }
    if (acao === 'pausar') { await chamar('POST', `/sessoes/${id}/pausar`, null, bt); return carregar(); }
    if (acao === 'autorizar') return abrirAutorizar(id);
    if (acao === 'trocar-numero') return confirmarPerigo('Trocar o número', 'O número atual é desconectado agora mesmo e um novo QR é mostrado. Os sistemas ligados a esta sessão passam a falar pelo número novo.', async (bt2) => { await chamar('POST', `/sessoes/${id}/novo-qr`, { confirmado: true }, bt2); m.querySelector('.aba').click(); await carregar(); return atualizarQrSeNecessario(id); });
    if (acao === 'excluir') return confirmarPerigo('Excluir sessão', 'O número é desconectado e as autorizações desta sessão deixam de valer. O que os sistemas já gravaram do lado deles continua lá.', async (bt2) => { await chamar('POST', `/sessoes/${id}/excluir`, { confirmado: true }, bt2); m.remove(); fundo.hidden = true; return carregar(); });
  }
  // ---------- teste da sessão (checagens + envio de teste opcional) ----------
  // Abre já conferindo (sem enviar nada). "Enviar teste" manda UMA mensagem real para o número
  // informado — por isso só envia se o campo for preenchido. Recebimento: responda no celular e
  // use "Conferir de novo" — a checagem de última recebida avança.
  function abrirTeste(id) {
    const m = abrirModal({ titulo: 'Teste da sessão', estreito: true, corpo: `
      <ul class="checagens" data-teste-lista><li data-ok="null"><span class="sinal"><svg><use href="#i-girar"/></svg></span><div><b>Conferindo…</b><span>Consultando a sessão.</span></div></li></ul>
      <div class="campo"><label for="telTeste">Enviar mensagem de teste para (opcional)</label><input id="telTeste" inputmode="numeric" maxlength="15" placeholder="DDI+DDD+número, ex.: 5587999990000" spellcheck="false">
        <span class="dica">Só envia se você preencher. Use um número seu: a mensagem sai de verdade por esta sessão.</span></div>`,
      rodape: [
        { texto: 'Conferir de novo', onClick: (mm, bt) => rodarTeste(mm, id, bt, false) },
        { texto: 'Enviar teste', principal: true, onClick: (mm, bt) => rodarTeste(mm, id, bt, true) },
      ] });
    rodarTeste(m, id);
  }
  async function rodarTeste(m, id, bt, comEnvio) {
    const telefone = comEnvio ? $('#telTeste', m).value.replace(/\D/g, '') : '';
    if (comEnvio && !telefone) { avisar('Preencha o número para enviar a mensagem de teste.'); $('#telTeste', m).focus(); return; }
    const r = await chamar('POST', `/sessoes/${id}/teste`, telefone ? { telefone } : null, bt).catch(() => null); if (!r || !document.body.contains(m)) return;
    const icone = (ok) => ok === true ? 'i-ok' : ok === false ? 'i-fechar' : 'i-fila';
    $('[data-teste-lista]', m).innerHTML = r.checks.map((c) => `<li data-ok="${c.ok}"><span class="sinal"><svg><use href="#${icone(c.ok)}"/></svg></span><div><b>${esc(c.nome)}</b><span>${esc(c.detalhe)}</span></div></li>`).join('');
  }

  function confirmarPerigo(titulo, texto, onConfirmar) {
    abrirModal({ titulo, estreito: true, corpo: `<p class="aviso perigo">${esc(texto)}</p>`, rodape: [
      // Fecha só este aviso: se a ficha continua aberta por baixo, o fundo escurecido continua.
      { texto: 'Cancelar', onClick: (m) => { m.remove(); if (!$('.modal')) fundo.hidden = true; } },
      { texto: 'Confirmar', perigo: true, onClick: async (m, bt) => { await onConfirmar(bt); m.remove(); if (!$('.modal')) fundo.hidden = true; } },
    ] });
  }

  // ---------- autorizar sistema ----------
  function abrirAutorizar(id) {
    const m = abrirModal({ titulo: 'Ligar sistema', estreito: true, corpo: `<p class="aviso">Cada sistema ligado é uma conexão com ID próprio. Ele recebe os leads (primeiro contato) deste número; quando assume ou responde um lead, a conversa fica só com ele até finalizar.</p>
      <div class="campos campos-espaco">
        <div class="campo"><label for="autNome">Nome (aparece na lista de sistemas ligados)</label><input id="autNome" maxlength="100" placeholder='Ex.: "Site da gestão"'></div>
        <div class="campo"><label for="autSistema">Sistema</label><input id="autSistema" maxlength="150" placeholder="Ex.: gestao"></div>
        <div class="campo"><label>Tipo</label><div class="grupo-bt seg" data-tipo-nova>
          <button type="button" class="bt bt-mini bt-principal" data-t="atendimento">Atendimento</button><button type="button" class="bt bt-mini" data-t="avisos">Avisos</button></div>
          <span class="dica">Atendimento: assume a conversa quando responde. Avisos (cobrança, alertas): envia sem assumir.</span></div>
      </div>`, rodape: [{ texto: 'Gerar código', principal: true, onClick: async (mm, bt) => {
        const nome = $('#autNome', mm).value.trim(), sistema = $('#autSistema', mm).value.trim(), tipo = $('[data-tipo-nova] .bt-principal', mm).dataset.t;
        if (!nome || !sistema) return avisar('Informe nome e sistema.');
        const a = await chamar('POST', `/sessoes/${id}/autorizacoes`, { nome, sistema, tipo, confirmado: true }, bt);
        mm.remove(); fundo.hidden = true; mostrarCodigo(a.code);
      } }] });
    $$('[data-tipo-nova] .bt', m).forEach((b) => b.addEventListener('click', () => $$('[data-tipo-nova] .bt', m).forEach((x) => x.classList.toggle('bt-principal', x === b))));
  }
  function mostrarCodigo(codigo) {
    abrirModal({ titulo: 'Código gerado', estreito: true, corpo: `
      <p>Vale 10 minutos e um uso só. Entregue este código a quem for ligar o sistema (veja também <code>docs/PROMPT-PARA-AGENTES.md</code> no repositório).</p>
      <div class="codigo"><input readonly value="${esc(codigo)}" id="valorCodigo"><button class="bt bt-icone" id="btCopiar" title="Copiar"><svg><use href="#i-copiar"/></svg></button></div>`,
      rodape: [{ texto: 'Fechar', principal: true, onClick: (m) => { m.remove(); fundo.hidden = true; } }] });
    $('#btCopiar').addEventListener('click', async () => { if (!await copiar(codigo, $('#btCopiar'))) $('#valorCodigo').select(); });
  }

  // ---------- sistemas ligados ----------
  // Cada sistema busca os eventos a cada poucos segundos. Ligado, com mais de 2 minutos sem consultar, é ele que
  // parou (reiniciou e não voltou, perdeu a rede, foi desligado) — a fila dele cresce e as mensagens não aparecem lá.
  function consulta(a) {
    if (a.revoked_at || !a.paired) return '—';
    // 1.3.6: "consulta" é BUSCAR mensagens (last_events_at). Sistema que só envia (avisos, alertas) nunca busca —
    // isso é normal e não é "parado".
    if (!a.last_events_at) return a.tipo === 'avisos' ? '<span class="selo off" title="Conexão de avisos: envia e não recebe conversas">Só envia</span>'
      : '<span class="selo qr" title="Este sistema nunca buscou mensagens. Se ele só envia avisos, marque Avisos aqui ao lado. O conector já não entrega conversas a ele.">Só envia ⚠</span>';
    const seg = Math.max(0, Math.round((Date.now() - new Date(a.last_events_at).getTime()) / 1000)); // o protocolo guarda em milissegundos
    const ha = seg < 60 ? 'agora' : seg < 3600 ? 'há ' + Math.round(seg / 60) + ' min' : seg < 86400 ? 'há ' + Math.round(seg / 3600) + ' h' : 'há ' + Math.round(seg / 86400) + ' dia(s)';
    return seg > 120 ? `<span class="selo erro" title="Última busca de mensagens em ${new Date(a.last_events_at).toLocaleString('pt-BR')}">Parado ${ha}</span>` : `<span class="selo on">${ha}</span>`;
  }
  async function carregarAutorizacoes(m, id) {
    const alvo = $('[data-painel=sistemas]', m); alvo.innerHTML = 'Carregando…';
    const { autorizacoes } = await api('GET', `/sessoes/${id}/autorizacoes`);
    alvo.classList.add('quadro');
    alvo.innerHTML = autorizacoes.length ? `<table class="dmk-lista">
      <thead><tr><th>Conexão</th><th>Tipo</th><th>Estado</th><th>Última consulta</th><th class="num">Fila</th><th></th></tr></thead>
      <tbody>${autorizacoes.map((a) => `<tr>
        <td class="contato"><b>${esc(a.label)}</b><small title="ID completo: ${esc(a.id)}">${esc(a.installation)} · ID ${esc(a.id.slice(0, 8))}</small></td>
        <td><div class="grupo-bt seg">${['atendimento', 'avisos'].map((t) => `<button class="bt bt-mini ${a.tipo === t ? 'bt-principal' : ''}" data-tipo="${t}" data-aut="${a.id}" title="${t === 'avisos' ? 'Envia avisos sem assumir a conversa (cobrança, alertas)' : 'Assume a conversa quando responde'}" ${a.revoked_at ? 'disabled' : ''}>${t === 'avisos' ? 'Avisos' : 'Atendimento'}</button>`).join('')}</div></td>
        <td>${a.revoked_at ? '<span class="selo off">Revogada</span>' : a.paired ? '<span class="selo on">Ligada</span>' : '<span class="selo qr">Aguardando</span>'}</td>
        <td>${consulta(a)}</td>
        <td class="num" title="${a.pending ? 'Eventos esperando este sistema buscar' + (a.pending_oldest_at ? '; o mais antigo é de ' + new Date(a.pending_oldest_at).toLocaleString('pt-BR') : '') + '. Some sozinho depois de 7 dias.' : 'Nada esperando'}">${a.pending}</td>
        <td><div class="grupo-bt">${a.pending && !a.revoked_at ? `<button class="bt bt-mini bt-so-icone" data-limpar-fila="${a.id}" title="Esvaziar a fila deste sistema (${a.pending} evento(s))" aria-label="Esvaziar a fila de ${esc(a.label)}"><svg><use href="#i-fila"/></svg></button>` : ''}${a.revoked_at ? '' : `<button class="bt bt-mini bt-so-icone bt-perigo" data-revogar="${a.id}" title="Revogar o acesso deste sistema" aria-label="Revogar o acesso de ${esc(a.label)}"><svg><use href="#i-fechar"/></svg></button>`}<button class="bt bt-mini bt-so-icone" data-excluir-aut="${a.id}" title="Excluir do histórico desta sessão" aria-label="Excluir ${esc(a.label)} do histórico"><svg><use href="#i-lixo"/></svg></button></div></td>
      </tr>`).join('')}</tbody></table>` : `<div class="vazio">${vazioHtml('Nenhum sistema ligado', 'Use "Ligar um sistema" para gerar o código de 10 minutos do primeiro sistema.')}</div>`;
    $$('[data-tipo]', alvo).forEach((bt) => bt.addEventListener('click', async () => { if (bt.classList.contains('bt-principal')) return; await chamar('POST', `/sessoes/${id}/autorizacoes/${bt.dataset.aut}/tipo`, { tipo: bt.dataset.tipo }, bt); carregarAutorizacoes(m, id); }));
    $$('[data-limpar-fila]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Esvaziar a fila', 'Os eventos que esperam este sistema são descartados e ele não vai recebê-los. As mensagens continuam no histórico da sessão.', async (bt2) => { await chamar('POST', `/sessoes/${id}/autorizacoes/${bt.dataset.limparFila}/limpar-fila`, null, bt2); carregarAutorizacoes(m, id); })));
    $$('[data-revogar]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Revogar acesso', 'O sistema para de ler e enviar por esta sessão na próxima consulta.', async (bt2) => { await chamar('POST', `/sessoes/${id}/autorizacoes/${bt.dataset.revogar}/revogar`, null, bt2); carregarAutorizacoes(m, id); carregar(); })));
    $$('[data-excluir-aut]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Excluir do histórico', 'A autorização sai da lista desta sessão. Se ainda estiver ativa, o acesso do sistema é cortado agora. O que o sistema já gravou do lado dele continua lá.', async (bt2) => { await chamar('POST', `/sessoes/${id}/autorizacoes/${bt.dataset.excluirAut}/excluir`, null, bt2); carregarAutorizacoes(m, id); carregar(); })));
  }

  // ---------- chatbot (atendimento automático por regras) ----------
  // O fluxograma é desenhado no sistema de cada empresa, com a chave que ela já tem. Aqui o administrador
  // liga/desliga, escolhe quem responde os contatos novos, copia um modelo pronto e acompanha as etapas.
  const NOME_MODELO = { departamentos: 'Menu por departamento', fora_do_horario: 'Recado fora do horário' };
  // Em que pé está cada contato: dentro do fluxograma, em espera (o robô fica calado) ou com atendente.
  const FASE = { fluxo: ['', 'qr'], aguardando: ['Esperando atendente', 'off'], humano: ['Com atendente', 'on'], fim: ['Encerrado · em carência', 'off'] };
  async function carregarChatbot(ficha, id) {
    const alvo = $('[data-painel=chatbot]', ficha);
    let dados, estados;
    try { [dados, estados] = await Promise.all([api('GET', `/sessoes/${id}/chatbot`), api('GET', `/sessoes/${id}/chatbot/estados`)]); }
    catch (e) { return avisar(e.message); }
    const assinatura = JSON.stringify([dados, estados]);
    if (alvo.dataset.assinatura === assinatura) return; // redesenha só quando muda
    alvo.dataset.assinatura = assinatura;
    const linhas = dados.conexoes.map((c) => `<tr>
      <td class="contato"><b>${esc(c.label)}</b><small>${c.nos ? esc(c.nome || 'Fluxo') + ' · ' + c.nos + ' etapa(s)' : 'sem fluxo ainda'}</small></td>
      <td><div class="grupo-bt seg">
        <button class="bt bt-mini ${c.ativo ? 'bt-principal' : ''}" data-bot-ativo="${c.conexao}" data-valor="1" title="Ligar o atendimento automático desta conexão"${c.nos ? '' : ' disabled'}>Ligado</button>
        <button class="bt bt-mini ${c.ativo ? '' : 'bt-principal'}" data-bot-ativo="${c.conexao}" data-valor="0" title="Desligar o atendimento automático">Desligado</button>
      </div></td>
      <td>${c.atende_novos ? '<span class="selo on">Atende novos</span>' : `<button class="bt bt-mini" data-bot-novos="${c.conexao}" title="Fazer esta conexão responder os contatos novos"${c.nos ? '' : ' disabled'}>Usar esta</button>`}</td>
      <td class="num">${c.em_fluxo}</td>
      <td><div class="grupo-bt"><button class="bt bt-mini bt-so-icone" data-bot-modelo="${c.conexao}" title="Copiar um fluxo pronto para esta conexão"><svg><use href="#i-copiar"/></svg></button></div></td>
    </tr>`).join('');
    alvo.innerHTML = `<div class="quadro"><table class="dmk-lista">
        <thead><tr><th>Conexão</th><th>Situação</th><th>Contatos novos</th><th class="num">No fluxo</th><th></th></tr></thead>
        <tbody>${linhas || vazioCelula(5, 'Nenhum sistema ligado', 'Os sistemas ligados a esta sessão aparecem aqui.')}</tbody></table></div>
      <p class="nota">O fluxograma é montado no sistema de cada empresa, com a chave que ela já usa. Aqui você liga, desliga e acompanha.</p>
      <div class="quadro quadro-espaco"><table class="dmk-lista">
        <thead><tr><th>Contato</th><th>Situação</th><th>Desde</th><th></th></tr></thead>
        <tbody>${estados.states.length ? estados.states.map((e) => { const [rotulo, cor] = FASE[e.phase] || FASE.fluxo; return `<tr>
          <td>${esc(e.peer.split('@')[0])}</td>
          <td><span class="selo ${cor}">${esc(rotulo || 'Etapa ' + (e.node || '—'))}</span></td>
          <td>${new Date(e.since).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
          <td><div class="grupo-bt">
            ${e.phase === 'fluxo' ? `<button class="bt bt-mini" data-bot-sair="${esc(e.peer)}" title="Tirar do fluxo e deixar para um atendente">Tirar do fluxo</button>` : ''}
            <button class="bt bt-mini bt-perigo" data-bot-ignorar="${esc(e.peer)}" title="Este contato nunca mais passa pelo robô">Nunca atender</button>
          </div></td>
        </tr>`; }).join('') : vazioCelula(4, 'Tudo certo por aqui', 'Ninguém está no fluxo do robô agora.')}</tbody></table></div>
      ${estados.ignored.length ? `<div class="quadro quadro-espaco"><table class="dmk-lista">
        <thead><tr><th>Nunca atender pelo robô</th><th>Desde</th><th></th></tr></thead>
        <tbody>${estados.ignored.map((x) => `<tr><td>${esc(x.peer.split('@')[0])}</td>
          <td>${new Date(x.since).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
          <td><div class="grupo-bt"><button class="bt bt-mini" data-bot-voltar="${esc(x.peer)}" title="Voltar a atender este contato pelo robô">Voltar a atender</button></div></td>
        </tr>`).join('')}</tbody></table></div>` : ''}`;
    const mandar = async (cid, corpo, bt) => { await chamar('POST', `/sessoes/${id}/autorizacoes/${cid}/bot`, corpo, bt); alvo.dataset.assinatura = ''; carregarChatbot(ficha, id); };
    $$('[data-bot-ativo]', alvo).forEach((bt) => bt.addEventListener('click', () => mandar(bt.dataset.botAtivo, { ativo: bt.dataset.valor === '1' }, bt)));
    $$('[data-bot-novos]', alvo).forEach((bt) => bt.addEventListener('click', () => mandar(bt.dataset.botNovos, { atende_novos: true }, bt)));
    $$('[data-bot-modelo]', alvo).forEach((bt) => bt.addEventListener('click', () => escolherModelo(ficha, id, bt.dataset.botModelo, dados.modelos)));
    $$('[data-bot-sair]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Tirar do fluxo', 'O contato sai do atendimento automático e fica esperando um atendente.', async (bt2) => {
      await chamar('POST', `/sessoes/${id}/atendimentos/liberar`, { peer: bt.dataset.botSair }, bt2); alvo.dataset.assinatura = ''; carregarChatbot(ficha, id);
    })));
    const marcar = async (peer, ativo, bt) => { await chamar('POST', `/sessoes/${id}/chatbot/ignorar`, { peer, ativo }, bt); alvo.dataset.assinatura = ''; carregarChatbot(ficha, id); };
    $$('[data-bot-ignorar]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Nunca atender pelo robô', 'Este contato deixa de passar pelo atendimento automático. As mensagens dele continuam chegando normalmente para os atendentes.', (bt2) => marcar(bt.dataset.botIgnorar, true, bt2))));
    $$('[data-bot-voltar]', alvo).forEach((bt) => bt.addEventListener('click', () => marcar(bt.dataset.botVoltar, false, bt)));
  }
  function escolherModelo(ficha, id, cid, modelos) {
    const m = abrirModal({ titulo: 'Copiar um fluxo pronto', estreito: true, corpo: `<p class="nota">O fluxo atual desta conexão é substituído. Depois dá para editar tudo no sistema da empresa.</p>
      <div class="lista-escolha">${(modelos || []).map((x) => `<button class="bt" data-modelo="${esc(x)}"><svg><use href="#i-copiar"/></svg><span>${esc(NOME_MODELO[x] || x)}</span></button>`).join('')}</div>` });
    $$('[data-modelo]', m).forEach((bt) => bt.addEventListener('click', async () => {
      await chamar('POST', `/sessoes/${id}/autorizacoes/${cid}/bot`, { modelo: bt.dataset.modelo }, bt);
      m.remove(); if (!$('.modal')) fundo.hidden = true;
      $('[data-painel=chatbot]', ficha).dataset.assinatura = ''; carregarChatbot(ficha, id);
    }));
  }

  // ---------- atendimentos (quem está atendendo cada conversa) ----------
  // Lista padrão: Pesquisar + modo de distribuição numa linha; cabeçalhos ordenáveis; paginação no rodapé.
  // Redesenha só quando os dados mudam (o polling de 4 s não reseta pesquisa, ordem nem página).
  const SITUACAO = { NOVO: ['Lead', 'qr'], EM_ATENDIMENTO: ['Em atendimento', 'on'], FINALIZADO: ['Finalizada', 'off'] };
  async function carregarAtendimentos(m, id, primeira) {
    const alvo = $('[data-painel=atendimentos]', m);
    if (primeira || !alvo.dataset.pronto) {
      alvo.dataset.pronto = '1'; alvo.innerHTML = `
        <div class="barra-aba">
          <div class="busca"><svg><use href="#i-lupa"/></svg><input type="search" data-at-busca placeholder="Pesquisar contato, nome ou conexão" spellcheck="false"></div>
          <div class="grupo-bt seg" role="group" aria-label="Distribuição">
            <button class="bt bt-mini" data-modo="leads" title="Lead novo aparece para todas as conexões; quem assume fica com a conversa">Leads</button>
            <button class="bt bt-mini" data-modo="todos" title="Todas as conexões recebem e respondem tudo">Todos</button>
          </div>
        </div>
        <div class="quadro"><table class="dmk-lista"><thead><tr>
          <th data-ord="name">Contato</th><th data-ord="state">Situação</th><th data-ord="owner">Atendendo</th><th data-ord="last_at">Última</th><th></th>
        </tr></thead><tbody data-at-corpo></tbody></table><div class="vazio" data-at-vazio hidden></div></div>
        <div class="paginacao" data-at-pag></div>`;
      alvo._estado = { termo: '', ord: 'last_at', desc: true, pagina: 1, por: 10, dados: null, assinatura: '' };
      $('[data-at-busca]', alvo).addEventListener('input', (ev) => { alvo._estado.termo = ev.target.value; alvo._estado.pagina = 1; desenharAtendimentos(m, id); });
      $$('[data-modo]', alvo).forEach((bt) => bt.addEventListener('click', async () => {
        if (alvo._estado.dados?.modo === bt.dataset.modo) return;
        await chamar('POST', `/sessoes/${id}/distribuicao`, { modo: bt.dataset.modo }, bt); await carregar(); carregarAtendimentos(m, id, false);
      }));
      $$('th[data-ord]', alvo).forEach((th) => th.addEventListener('click', () => { const e = alvo._estado; e.desc = e.ord === th.dataset.ord ? !e.desc : false; e.ord = th.dataset.ord; desenharAtendimentos(m, id); }));
    }
    let dados; try { dados = await api('GET', `/sessoes/${id}/atendimentos`); } catch (e) { return avisar(e.message); }
    const assinatura = JSON.stringify(dados);
    if (assinatura === alvo._estado.assinatura) return;
    alvo._estado.assinatura = assinatura; alvo._estado.dados = dados; desenharAtendimentos(m, id);
  }
  function desenharAtendimentos(m, id) {
    const alvo = $('[data-painel=atendimentos]', m), e = alvo._estado; if (!e?.dados) return;
    $$('[data-modo]', alvo).forEach((bt) => bt.classList.toggle('bt-principal', bt.dataset.modo === e.dados.modo));
    const termo = e.termo.trim().toLowerCase(), valor = (c) => e.ord === 'owner' ? c.owner?.label || '' : e.ord === 'name' ? c.name || c.phone || '' : String(c[e.ord] ?? '');
    const lista = e.dados.conversas.filter((c) => !termo || [c.phone, c.peer, c.name, c.owner?.label].some((v) => String(v || '').toLowerCase().includes(termo)))
      .sort((a, b) => valor(a).localeCompare(valor(b), 'pt-BR', { numeric: true }) * (e.desc ? -1 : 1));
    const paginas = Math.max(1, Math.ceil(lista.length / e.por)); e.pagina = Math.min(e.pagina, paginas);
    const pagina = lista.slice((e.pagina - 1) * e.por, e.pagina * e.por);
    $$('th[data-ord]', alvo).forEach((th) => th.dataset.dir = th.dataset.ord === e.ord ? (e.desc ? 'desc' : 'asc') : '');
    $('[data-at-corpo]', alvo).innerHTML = pagina.map((c) => { const [t, cl] = SITUACAO[c.state] || [c.state, 'off']; return `<tr>
      <td class="contato"><b>${esc(c.name || c.phone || c.peer)}</b><small>${esc(c.phone || c.peer)}</small></td><td><span class="selo ${cl}">${t}</span></td>
      <td>${c.owner ? esc(c.owner.label) : '<span class="fraco">todas as conexões</span>'}</td>
      <td>${c.last_at ? new Date(c.last_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
      <td><div class="grupo-bt">${c.owner ? `<button class="bt bt-mini bt-icone-mini" data-liberar="${esc(c.peer)}" title="Liberar: finalizar e devolver para todas as conexões"><svg><use href="#i-girar"/></svg></button>` : ''}
        ${e.dados.modo === 'leads' ? `<button class="bt bt-mini bt-icone-mini" data-transferir="${esc(c.peer)}" title="Transferir para outra conexão"><svg><use href="#i-sair"/></svg></button>` : ''}</div></td>
    </tr>`; }).join('');
    const vazio = $('[data-at-vazio]', alvo); vazio.hidden = lista.length > 0;
    vazio.innerHTML = e.dados.conversas.length
      ? vazioHtml('Nenhuma conversa com essa pesquisa', 'Tente outro trecho do nome ou do número.')
      : vazioHtml('Tudo certo por aqui', 'Nenhuma conversa ainda. Elas aparecem assim que o número recebe ou envia mensagens.');
    const nums = []; for (let p = Math.max(1, Math.min(e.pagina - 2, paginas - 4)); p <= Math.min(paginas, Math.max(1, Math.min(e.pagina - 2, paginas - 4)) + 4); p++) nums.push(p);
    $('[data-at-pag]', alvo).innerHTML = `<span class="total">${lista.length} conversa(s)</span><div class="grupo-bt">
      <button class="bt bt-mini" data-pag="${e.pagina - 1}" ${e.pagina <= 1 ? 'disabled' : ''} title="Anterior">‹</button>
      ${nums.map((p) => `<button class="bt bt-mini ${p === e.pagina ? 'bt-principal' : ''}" data-pag="${p}">${p}</button>`).join('')}
      <button class="bt bt-mini" data-pag="${e.pagina + 1}" ${e.pagina >= paginas ? 'disabled' : ''} title="Próxima">›</button>
      ${[10, 25, 50, 100].map((n) => `<button class="bt bt-mini ${n === e.por ? 'bt-principal' : ''}" data-por="${n}" title="${n} por página">${n}</button>`).join('')}</div>`;
    $$('[data-pag]', alvo).forEach((bt) => bt.addEventListener('click', () => { e.pagina = Number(bt.dataset.pag); desenharAtendimentos(m, id); }));
    $$('[data-por]', alvo).forEach((bt) => bt.addEventListener('click', () => { e.por = Number(bt.dataset.por); e.pagina = 1; desenharAtendimentos(m, id); }));
    $$('[data-liberar]', alvo).forEach((bt) => bt.addEventListener('click', () => confirmarPerigo('Liberar conversa', 'A conversa sai de quem está atendendo e volta a ser lead: a próxima mensagem do contato aparece para todas as conexões.', async (bt2) => { await chamar('POST', `/sessoes/${id}/atendimentos/liberar`, { peer: bt.dataset.liberar }, bt2); carregarAtendimentos(m, id, false); })));
    $$('[data-transferir]', alvo).forEach((bt) => bt.addEventListener('click', () => abrirTransferir(m, id, bt.dataset.transferir, e.dados.conversas.find((c) => c.peer === bt.dataset.transferir)?.owner?.id)));
  }
  async function abrirTransferir(ficha, id, peer, donoAtual) {
    const { autorizacoes } = await api('GET', `/sessoes/${id}/autorizacoes`).catch((e) => { avisar(e.message); return { autorizacoes: [] }; });
    const ligadas = autorizacoes.filter((a) => a.paired && !a.revoked_at && a.id !== donoAtual);
    if (!ligadas.length) return avisar('Nenhuma outra conexão ligada a esta sessão para receber a conversa.');
    const m = abrirModal({ titulo: 'Transferir conversa', estreito: true, corpo: `<p class="nota">Escolha a conexão que passa a atender ${esc(peer.split('@')[0])}. A conexão atual deixa de ver a conversa.</p>
      <div class="lista-escolha">${ligadas.map((a) => `<button class="bt" data-para="${a.id}"><svg><use href="#i-chave"/></svg><span>${esc(a.label)} <small>${esc(a.installation)}</small></span></button>`).join('')}</div>` });
    $$('[data-para]', m).forEach((bt) => bt.addEventListener('click', async () => { await chamar('POST', `/sessoes/${id}/atendimentos/transferir`, { peer, para: bt.dataset.para }, bt); m.remove(); carregarAtendimentos(ficha, id, false); }));
  }

  // ---------- início ----------
  fetch('/admin/v1/auth/status').then(r => { if (!r.ok) throw Error('Não foi possível consultar o login.'); return r.json(); }).then(j => {
    usa2fa = j.totp; usaSenha = !!j.password || usa2fa;
    atualizarLogin2fa();
    const guardada = sessionStorage.getItem('dmk-wa-chave'); if (guardada) entrar(guardada);
  }).catch(e => avisar(e.message));
})();

# Laboratório local do DMK WhatsApp (Windows)

Ambiente para desenvolver e testar atualizações do conector **sem número real e sem a VPS**.
Tudo o que é gerado aqui (chave de administrador, sessões, credenciais, conversas, logs) fica em
`dados/` e `logs/`, que o `.gitignore` já deixa fora do Git.

## Pré-requisitos

- Node 22 ou mais novo (`NODE_VERSION` fixa a versão da VPS/CI: 22.23.5). Testado aqui com Node 24.
- `npm install --no-audit --no-fund --no-package-lock` (o `iniciar.ps1` roda sozinho se faltar).
- Para a suíte completa como no CI: WSL com Ubuntu (`wsl -l -v`).

## Iniciar e parar

```powershell
powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1            # modo SIMULADO (padrão)
powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1 -Semear    # sobe e roda o roteiro de fluxos
powershell -ExecutionPolicy Bypass -File lab\parar.ps1
```

- Painel: **http://127.0.0.1:8098/painel** (outra porta: `-Porta 8099`).
- Chave para entrar no painel: `dados\lab-simulado\admin.key` (gerada na primeira partida, só vale aqui).
- Logs: `logs\lab-simulado.log` e `logs\lab-simulado.erros.log`.
- O `parar.ps1` encerra o processo direto (no Windows não há SIGTERM). No simulado não há o que perder;
  no modo real, prefira rodar em primeiro plano (`node conector.js` com as variáveis abaixo) e parar com Ctrl+C,
  para a credencial do WhatsApp ser gravada antes de sair.

### Modo real (só com número de TESTE)

```powershell
powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1 -Real
powershell -ExecutionPolicy Bypass -File lab\parar.ps1 -Real
```

Usa o Baileys de verdade e dados separados em `dados\lab-real`. Criar a sessão e clicar em Conectar mostra
um QR; **lê-lo vincula o número** — faça isso só com um chip de teste e nunca com a mesma credencial da VPS
(as duas cópias se derrubam: estado "Aberta em outro lugar", código 440).

## Variáveis (o `iniciar.ps1` define sozinho)

| Variável | Laboratório | Para quê |
|---|---|---|
| `DMK_WA_DADOS` | `dados\lab-simulado` ou `dados\lab-real` | Pasta de dados (admin.key, conector.json, sessões) |
| `DMK_WA_PORTA` | `8098` | Porta, sempre em 127.0.0.1 |
| `DMK_WA_SIMULADO` | `1` (simulado) / `0` (real) | Motor simulado: não fala com o WhatsApp |

## Roteiro de fluxos com dados fictícios (`lab\fluxos.js`)

Com o conector no modo simulado: `node lab\fluxos.js`. Pode repetir à vontade (reaproveita a sessão e as
credenciais guardadas em `dados\lab-simulado\lab-credenciais.json`). Confere, com empresa, números
(faixa `55009...`) e contatos fictícios:

1. saúde (`/health`), painel e recusa de chave errada;
2. sessão criada → QR → leitura do QR (simulada) → conectada;
3. dois sistemas ligados por código → credencial: **DMK Prisma (lab)** e **Gestão (lab)**;
4. `/routing`, mensagem do cliente chegando como lead às duas conexões;
5. atendimento: Prisma assume (`claim`), Gestão recebe `assigned` e leva 409 ao tentar responder;
6. envio de texto (sem duplicar com o mesmo `request_id`), lista, botões, botões de ação, Pix com e sem valor,
   localização, contato, voz, citação, reação e edição; voto de enquete e escolha voltando do cliente;
7. histórico (`/conversations`, `/messages`), aba Atendimentos do admin, finalizar (`release`);
8. chatbot (`/bot`, `/bot/modelos`, estados) e o botão Testar da sessão.

Para simular mais coisas na mão, as rotas só do simulado são
`POST /admin/v1/sessoes/<id>/simular-leitura-qr` `{ "telefone" }`,
`POST /admin/v1/sessoes/<id>/simular-mensagem` `{ "de", "nome", "texto", "id" }` e
`POST /admin/v1/sessoes/<id>/simular-resposta` `{ "de", "mensagemId", "opcoes" }` (voto, pelo texto da opção, ou
toque em botão/lista, pelo `id`).

**O simulado não prova que lista, botões ou Pix aparecem no WhatsApp.** Para isso, use o roteiro abaixo.

## Conferir num celular de verdade (`lab\teste-celular.js`)

Precisa de dois números de teste: um para ligar ao conector (de preferência WhatsApp Business) e outro para receber.

1. `powershell -ExecutionPolicy Bypass -File lab\parar.ps1` e depois `lab\iniciar.ps1 -Real`.
2. No painel, com a chave de `dados\lab-real\admin.key`, crie uma sessão, clique em Conectar e leia o QR.
3. `node lab/teste-celular.js --para 55DDDNUMERO` mostra o que será enviado; com `--confirmo`, envia.
4. Anote, no celular que recebeu e no WhatsApp Web: apareceu? O toque funcionou? O id voltou no terminal?
   Teste em Android e iPhone, se possível, e atualize a tabela 6.11 de `docs/API.md`.

O Pix do roteiro usa uma chave que não existe: serve para ver o cartão, **não pague**.

## Testes automáticos

```powershell
npm test                                                   # no Windows: 79 de 91 passam
wsl -d Ubuntu-24.04 -u root -- bash lab/testes-linux.sh    # como no CI: 91 de 91
```

No Windows, 12 testes não se aplicam: conferem permissões POSIX (chmod 600/700), rodam
`instalar/publicar-nginx.sh` (exige root e bash) e o atualizador (git + tar + scripts bash). O
`testes-linux.sh` roda a suíte inteira como root no WSL, com o Node de `NODE_VERSION` baixado de
nodejs.org (conferido por SHA-256) para `~/.dmk-lab` dentro do Linux — nada é instalado no sistema.

Com a máquina muito ocupada, "fila de quem não consulta" pode falhar: o teste passa de 2 minutos, prazo em que o
conector para de guardar eventos para quem nunca consultou. Rode só ele de novo:
`node --test --test-name-pattern="fila de quem" tests/atendimento.test.js`.

`node ferramentas/conferir-baileys.js` confere a biblioteca do WhatsApp sem rede. Com `--qr` ela abre
uma conexão de teste com os servidores do WhatsApp até receber um QR (não vincula nada).

## Ajustes feitos para o laboratório

- `conector.js`: a conferência "admin.key legível por outros" é pulada só no Windows (lá o Node sempre
  informa permissão 666 e o conector não subia). Na VPS/Linux nada muda.
- `.gitattributes`: scripts `.sh` e `ferramentas/dmk-wa` sempre com LF — num checkout no Windows o Git
  os convertia para CRLF e o bash do Linux não os rodaria.

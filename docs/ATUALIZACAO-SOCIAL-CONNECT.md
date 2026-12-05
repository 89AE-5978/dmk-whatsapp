# Atualização WhatsApp + autenticador + MCP

## Situação da entrega

Código de desenvolvimento na branch `codex/dmk-social-connect-mcp`. Nenhum push, merge ou publicação de produção realizado. O botão de atualização atual busca o ramo main: ele não instalará esta branch enquanto ela não for revisada e publicada com aprovação. Não atualize a VPS esperando que recursos ainda não publicados apareçam.

## WhatsApp e autenticação

A atualização do código existente entrega o cadastro de senha pessoal e Google Authenticator no painel. O primeiro cadastro exige a chave administrativa atual. Depois disso ela deixa de funcionar como login administrativo. Veja `AUTENTICACAO-2FA.md`, incluindo o impacto em clientes que usam `/admin/v1` e o procedimento de recuperação. Credenciais dos sistemas em `/api/public/dmk-connector/v1` não mudam.

## Ponte para o WhatsApp existente

1. No painel, em Sistemas ligados, crie uma conexão de atendimento exclusiva para a IA. Não reutilize a credencial de Prisma, Gestão ou qualquer consumidor de `/events`.
2. Faça a troca do código de pareamento em `/api/public/dmk-connector/v1/exchange`, conforme `API.md`; guarde o token em `DMK_AI_CONNECTION_TOKEN`, no arquivo de ambiente protegido da VPS. Não envie o token ao Claude.
3. Configure `dmk-connections.json` com base em `social-connect/dmk-connections.example.json`. `tenant` deve coincidir com o claim OAuth `tenant_id`; `subjects` deve conter explicitamente o `sub` de cada usuário autorizado. Não há wildcard.
4. Configure o provedor OAuth, clientes Claude/ChatGPT e a URL HTTPS pública em `MCP_PUBLIC_URL`. A assinatura do Claude não configura esse provedor. Não há servidor OAuth completo embutido nesta versão: é requisito externo de implantação.
5. Prepare `/etc/dmk-social-connect/service.env`. O serviço MCP usa porta loopback própria 8100 e banco independente. Não precisa migrar o número do Baileys para Meta Cloud API. `CHANNELS_CONFIG` é opcional quando só Baileys é usado.
6. Após aprovar a instalação, execute `bash instalar/social-connect.sh` na VPS. O script compila, testa e prepara a unidade systemd. Ele não inicia/publica o serviço nem muda nginx automaticamente. Execute o start somente após revisar a configuração e publique o proxy HTTPS como documentado em `social-connect/README.md`.

A ponte consome e confirma somente sua própria fila. Eventos e anexos de fila são persistidos em SQLite antes do ack. Histórico e arquivos continuam sendo consultados pela API existente, que mantém o isolamento por conexão. Envios usam `request_id` e recusam contexto alterado desde a proposta. Respostas para a mesma mensagem não podem ganhar uma segunda chave para contornar a deduplicação. Converse com o operador para corrigir uma proposta pendente.

## Configurar o Claude

Adicione um conector personalizado com a URL HTTPS final `/mcp` e conclua a autenticação OAuth. Teste `dmk_connections` e `dmk_status`; se não aparecerem, não prossiga para envio. Use o prompt em `PROMPT-AGENTE-CLAUDE.md`. O painel MCP separado em `/settings` requer token OAuth administrativo e deve ficar em rede privada/túnel; o autenticador do painel WhatsApp não substitui o OAuth do MCP.

Comece em modo assistido com permissões `dmk:read` e `dmk:send`. O humano revisa a proposta e aprova com `dmk:approve`. Para automação via tarefa Claude, são necessários recurso de agendamento disponível na conta, ferramentas permitidas sem confirmação a cada execução, modo automático explicitamente liberado no servidor e escopo `dmk:auto`. Não há garantia de resposta imediata ou de execução contínua apenas por colar o prompt.

Imagens, áudio e documentos podem ser entregues pelo MCP a partir do histórico autorizado. A capacidade de interpretar cada formato deve ser testada no cliente Claude. Não existe serviço de transcrição, síntese de voz ou executor Claude API permanente embutido. O conector Meta separado continua experimental até homologação com contas reais.

## Rollback

Pause o atendimento pelo painel MCP e pare `dmk-social-connect` antes de reverter a ponte. Faça backup consistente do SQLite e mantenha a trilha de envios para evitar reenvio. O WhatsApp continua funcionando sem o serviço MCP. A reversão do código do painel para uma versão anterior ao 2FA pode voltar a aceitar admin.key; trate isso como alteração explícita de segurança e mantenha o painel privado. Não restaure credenciais Baileys antigas automaticamente. O processo de rollback do WhatsApp existente permanece em `instalar/atualizar.sh`.

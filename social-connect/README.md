# DMK Social Connect — implementação inicial, não publicada

Serviço independente em Node.js/TypeScript com SDK oficial MCP v1, transporte Streamable HTTP sem sessão e SQLite. Agora inclui ponte para a API do WhatsApp existente, com conexão exclusiva para IA e permissões por usuário. O painel WhatsApp recebe login com autenticador. **Esta entrega ainda requer configuração e homologação reais:** veja pendências abaixo.

Para instalação junto do WhatsApp e uso do Claude, siga [o roteiro](../docs/ATUALIZACAO-SOCIAL-CONNECT.md) e [o prompt](../docs/PROMPT-AGENTE-CLAUDE.md).

## Instalação em homologação

1. Use Node >=22.13, execute `npm ci` nesta pasta e depois `npm run check`, `npm test` e `npm run build`. O serviço executa JavaScript compilado com `npm start`.
2. Configure um provedor OAuth 2.1 real (por exemplo o provedor corporativo já contratado), authorization code com PKCE S256, consentimento por usuário, redirect URIs exatos dos clientes, expiração curta, revogação e MFA. O serviço é um resource server, não emite tokens nem implementa uma tela de login OAuth. Cadastre ChatGPT e Claude como clientes nesse provedor. Caso ele exija clients estáticos, preencha client ID/secret na plataforma; não presuma suporte a registro dinâmico.
3. Emita access tokens JWT RS256/ES256 com `iss=OAUTH_ISSUER`, `aud=MCP_PUBLIC_URL`, `sub` do usuário, claim `tenant_id` e `scope`. O administrador do provedor deve controlar tenant e escopos; nunca permitir edição desses claims pelo usuário. Escopos: `dmk:read`, `dmk:send`, `dmk:admin`, `dmk:approve`. Aprovação pertence ao operador humano; não conceder `dmk:approve` ao cliente MCP.
4. Copie `.env.example` para um arquivo fora do Git, e `channels.example.json` para `/etc/dmk-social-connect/channels.json`. Crie um usuário de sistema exclusivo e diretório `/var/lib/dmk-social-connect` modo 0700. Segredos devem estar num arquivo de ambiente modo 0600 ou gerenciador de segredos. Para Instagram/Messenger adicione configurações com `type=instagram`/`messenger` e respectivos IDs e variáveis de token. Confira versão suportada da Graph API no app Meta antes de implantar.
5. Use `instalar/social-connect.sh`, que substitui `@ROOT@` na unidade systemd, e o trecho nginx. O arquivo de ambiente é carregado por systemd; para desenvolvimento use `node --env-file=.env --import tsx src/server.ts`.
6. Registre `https://SEU-DOMINIO/webhooks/meta/ID_DA_CONTA` em cada aplicativo Meta. Configure eventos de mensagens, permissões e revisão oficial de cada produto. Tokens não são recebidos do cliente MCP nem devolvidos nas ferramentas.

## HTTPS

Inclua no servidor nginx com certificado TLS válido já provisionado:

```nginx
location = /mcp {
    proxy_pass http://127.0.0.1:8100;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 120s;
    proxy_set_header Host $host;
}
location /.well-known/oauth-protected-resource { proxy_pass http://127.0.0.1:8100; }
location /webhooks/meta/ { proxy_pass http://127.0.0.1:8100; client_max_body_size 2m; }
```

Mantenha `/settings` e `/manage/` privados, via túnel SSH/rede administrativa; não publique esses caminhos sem controle adicional. A UI usa token administrativo somente em memória. Não use chaves do serviço Baileys como tokens OAuth.

## Operação

Por padrão modo manual e envios interrompidos. Em `/settings`, um operador pode habilitar modo assistido. `send_text`/`send_audio` (Meta) e `dmk_propose_text` (Baileys) criam propostas; `/manage/approve` executa envio com escopo próprio. Cada proposta usa UUID de idempotência. Resultado ambíguo fica `uncertain` e exige conciliação manual; não repetir com outra chave sem conferir o canal. Uma transferência bloqueia futuros envios de IA nessa conversa; a liberação ainda exige operação administrativa no armazenamento. Pausa impede novos envios, mas não cancela uma requisição externa já em andamento.

`dmk_send_text` permite que um executor externo envie somente quando `ALLOW_AUTOMATIC_SEND=1`, o tenant estiver em modo automático sem pausa e o usuário tiver `dmk:auto`. Não chama API de IA nem cria uma tarefa no Claude. O arquivo de conexões DMK permite usuários explicitamente por subject OAuth; cada conexão deve ter consumidor exclusivo de fila. Os registros de fila em `bridge_events` contêm dados pessoais e anexos; configure retenção e proteja os backups antes da produção.

Webhooks novos são armazenados por empresa. Histórico completo significa o histórico recebido desde a ativação, paginado com `before`; não há importação retroativa da Meta. Catálogo e base usam tabela `knowledge` com `tenant,kind,title,text`, tipos `products` e `knowledge`; carga deve ser realizada pelo administrador com dados reais. O painel não cadastra esses conteúdos nesta versão.

## Validação necessária antes da publicação

- `npm run check`, `npm test`, e suíte do repositório raiz.
- `npm run inspector`: conectar por Streamable HTTP ao endpoint HTTPS com OAuth. Enumerar e chamar as 11 ferramentas; verificar token expirado, audience incorreta, escopos ausentes e isolamento entre duas empresas.
- Verificar webhook válido/inválido, reentrega, aprovação concorrente, timeout ambíguo, transferência, pausa e limite. Usar destinatários de teste e autorização explícita; testes locais não enviam mensagens reais.
- ChatGPT Business: administrador habilita apps personalizados/developer mode; criar app MCP apontando ao endpoint, configurar OAuth do provedor e conectar um usuário de teste. Confirmar leitura, criação de proposta e ausência de envio antes da aprovação humana.
- Claude: em configurações de conectores adicionar conector personalizado com a mesma URL e OAuth; repetir os mesmos casos. Confirmar disponibilidade desse recurso na conta. Compatibilidade real **não foi certificada** nesta entrega.

Referências oficiais: [SDK MCP](https://ts.sdk.modelcontextprotocol.io/), [apps ChatGPT](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk), [conectores Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

## Pendências do projeto

- Executor automático por API opcional, transcrição, interpretação multimodal e síntese de áudio. As duas ferramentas multimodais retornam indisponibilidade explícita; áudio permite apenas mídia previamente carregada na Meta. Nenhum serviço pago é contratado.
- Ponte de leitura/histórico implementada em `src/dmk.ts` e `src/dmk-tools.ts`: conversas pendentes, histórico paginado, anexos, proposta, envio controlado, liberação para humano e status. Baileys não é API oficial. Falta homologação com número real e configuração do OAuth público.
- Revisão/validação real de Instagram e Messenger, incluindo janela de resposta, permissões de app, tipos de login e endpoints específicos aprovados. O adaptador Graph atual precisa de homologação antes de enviar nesses canais.
- Gestão completa de permissões/conexões no painel, identidade OAuth interativa para operador, importação e busca de catálogo, paginação sem perda para timestamps idênticos e processo de retomada humana.
- Política de retenção/exclusão LGPD, criptografia de backups, trilha de alterações de configurações e ingestão, limites por usuário/conversa, consentimento e políticas de envio. A separação atual é por tenant; restrições adicionais por canal/conversa/usuário ainda precisam ser implementadas.
- Autorização externa deve ser homologada com os fluxos efetivos do ChatGPT e Claude. A descoberta do provedor e os tokens JWT não substituem esse teste.

## Publicação e rollback

Não houve publicação. Endereço final ainda não existe: depende de domínio, DNS, VPS, certificado e aprovação do proprietário. A URL prevista é `https://SEU-DOMINIO/mcp`.

Antes de instalar: faça backup consistente de `social.sqlite` com SQLite backup API (incluindo estado WAL), registre revisão Git e configuração. Implante em pasta versionada separada, instale com lockfile e execute testes. Só com aprovação publique o proxy e ative o serviço. Para rollback: pause envios, pare apenas `dmk-social-connect`, restaure a versão anterior do serviço e sua configuração; preserve e reconcilie a trilha de envios antes de restaurar banco para não reenviar ações concluídas. Remova os novos blocos nginx e recarregue após `nginx -t`. Não altere `dmk-wa-conector`.

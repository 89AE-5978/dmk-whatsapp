# Login do painel com Google Authenticator

A primeira entrada continua usando `dados/admin.key`, necessária para comprovar que você administra a instalação. Após entrar, clique no **botão com ícone de chave, Segurança e Google Authenticator**, no topo, e depois em **Começar configuração**. No Google Authenticator, toque em **+ → Ler código QR** e escaneie o QR exibido. No mesmo celular, use **Inserir chave de configuração**, copie a chave manual e escolha tipo baseado em tempo. Escolha uma senha pessoal de pelo menos 12 caracteres, repita a senha e informe o código de seis dígitos do aplicativo. Clique em **Ativar Google Authenticator**. Nenhum segredo é enviado a serviços externos pelo servidor para gerar o QR.

O cadastro vale por 10 minutos; fechar e reabrir dentro desse prazo preserva a chave. Se o código for recusado, o formulário continua aberto: use o código da conta DMK recém-adicionada e aguarde o próximo intervalo se necessário. Depois da ativação, ao sair do painel, o login já mostrará senha pessoal e autenticador.

Guarde os oito códigos de recuperação exibidos na confirmação. Não serão mostrados novamente. Cada código substitui o TOTP uma vez, sempre junto da senha pessoal. Cadastre o autenticador somente por HTTPS ou túnel SSH confiável.

Depois de ativado, o painel e todas as rotas administrativas exigem sessão emitida pelo login com **senha pessoal + TOTP**. A chave da VPS deixa de ser aceita como Bearer administrativo. Integrações que usam `/admin/v1` precisarão se adequar; as credenciais das conexões em `/api/public/dmk-connector/v1` permanecem funcionando.

Sessões expiram em uma hora, são revogadas ao sair e não sobrevivem ao reinício. O token fica em sessionStorage da aba; a senha pessoal e o TOTP não são guardados no navegador. Cada código temporário só pode ser utilizado uma vez, com tolerância de um intervalo de 30 segundos para diferença de relógio. Mantenha a VPS com NTP ativo. Há limite de cinco tentativas por cinco minutos por origem.

O arquivo `dados/admin-auth.json` guarda hash scrypt da senha, segredo TOTP cifrado com AES-256-GCM e hashes dos códigos de recuperação. Proteja `dados/` e seus backups com permissões restritas. A cifragem depende de `admin.key`; não troque essa chave sem procedimento de migração. O administrador continua sendo único e global, como no painel anterior; não há cadastro de usuários individuais nesta alteração.

Se perder o aparelho, use senha e um código de recuperação. Se perder também senha/códigos, um administrador com acesso SSH deve parar o serviço, guardar um backup seguro de `admin-auth.json`, removê-lo da pasta ativa e iniciar novamente. Isso desativa o cadastro 2FA e libera nova configuração usando a chave original. Trata-se de recuperação privilegiada na VPS, não de uma rota pública de bypass. Nunca faça isso automaticamente. Após recuperação, recadastre o autenticador e descarte códigos antigos.

Não houve ativação na VPS nem publicação. O cadastro acontecerá na instalação do proprietário, após a implantação aprovada.
